import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { generateBatch } from "../src/lib/factory/generate";

async function main() {
  const directory = path.join(process.cwd(), "samples");
  mkdirSync(directory, { recursive: true });
  const reports = [];
  for (const codebaseId of ["narmada-mart", "pune-library"]) {
    const report = await generateBatch({
      codebaseId,
      seed: 42,
      count: 4,
      useLlm: false,
    });
    const file = path.join(directory, `${codebaseId}-seed-42.json`);
    writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
    reports.push({
      file: path.relative(process.cwd(), file),
      codebaseId,
      seed: report.seed,
      referenceAccepted: report.validation.referenceAccepted,
      mutantRejected: report.validation.mutantRejected,
      total: report.validation.total,
      uniqueFamilies: report.variation.uniqueFamilies,
      repeatMatch: report.repeatability.match,
      tasks: report.tasks.map((task) => ({
        id: task.id,
        family: task.family,
        title: task.title,
        difficulty: task.difficulty,
      })),
    });
  }
  writeFileSync(
    path.join(directory, "summary.json"),
    `${JSON.stringify(
      {
        note: "Counts were produced by scripts/write-sample.ts for seed 42. They describe that run only.",
        reports,
      },
      null,
      2,
    )}\n`,
  );
  console.log(JSON.stringify(reports, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
