import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCodebase } from "../src/lib/factory/analyze";
import { generateBatch } from "../src/lib/factory/generate";
import { rewritePrompt } from "../src/lib/factory/llm";
import { oracleDiscount, oracleGst } from "../src/lib/factory/oracles";
import { codebaseById } from "../src/lib/factory/registry";

test("reads real exports from both fixture codebases", () => {
  const mart = analyzeCodebase(codebaseById("narmada-mart").root);
  const library = analyzeCodebase(codebaseById("pune-library").root);
  assert.ok(mart.exportNames.includes("subtotal"));
  assert.ok(mart.exportNames.includes("gstPaise"));
  assert.ok(library.exportNames.includes("isReferenceOnly"));
  assert.ok(library.exportNames.includes("loanPeriodDays"));
  assert.ok(mart.files.some((file) => file.path === "src/pricing.js"));
});

test("discount and GST oracles keep the documented boundaries", () => {
  const expired = oracleDiscount(
    { code: "DIWALI10", subtotalPaise: 50000, now: "2026-11-13" },
    {
      code: "DIWALI10",
      kind: "percent",
      percent: 10,
      flatPaise: 0,
      minSubtotalPaise: 10000,
      expiresOn: "2026-11-12",
      capPaise: null,
    },
  );
  assert.equal(expired.reason, "EXPIRED");
  const intra = oracleGst({ taxablePaise: 9999, buyerState: "MH" }, { rateBps: 1800, sellerState: "MH" });
  assert.equal(intra.reason, "INTRA_STATE");
  assert.equal(intra.cgstPaise + intra.sgstPaise + intra.igstPaise, intra.totalTaxPaise);
  assert.notEqual(intra.cgstPaise, intra.sgstPaise);
});

test("a missing model key stays on the template", async () => {
  const keys = [
    "LLM_API_KEY",
    "LLM_PROVIDER",
    "OPENAI_API_KEY",
    "XAI_API_KEY",
    "ANTHROPIC_API_KEY",
  ] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  try {
    const result = await rewritePrompt("Export quoteDiscount.\nR1. Keep this line.", [
      "quoteDiscount",
      "R1. Keep this line.",
    ]);
    assert.equal(result.mode, "template");
    assert.equal(result.model, null);
    assert.match(result.prompt, /quoteDiscount/);
  } finally {
    for (const key of keys) {
      const value = previous[key];
      if (value !== undefined) process.env[key] = value;
    }
  }
});

test("a library family is refused on the grocery codebase", async () => {
  await assert.rejects(
    () =>
      generateBatch({
        codebaseId: "narmada-mart",
        seed: 1,
        count: 1,
        familyIds: ["late-fine"],
        validate: false,
      }),
    /do not fit/,
  );
});

test("seed 42 is repeatable and every reference passes while every mutant fails", { timeout: 180000 }, async () => {
  for (const codebaseId of ["narmada-mart", "pune-library"] as const) {
    const report = await generateBatch({
      codebaseId,
      seed: 42,
      count: 4,
      useLlm: false,
    });
    assert.equal(report.repeatability.match, true);
    assert.equal(report.validation.total, 4);
    assert.equal(report.validation.referenceAccepted, 4);
    assert.equal(report.validation.mutantRejected, 4);
    assert.equal(report.variation.uniqueFamilies, 4);
    assert.equal(report.variation.uniqueTaskIds, 4);
    assert.equal(report.llm.mode, "template");
    for (const task of report.tasks) {
      assert.ok(task.prompt.includes(task.solutionFilename));
      assert.ok(task.touchpoints.every((file) => task.prompt.includes(file)));
      assert.notEqual(task.referenceSource, task.mutantSource);
      assert.match(task.mutantSource, /const MUTANT_[A-Z_]+ = true;/);
      const failed = task.validation?.mutant.tests.find((item) => item.status === "fail");
      assert.ok(failed?.error);
      assert.doesNotMatch(failed?.error ?? "", /^\|-/);
      assert.match(failed?.error ?? "", /Expected|deep-equal|strictly/);
    }
  }
});

test("the next seed changes discount parameters", async () => {
  const left = await generateBatch({
    codebaseId: "narmada-mart",
    seed: 42,
    count: 1,
    familyIds: ["discount-code"],
    validate: false,
    useLlm: false,
  });
  const right = await generateBatch({
    codebaseId: "narmada-mart",
    seed: 43,
    count: 1,
    familyIds: ["discount-code"],
    validate: false,
    useLlm: false,
  });
  assert.notEqual(JSON.stringify(left.tasks[0]?.params), JSON.stringify(right.tasks[0]?.params));
  assert.equal(left.repeatability.match, true);
});
