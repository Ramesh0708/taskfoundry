import { randomUUID } from "node:crypto";
import { analyzeCodebase } from "./analyze";
import { rewritePrompt } from "./llm";
import { codebaseById, familiesFor } from "./registry";
import { renderPrompt, renderTests, withMutant } from "./render";
import { hashSeed, mulberry32, sha256, shuffle, canonical } from "./rng";
import { runSuite, suiteAccepted, suiteRejected } from "./runner";
import { familyById, type FamilySpec } from "./specs";
import type { AnalyzedFile, BatchReport, LlmNote, TaskRecord } from "./types";

export type GenerateOptions = {
  codebaseId: string;
  seed: number;
  count: number;
  familyIds?: string[];
  useLlm?: boolean;
  validate?: boolean;
};

function filesFor(analysisFiles: AnalyzedFile[], paths: string[]) {
  return paths.map((filePath) => {
    const file = analysisFiles.find((item) => item.path === filePath);
    if (!file) throw new Error(`Task refers to ${filePath}, which is not in the codebase`);
    return { path: file.path, source: file.source };
  });
}

async function compileOne(
  codebaseId: string,
  codebaseName: string,
  fixtureRoot: string,
  analysisFiles: AnalyzedFile[],
  family: FamilySpec,
  childSeed: number,
): Promise<TaskRecord> {
  const built = family.build(childSeed);
  const touchpoints = family.relatedFiles;
  const related = filesFor(analysisFiles, touchpoints);
  const integration = await built.integration(fixtureRoot);
  const prompt = renderPrompt({
    codebaseName,
    title: built.title,
    summary: built.summary,
    solutionFilename: family.solutionFilename,
    exportName: family.exportName,
    signature: family.signature,
    rules: built.rules,
    files: related,
    publicCases: built.cases.filter((item) => item.visibility === "public"),
  });
  const testSource = renderTests({
    exportName: family.exportName,
    solutionFilename: family.solutionFilename,
    fixtureImports: family.fixtureImports,
    cases: built.cases,
    integration,
  });
  const publicTestSource = renderTests({
    exportName: family.exportName,
    solutionFilename: family.solutionFilename,
    fixtureImports: family.fixtureImports,
    cases: built.cases.filter((item) => item.visibility === "public"),
    integration: "",
  });
  const id = sha256(
    canonical({
      codebaseId,
      family: family.id,
      params: built.params,
    }),
  ).slice(0, 16);
  return {
    id,
    seed: childSeed,
    family: family.id,
    familyTitle: family.title,
    difficulty: built.difficulty,
    title: built.title,
    summary: built.summary,
    variation: family.variation,
    requirements: built.rules,
    touchpoints,
    exportName: family.exportName,
    solutionFilename: family.solutionFilename,
    signature: family.signature,
    prompt,
    referenceSource: built.referenceSource,
    mutantSource: withMutant(built.referenceSource, family.mutantFlag),
    mutantReason: family.mutantReason,
    testSource,
    publicTestSource,
    publicCases: built.cases.filter((item) => item.visibility === "public"),
    hiddenCaseCount: built.cases.filter((item) => item.visibility === "hidden").length,
    params: built.params,
  };
}

function plan(seed: number, count: number, families: FamilySpec[]) {
  const rng = mulberry32(seed >>> 0);
  const order = shuffle(rng, families);
  const slots: { family: FamilySpec; childSeed: number }[] = [];
  for (let index = 0; index < count; index += 1) {
    const family = order[index % order.length] as FamilySpec;
    slots.push({
      family,
      childSeed: hashSeed([seed, index, family.id]),
    });
  }
  return slots;
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index] as T);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

function specHash(tasks: TaskRecord[]): string {
  return sha256(
    canonical(
      tasks.map((task) => ({
        id: task.id,
        params: task.params,
        requirements: task.requirements,
        referenceSource: task.referenceSource,
        testSource: task.testSource,
      })),
    ),
  );
}

function failureText(task: TaskRecord, reference: string, mutant: string): string {
  return [
    `Validation failed for ${task.id} (${task.family}).`,
    `Reference suite: ${reference}`,
    `Mutant suite: ${mutant}`,
  ].join("\n");
}

function summarise(result: { passed: number; failed: number; stderr: string; timedOut: boolean }) {
  const timed = result.timedOut ? " timed out" : "";
  return `${result.passed} passed, ${result.failed} failed${timed}. ${result.stderr}`.trim();
}

export async function generateBatch(options: GenerateOptions): Promise<BatchReport> {
  if (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 1_000_000_000) {
    throw new Error("Seed must be an integer from 0 to 1000000000");
  }
  if (!Number.isInteger(options.count) || options.count < 1 || options.count > 6) {
    throw new Error("Count must be an integer from 1 to 6");
  }
  const codebase = codebaseById(options.codebaseId);
  const analysis = analyzeCodebase(codebase.root);
  const count = options.count;
  const requested = options.familyIds?.length
    ? options.familyIds.map((id) => familyById(id))
    : familiesFor(codebase.id);
  const families = requested.filter((family) => {
    if (family.codebaseId !== codebase.id) return false;
    return family.requiredExports.every((name) => analysis.exportNames.includes(name));
  });
  if (options.familyIds?.length && families.length !== options.familyIds.length) {
    const missing = options.familyIds.filter((id) => !families.some((family) => family.id === id));
    throw new Error(
      `These families do not fit ${codebase.name}: ${missing.join(", ")}. The codebase exports ${analysis.exportNames.join(", ") || "nothing"}.`,
    );
  }
  if (families.length === 0) {
    throw new Error(`No task families fit ${codebase.name}.`);
  }
  const slots = plan(options.seed, count, families);
  const compile = () =>
    Promise.all(
      slots.map((slot) =>
        compileOne(
          codebase.id,
          codebase.name,
          codebase.root,
          analysis.files,
          slot.family,
          slot.childSeed,
        ),
      ),
    );
  const first = await compile();
  const second = await compile();
  const canonicalHash = specHash(first);
  const secondHash = specHash(second);

  let tasks = first;
  if (options.validate !== false) {
    tasks = await mapPool(first, 3, async (task) => {
      const reference = await runSuite({
        fixtureRoot: codebase.root,
        solutionFilename: task.solutionFilename,
        solutionSource: task.referenceSource,
        testSource: task.testSource,
      });
      const mutant = await runSuite({
        fixtureRoot: codebase.root,
        solutionFilename: task.solutionFilename,
        solutionSource: task.mutantSource,
        testSource: task.testSource,
      });
      const referenceAccepted = suiteAccepted(reference);
      const mutantRejected = suiteRejected(mutant);
      if (!referenceAccepted || !mutantRejected) {
        throw new Error(
          failureText(task, summarise(reference), summarise(mutant)),
        );
      }
      return {
        ...task,
        validation: { reference, mutant, referenceAccepted, mutantRejected },
      };
    });
  }

  let llm: LlmNote = {
    mode: "template",
    model: null,
    note: "Prompts were rendered from the spec. No model was called.",
  };
  if (options.useLlm) {
    const rewritten = await Promise.all(
      tasks.map(async (task) => {
        const result = await rewritePrompt(task.prompt, [
          task.exportName,
          task.solutionFilename,
          ...task.requirements,
        ]);
        return { task: { ...task, prompt: result.prompt }, result };
      }),
    );
    tasks = rewritten.map((item) => item.task);
    const usedModel = rewritten.some((item) => item.result.mode === "llm");
    llm = {
      mode: usedModel ? "llm" : "template",
      model: rewritten.find((item) => item.result.model)?.result.model ?? null,
      note: [...new Set(rewritten.map((item) => item.result.note))].join(" "),
    };
  }

  const probeFamily = families[0] as FamilySpec;
  const probeA = probeFamily.build(hashSeed([options.seed, "probe"]));
  const probeB = probeFamily.build(hashSeed([options.seed + 1, "probe"]));

  const referenceAccepted = tasks.filter((task) => task.validation?.referenceAccepted).length;
  const mutantRejected = tasks.filter((task) => task.validation?.mutantRejected).length;

  return {
    id: randomUUID(),
    generatedAt: new Date().toISOString(),
    codebaseId: codebase.id,
    codebaseName: codebase.name,
    seed: options.seed,
    count: tasks.length,
    llm,
    repeatability: {
      canonicalHash,
      secondHash,
      match: canonicalHash === secondHash,
    },
    variation: {
      taskCount: tasks.length,
      uniqueFamilies: new Set(tasks.map((task) => task.family)).size,
      uniqueTaskIds: new Set(tasks.map((task) => task.id)).size,
      parameterisedTasks: tasks.filter((task) => task.variation === "parameters").length,
      sameFamilyNextSeedDiffers: canonical(probeA.params) !== canonical(probeB.params),
    },
    validation: {
      referenceAccepted,
      mutantRejected,
      total: tasks.length,
    },
    tasks,
  };
}
