import path from "node:path";
import { invokeExport } from "./runner";
import {
  oracleBorrow,
  oracleDiscount,
  oracleFine,
  oracleFreeze,
  oracleGst,
  oracleHold,
  oracleLoyalty,
  oracleShipping,
  type BorrowParams,
  type DiscountParams,
  type FineParams,
  type FreezeParams,
  type GstParams,
  type HoldParams,
  type LoyaltyParams,
  type ShippingParams,
} from "./oracles";
import { addDays, bumpSecond, mulberry32, pick } from "./rng";
import {
  renderBorrow,
  renderDiscount,
  renderFine,
  renderFreeze,
  renderGst,
  renderHold,
  renderLoyalty,
  renderShipping,
} from "./render";
import type { Difficulty, TestCase } from "./types";

export type FamilySpec = {
  id: string;
  codebaseId: string;
  title: string;
  blurb: string;
  variation: "parameters" | "fixtures";
  requiredExports: string[];
  relatedFiles: string[];
  solutionFilename: string;
  exportName: string;
  signature: string;
  mutantFlag: string;
  mutantReason: string;
  fixtureImports: { local: string; from: string }[];
  build: (seed: number) => BuiltFamily;
};

export type BuiltFamily = {
  params: Record<string, unknown>;
  difficulty: Difficulty;
  title: string;
  summary: string;
  rules: string[];
  cases: TestCase[];
  referenceSource: string;
  integration: (fixtureRoot: string) => Promise<string>;
};

function asRecord(value: object): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function testCase(
  name: string,
  input: Record<string, unknown>,
  expected: Record<string, unknown>,
  visibility: "public" | "hidden",
): TestCase {
  return { name, visibility, input, expected };
}

function discountRules(params: DiscountParams): string[] {
  const value =
    params.kind === "percent"
      ? `${params.percent}% of subtotalPaise, rounded down with Math.floor(subtotalPaise * ${params.percent} / 100)`
      : `a flat ${params.flatPaise} paise`;
  const cap =
    params.capPaise == null
      ? "There is no cap besides the subtotal itself."
      : `The discount also cannot exceed ${params.capPaise} paise.`;
  return [
    `R1. If subtotalPaise is not a non-negative integer, return { discountPaise: 0, totalPaise: 0, reason: "INVALID_SUBTOTAL" }.`,
    `R2. If now is not a string whose first 10 characters are a date, return { discountPaise: 0, totalPaise: subtotalPaise, reason: "INVALID_DATE" }.`,
    `R3. If code is null or blank after trim, return { discountPaise: 0, totalPaise: subtotalPaise, reason: "NO_CODE" }.`,
    `R4. Compare the trimmed code to "${params.code}" with case-insensitive matching. Any other code returns { discountPaise: 0, totalPaise: subtotalPaise, reason: "UNKNOWN_CODE" }.`,
    `R5. The code is valid through ${params.expiresOn} inclusive. If now.slice(0, 10) is strictly greater than "${params.expiresOn}", return { discountPaise: 0, totalPaise: subtotalPaise, reason: "EXPIRED" }.`,
    `R6. If subtotalPaise is less than ${params.minSubtotalPaise}, return { discountPaise: 0, totalPaise: subtotalPaise, reason: "MIN_SUBTOTAL" }.`,
    `R7. Otherwise the discount is ${value}. ${cap} It cannot exceed subtotalPaise. Return { discountPaise, totalPaise: subtotalPaise - discountPaise, reason: "APPLIED" }.`,
    `R8. Apply the checks in the order R1, R2, R3, R4, R5, R6, R7.`,
  ];
}

function buildDiscount(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const params: DiscountParams = {
    code: pick(rng, ["DIWALI", "MONSOON", "HARVEST", "KOTHRUD"]),
    kind: rng() < 0.55 ? "percent" : "flat",
    percent: pick(rng, [5, 10, 15, 20]),
    flatPaise: pick(rng, [5000, 12000, 20000]),
    minSubtotalPaise: pick(rng, [8000, 15000, 40000]),
    expiresOn: pick(rng, ["2026-10-15", "2026-11-12", "2026-12-01", "2027-01-05"]),
    capPaise: rng() < 0.65 ? pick(rng, [1500, 3000, 4000]) : null,
  };
  const before = addDays(params.expiresOn, -3);
  const above = params.minSubtotalPaise + 23456;
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "blank code",
      visibility: "public",
      input: { code: "  ", subtotalPaise: above, now: before },
    },
    {
      name: "accepted code before expiry",
      visibility: "public",
      input: { code: params.code.toLowerCase(), subtotalPaise: above, now: before },
    },
    {
      name: "unknown code",
      visibility: "hidden",
      input: { code: "NOPE", subtotalPaise: above, now: before },
    },
    {
      name: "expiry date is still valid",
      visibility: "hidden",
      input: { code: params.code, subtotalPaise: params.minSubtotalPaise, now: params.expiresOn },
    },
    {
      name: "day after expiry",
      visibility: "hidden",
      input: { code: params.code, subtotalPaise: above, now: addDays(params.expiresOn, 1) },
    },
    {
      name: "one paise under the minimum",
      visibility: "hidden",
      input: { code: params.code, subtotalPaise: params.minSubtotalPaise - 1, now: before },
    },
    {
      name: "rounding or flat edge just above the minimum",
      visibility: "hidden",
      input: { code: ` ${params.code} `, subtotalPaise: params.minSubtotalPaise + 1, now: before },
    },
    {
      name: "large basket",
      visibility: "hidden",
      input: { code: params.code, subtotalPaise: params.minSubtotalPaise + 900000, now: before },
    },
    {
      name: "negative subtotal",
      visibility: "hidden",
      input: { code: params.code, subtotalPaise: -5, now: before },
    },
    {
      name: "bad date",
      visibility: "hidden",
      input: { code: params.code, subtotalPaise: above, now: "next-week" },
    },
  ];
  const cases = inputs.map((item) =>
    testCase(item.name, item.input, asRecord(oracleDiscount(item.input, params)), item.visibility),
  );
  const difficulty: Difficulty =
    params.capPaise != null && params.kind === "flat"
      ? "adversarial"
      : params.capPaise != null || params.kind === "flat"
        ? "standard"
        : "intro";
  return {
    params: asRecord(params),
    difficulty,
    title:
      params.kind === "percent"
        ? `Add ${params.percent}% discount code ${params.code} to Narmada Mart`
        : `Add a ${params.flatPaise} paise discount code ${params.code} to Narmada Mart`,
    summary: `Checkout already computes an integer-paise subtotal. Add a discount quote that honours code ${params.code}, the minimum basket, and the expiry date.`,
    rules: discountRules(params),
    cases,
    referenceSource: renderDiscount(params),
    integration: async (fixtureRoot) => {
      const items = [{ sku: "NM-CASE", unitPricePaise: params.minSubtotalPaise, qty: 2 }];
      const sub = (await invokeExport(path.join(fixtureRoot, "src/pricing.js"), "subtotal", [
        items,
      ])) as number;
      const input = { code: params.code.toLowerCase(), subtotalPaise: sub, now: before };
      const expected = oracleDiscount(input, params);
      return `test("integration: subtotal() from src/pricing.js feeds quoteDiscount", () => {
  const items = ${JSON.stringify(items)};
  const sub = subtotal(items);
  assert.equal(sub, ${sub});
  assert.deepEqual(quoteDiscount({ code: ${JSON.stringify(input.code)}, subtotalPaise: sub, now: ${JSON.stringify(input.now)} }), ${JSON.stringify(expected)});
});`;
    },
  };
}

function buildShipping(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const prefixPool = ["18", "67", "79", "44"];
  const first = pick(rng, prefixPool);
  const second = pick(rng, prefixPool.filter((item) => item !== first));
  const params: ShippingParams = {
    freeAbovePaise: pick(rng, [49900, 79900, 99900]),
    standardFeePaise: pick(rng, [2900, 3900, 4900]),
    remoteFeePaise: pick(rng, [7900, 9900, 12900]),
    remotePrefixes: [first, second].sort(),
  };
  const local = "411038";
  const remote = `${params.remotePrefixes[0]}1234`;
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "short pincode",
      visibility: "public",
      input: { subtotalPaise: params.freeAbovePaise, pincode: "4110" },
    },
    {
      name: "local basket at the waiver threshold",
      visibility: "public",
      input: { subtotalPaise: params.freeAbovePaise, pincode: local },
    },
    {
      name: "local basket below the threshold",
      visibility: "hidden",
      input: { subtotalPaise: params.freeAbovePaise - 1, pincode: local },
    },
    {
      name: "remote basket above the threshold",
      visibility: "hidden",
      input: { subtotalPaise: params.freeAbovePaise + 5000, pincode: remote },
    },
    {
      name: "remote basket below the threshold",
      visibility: "hidden",
      input: { subtotalPaise: 1000, pincode: remote },
    },
    {
      name: "negative subtotal",
      visibility: "hidden",
      input: { subtotalPaise: -1, pincode: local },
    },
  ];
  return {
    params: asRecord(params),
    difficulty: "standard",
    title: "Waive Narmada Mart shipping above a basket threshold",
    summary: `Local pincodes ship free at ${params.freeAbovePaise} paise. Remote prefixes ${params.remotePrefixes.join(" and ")} always pay a higher fee.`,
    rules: [
      `R1. If subtotalPaise is not a non-negative integer, return { feePaise: 0, reason: "INVALID_SUBTOTAL" }.`,
      `R2. A valid pincode is exactly 6 digits after trim. Otherwise return { feePaise: ${params.standardFeePaise}, reason: "INVALID_PIN" }.`,
      `R3. A valid pincode is remote when it starts with any of: ${params.remotePrefixes.join(", ")}.`,
      `R4. If the pincode is valid and not remote, and subtotalPaise is at least ${params.freeAbovePaise}, return { feePaise: 0, reason: "WAIVED" }.`,
      `R5. Remote pincodes are never waived. Their fee is ${params.remoteFeePaise} paise with reason "CHARGED". A valid local pincode below the threshold costs ${params.standardFeePaise} paise with reason "CHARGED".`,
      `R6. Apply R1 and R2 first. Use R3 only after the pincode is valid.`,
    ],
    cases: inputs.map((item) =>
      testCase(item.name, item.input, asRecord(oracleShipping(item.input, params)), item.visibility),
    ),
    referenceSource: renderShipping(params),
    integration: async (fixtureRoot) => {
      const items = [{ sku: "NM-SHIP", unitPricePaise: params.freeAbovePaise, qty: 1 }];
      const sub = (await invokeExport(path.join(fixtureRoot, "src/pricing.js"), "subtotal", [
        items,
      ])) as number;
      const expected = oracleShipping({ subtotalPaise: sub, pincode: local }, params);
      return `test("integration: subtotal() from src/pricing.js feeds quoteShipping", () => {
  const items = ${JSON.stringify(items)};
  const sub = subtotal(items);
  assert.equal(sub, ${sub});
  assert.deepEqual(quoteShipping({ subtotalPaise: sub, pincode: ${JSON.stringify(local)} }), ${JSON.stringify(expected)});
});`;
    },
  };
}

function buildLoyalty(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const params: LoyaltyParams = {
    paisePerPoint: pick(rng, [25, 40, 50]),
    minPoints: pick(rng, [10, 20, 40]),
    maxShareBps: pick(rng, [1500, 2000, 3000]),
  };
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "below the minimum points",
      visibility: "public",
      input: { subtotalPaise: 100000, points: params.minPoints - 1 },
    },
    {
      name: "a modest redemption",
      visibility: "public",
      input: { subtotalPaise: 100000, points: params.minPoints },
    },
    {
      name: "fractional points",
      visibility: "hidden",
      input: { subtotalPaise: 100000, points: 10.5 },
    },
    {
      name: "share cap binds",
      visibility: "hidden",
      input: { subtotalPaise: 100000, points: 5000 },
    },
    {
      name: "basket too small to spend a point",
      visibility: "hidden",
      input: { subtotalPaise: 30, points: params.minPoints },
    },
    {
      name: "negative points",
      visibility: "hidden",
      input: { subtotalPaise: 100000, points: -1 },
    },
  ];
  return {
    params: asRecord(params),
    difficulty: "standard",
    title: "Redeem Narmada Mart loyalty points at checkout",
    summary: `Points convert at ${params.paisePerPoint} paise each, only after ${params.minPoints} points, and never above ${params.maxShareBps / 100}% of the subtotal.`,
    rules: [
      `R1. If subtotalPaise is not a non-negative integer, return { pointsUsed: 0, discountPaise: 0, totalPaise: 0, reason: "INVALID_SUBTOTAL" }.`,
      `R2. If points is not a non-negative integer, return { pointsUsed: 0, discountPaise: 0, totalPaise: subtotalPaise, reason: "INVALID_POINTS" }.`,
      `R3. If points is less than ${params.minPoints}, return { pointsUsed: 0, discountPaise: 0, totalPaise: subtotalPaise, reason: "BELOW_MINIMUM" }.`,
      `R4. Each point is worth ${params.paisePerPoint} paise. The discount cannot exceed Math.floor(subtotalPaise * ${params.maxShareBps} / 10000) and cannot exceed subtotalPaise.`,
      `R5. pointsUsed is Math.floor(cappedPaise / ${params.paisePerPoint}). discountPaise is pointsUsed * ${params.paisePerPoint}. Extra points stay unspent.`,
      `R6. If pointsUsed is 0, return { pointsUsed: 0, discountPaise: 0, totalPaise: subtotalPaise, reason: "NOTHING_TO_REDEEM" }.`,
      `R7. Otherwise return { pointsUsed, discountPaise, totalPaise: subtotalPaise - discountPaise, reason: "APPLIED" }.`,
      `R8. Apply the checks in the order R1, R2, R3, then R4 through R7.`,
    ],
    cases: inputs.map((item) =>
      testCase(item.name, item.input, asRecord(oracleLoyalty(item.input, params)), item.visibility),
    ),
    referenceSource: renderLoyalty(params),
    integration: async (fixtureRoot) => {
      const items = [{ sku: "NM-LOYAL", unitPricePaise: 25000, qty: 4 }];
      const sub = (await invokeExport(path.join(fixtureRoot, "src/pricing.js"), "subtotal", [
        items,
      ])) as number;
      const input = { subtotalPaise: sub, points: params.minPoints + 5 };
      const expected = oracleLoyalty(input, params);
      return `test("integration: subtotal() from src/pricing.js feeds quoteLoyalty", () => {
  const items = ${JSON.stringify(items)};
  const sub = subtotal(items);
  assert.equal(sub, ${sub});
  assert.deepEqual(quoteLoyalty({ subtotalPaise: sub, points: ${input.points} }), ${JSON.stringify(expected)});
});`;
    },
  };
}

function buildGst(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const params: GstParams = {
    rateBps: pick(rng, [500, 1200, 1800]),
    sellerState: "MH",
  };
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "lowercase state code",
      visibility: "public",
      input: { taxablePaise: 10000, buyerState: "mh" },
    },
    {
      name: "same state as the seller",
      visibility: "public",
      input: { taxablePaise: 9999, buyerState: "MH" },
    },
    {
      name: "another state",
      visibility: "hidden",
      input: { taxablePaise: 10000, buyerState: "KA" },
    },
    {
      name: "zero taxable amount",
      visibility: "hidden",
      input: { taxablePaise: 0, buyerState: "MH" },
    },
    {
      name: "negative amount",
      visibility: "hidden",
      input: { taxablePaise: -20, buyerState: "MH" },
    },
    {
      name: "one-letter state",
      visibility: "hidden",
      input: { taxablePaise: 5000, buyerState: "M" },
    },
  ];
  return {
    params: asRecord(params),
    difficulty: "standard",
    title: `Split Narmada Mart GST at ${params.rateBps / 100}%`,
    summary: `The seller is in ${params.sellerState}. Intra-state tax splits into CGST and SGST. Inter-state tax is IGST. The total must come from the existing gstPaise helper.`,
    rules: [
      `R1. The seller state is "${params.sellerState}". The rate is ${params.rateBps} basis points (${params.rateBps / 100}%).`,
      `R2. If taxablePaise is not a non-negative integer, return { cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalTaxPaise: 0, reason: "INVALID_AMOUNT" }.`,
      `R3. buyerState must match /^[A-Z]{2}$/. Otherwise return those zeros with reason "INVALID_STATE".`,
      `R4. totalTaxPaise must be gstPaise(taxablePaise, ${params.rateBps}) imported from ./tax.js.`,
      `R5. If buyerState is "${params.sellerState}", reason is "INTRA_STATE": cgstPaise is Math.floor(totalTaxPaise / 2), sgstPaise is the remainder, and igstPaise is 0.`,
      `R6. Otherwise reason is "INTER_STATE": igstPaise equals totalTaxPaise and the other two components are 0.`,
      `R7. cgstPaise + sgstPaise + igstPaise must equal totalTaxPaise.`,
    ],
    cases: inputs.map((item) =>
      testCase(item.name, item.input, asRecord(oracleGst(item.input, params)), item.visibility),
    ),
    referenceSource: renderGst(params),
    integration: async (fixtureRoot) => {
      const taxablePaise = 9999;
      const total = (await invokeExport(path.join(fixtureRoot, "src/tax.js"), "gstPaise", [
        taxablePaise,
        params.rateBps,
      ])) as number;
      const expected = oracleGst({ taxablePaise, buyerState: "MH" }, params);
      return `test("integration: total matches gstPaise() from src/tax.js", () => {
  const taxablePaise = ${taxablePaise};
  const total = gstPaise(taxablePaise, ${params.rateBps});
  assert.equal(total, ${total});
  assert.deepEqual(splitTax({ taxablePaise, buyerState: "MH" }), ${JSON.stringify(expected)});
});`;
    },
  };
}

function buildFine(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const params: FineParams = {
    graceDays: pick(rng, [1, 2, 3]),
    perDayPaise: pick(rng, [100, 200, 350]),
    capPaise: pick(rng, [2000, 3500, 5000]),
    studentMultiplierBps: pick(rng, [5000, 7500]),
  };
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "within grace",
      visibility: "public",
      input: { daysLate: params.graceDays, memberTier: "public" },
    },
    {
      name: "one billable public day",
      visibility: "public",
      input: { daysLate: params.graceDays + 1, memberTier: "public" },
    },
    {
      name: "student discount on the same lateness",
      visibility: "hidden",
      input: { daysLate: params.graceDays + 1, memberTier: "student" },
    },
    {
      name: "staff are waived",
      visibility: "hidden",
      input: { daysLate: 40, memberTier: "staff" },
    },
    {
      name: "public fine hits the cap",
      visibility: "hidden",
      input: { daysLate: params.graceDays + 80, memberTier: "public" },
    },
    {
      name: "unknown tier",
      visibility: "hidden",
      input: { daysLate: 4, memberTier: "guest" },
    },
    {
      name: "negative days",
      visibility: "hidden",
      input: { daysLate: -1, memberTier: "public" },
    },
  ];
  return {
    params: asRecord(params),
    difficulty: "adversarial",
    title: "Charge Pune Central Library late fines",
    summary: `Grace is ${params.graceDays} days. After that, public readers pay ${params.perDayPaise} paise per day up to ${params.capPaise}. Students pay ${params.studentMultiplierBps / 100}% of that raw fine. Staff are waived.`,
    rules: [
      `R1. If daysLate is not a non-negative integer, return { finePaise: 0, reason: "INVALID_DAYS" }.`,
      `R2. memberTier must be "student", "public", or "staff". Otherwise return { finePaise: 0, reason: "UNKNOWN_TIER" }.`,
      `R3. Staff are not fined. Return { finePaise: 0, reason: "STAFF_WAIVED" }.`,
      `R4. If daysLate is less than or equal to ${params.graceDays}, return { finePaise: 0, reason: "WITHIN_GRACE" }.`,
      `R5. Billable days are daysLate - ${params.graceDays}. Raw fine is billable days times ${params.perDayPaise}. For students, floor the raw fine times ${params.studentMultiplierBps} / 10000.`,
      `R6. If the raw fine is greater than ${params.capPaise}, return { finePaise: ${params.capPaise}, reason: "CAPPED" }. Otherwise return { finePaise: raw, reason: "CHARGED" }.`,
      `R7. Apply the checks in the order R1, R2, R3, R4, R5, R6.`,
    ],
    cases: inputs.map((item) =>
      testCase(item.name, item.input, asRecord(oracleFine(item.input, params)), item.visibility),
    ),
    referenceSource: renderFine(params),
    integration: async (fixtureRoot) => {
      const member = { tier: "public" };
      const book = { referenceOnly: false };
      const period = (await invokeExport(
        path.join(fixtureRoot, "src/lending.js"),
        "loanPeriodDays",
        [member, book],
      )) as number;
      const input = { daysLate: period, memberTier: "public" };
      const expected = oracleFine(input, params);
      return `test("integration: daysLate taken from loanPeriodDays() for a public loan", () => {
  const period = loanPeriodDays({ tier: "public" }, { referenceOnly: false });
  assert.equal(period, ${period});
  assert.deepEqual(quoteFine({ daysLate: period, memberTier: "public" }), ${JSON.stringify(expected)});
});`;
    },
  };
}

function buildBorrow(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const params: BorrowParams = {
    limits: {
      student: pick(rng, [2, 3, 4]),
      public: pick(rng, [3, 4, 5]),
      staff: pick(rng, [6, 8, 10]),
    },
  };
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "public reader under the limit",
      visibility: "public",
      input: { tier: "public", openLoans: params.limits.public - 1, referenceOnly: false },
    },
    {
      name: "public reader at the limit",
      visibility: "public",
      input: { tier: "public", openLoans: params.limits.public, referenceOnly: false },
    },
    {
      name: "reference copy",
      visibility: "hidden",
      input: { tier: "staff", openLoans: 0, referenceOnly: true },
    },
    {
      name: "student at the limit",
      visibility: "hidden",
      input: { tier: "student", openLoans: params.limits.student, referenceOnly: false },
    },
    {
      name: "unknown tier",
      visibility: "hidden",
      input: { tier: "child", openLoans: 0, referenceOnly: false },
    },
    {
      name: "negative open loans",
      visibility: "hidden",
      input: { tier: "public", openLoans: -1, referenceOnly: false },
    },
  ];
  return {
    params: asRecord(params),
    difficulty: "intro",
    title: "Enforce Pune Central Library borrow limits",
    summary: `Students may hold ${params.limits.student} books, public readers ${params.limits.public}, and staff ${params.limits.staff}. Reference-only books stay in the room.`,
    rules: [
      `R1. tier must be "student", "public", or "staff". Otherwise return { allowed: false, reason: "UNKNOWN_TIER" }.`,
      `R2. If openLoans is not a non-negative integer, return { allowed: false, reason: "INVALID_LOANS" }.`,
      `R3. If referenceOnly is true, return { allowed: false, reason: "REFERENCE_ONLY" }.`,
      `R4. Limits are student ${params.limits.student}, public ${params.limits.public}, and staff ${params.limits.staff}. If openLoans is greater than or equal to that limit, return { allowed: false, reason: "AT_LIMIT" }.`,
      `R5. Otherwise return { allowed: true, reason: "ALLOWED" }.`,
      `R6. Apply the checks in the order R1, R2, R3, R4, R5.`,
    ],
    cases: inputs.map((item) =>
      testCase(item.name, item.input, asRecord(oracleBorrow(item.input, params)), item.visibility),
    ),
    referenceSource: renderBorrow(params),
    integration: async (fixtureRoot) => {
      const book = { title: "Pune Property Survey 1924", referenceOnly: true, copiesOnShelf: 1 };
      const flag = (await invokeExport(
        path.join(fixtureRoot, "src/lending.js"),
        "isReferenceOnly",
        [book],
      )) as boolean;
      const expected = oracleBorrow(
        { tier: "public", openLoans: 0, referenceOnly: flag },
        params,
      );
      return `test("integration: referenceOnly comes from isReferenceOnly()", () => {
  const book = ${JSON.stringify(book)};
  const referenceOnly = isReferenceOnly(book);
  assert.equal(referenceOnly, ${flag});
  assert.deepEqual(canBorrow({ tier: "public", openLoans: 0, referenceOnly }), ${JSON.stringify(expected)});
});`;
    },
  };
}

function buildHold(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const params: HoldParams = {
    memberId: pick(rng, ["M-1042", "M-2201", "M-0177"]),
    otherMemberId: pick(rng, ["M-3300", "M-4419"]),
    expiresAt: pick(rng, ["2026-12-01T10:00:00Z", "2026-12-20T18:30:00Z"]),
    pickupNeedsCopy: rng() < 0.5,
  };
  const readyCopies = params.pickupNeedsCopy ? 2 : 0;
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "holder arrives while the hold is open",
      visibility: "public",
      input: {
        reservedBy: params.memberId,
        memberId: params.memberId,
        expiresAt: params.expiresAt,
        now: params.expiresAt,
        copies: readyCopies,
      },
    },
    {
      name: "someone else asks",
      visibility: "public",
      input: {
        reservedBy: params.memberId,
        memberId: params.otherMemberId,
        expiresAt: params.expiresAt,
        now: params.expiresAt,
        copies: 2,
      },
    },
    {
      name: "one second after expiry",
      visibility: "hidden",
      input: {
        reservedBy: params.memberId,
        memberId: params.memberId,
        expiresAt: params.expiresAt,
        now: bumpSecond(params.expiresAt),
        copies: 2,
      },
    },
    {
      name: "no copy on the shelf",
      visibility: "hidden",
      input: {
        reservedBy: params.memberId,
        memberId: params.memberId,
        expiresAt: params.expiresAt,
        now: params.expiresAt,
        copies: 0,
      },
    },
    {
      name: "bad timestamp",
      visibility: "hidden",
      input: {
        reservedBy: params.memberId,
        memberId: params.memberId,
        expiresAt: params.expiresAt,
        now: "2026-12-01",
        copies: 1,
      },
    },
    {
      name: "blank member",
      visibility: "hidden",
      input: {
        reservedBy: "",
        memberId: params.memberId,
        expiresAt: params.expiresAt,
        now: params.expiresAt,
        copies: 1,
      },
    },
  ];
  const shelfRule = params.pickupNeedsCopy
    ? `R6. If copies is greater than 0, return { state: "READY", reason: "READY" }. If copies is 0, return { state: "WAITING", reason: "WAITING" }.`
    : `R6. Return { state: "READY", reason: "READY" } even when copies is 0. A runner pulls the book from the stacks.`;
  return {
    params: asRecord(params),
    difficulty: params.pickupNeedsCopy ? "standard" : "adversarial",
    title: `Decide whether hold ${params.memberId} can be picked up`,
    summary: params.pickupNeedsCopy
      ? "A hold is ready only for the member who reserved it, only before expiry, and only when a copy is on the shelf."
      : "A hold is ready for the reserving member until expiry even if the shelf count is zero, because a runner fetches it.",
    rules: [
      `R1. If copies is not a non-negative integer, return { state: "INVALID", reason: "INVALID_COPIES" }.`,
      `R2. expiresAt and now must match /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$/. Otherwise return { state: "INVALID", reason: "INVALID_TIME" }.`,
      `R3. reservedBy and memberId must be non-empty strings. Otherwise return { state: "INVALID", reason: "INVALID_MEMBER" }.`,
      `R4. If reservedBy is not memberId, return { state: "NOT_YOURS", reason: "NOT_YOURS" }.`,
      `R5. If now is strictly greater than expiresAt, compared as strings, return { state: "EXPIRED", reason: "EXPIRED" }. Equal timestamps are still inside the hold.`,
      shelfRule,
      `R7. Apply the checks in the order R1, R2, R3, R4, R5, R6.`,
    ],
    cases: inputs.map((item) =>
      testCase(item.name, item.input, asRecord(oracleHold(item.input, params)), item.visibility),
    ),
    referenceSource: renderHold(params),
    integration: async (fixtureRoot) => {
      const book = { id: "PCL-103", title: "Workshop Arithmetic", referenceOnly: false, copiesOnShelf: 0 };
      const copies = (await invokeExport(
        path.join(fixtureRoot, "src/lending.js"),
        "copiesAvailable",
        [book],
      )) as number;
      const input = {
        reservedBy: params.memberId,
        memberId: params.memberId,
        expiresAt: params.expiresAt,
        now: params.expiresAt,
        copies,
      };
      const expected = oracleHold(input, params);
      return `test("integration: copies come from copiesAvailable()", () => {
  const book = ${JSON.stringify(book)};
  const copies = copiesAvailable(book);
  assert.equal(copies, ${copies});
  assert.deepEqual(holdStatus({
    reservedBy: ${JSON.stringify(params.memberId)},
    memberId: ${JSON.stringify(params.memberId)},
    expiresAt: ${JSON.stringify(params.expiresAt)},
    now: ${JSON.stringify(params.expiresAt)},
    copies,
  }), ${JSON.stringify(expected)});
});`;
    },
  };
}

function buildFreeze(seed: number): BuiltFamily {
  const rng = mulberry32(seed);
  const frozenFrom = pick(rng, ["2026-08-01", "2026-09-10"]);
  const params: FreezeParams = {
    staffBypass: rng() < 0.5,
    frozenFrom,
    frozenUntil: addDays(frozenFrom, 14),
  };
  const staffRule = params.staffBypass
    ? `R5. Staff may borrow during a freeze. If the date is inside the freeze and tier is "staff", return { allowed: true, reason: "STAFF_BYPASS" }. Any other frozen tier returns { allowed: false, reason: "FROZEN" }.`
    : `R5. No tier can borrow during a freeze. If the date is inside the freeze, return { allowed: false, reason: "FROZEN" }.`;
  const inputs: { name: string; input: Record<string, unknown>; visibility: "public" | "hidden" }[] = [
    {
      name: "public reader before the freeze",
      visibility: "public",
      input: {
        tier: "public",
        frozenFrom: params.frozenFrom,
        frozenUntil: params.frozenUntil,
        onDate: addDays(params.frozenFrom, -1),
      },
    },
    {
      name: "public reader on the first frozen day",
      visibility: "public",
      input: {
        tier: "public",
        frozenFrom: params.frozenFrom,
        frozenUntil: params.frozenUntil,
        onDate: params.frozenFrom,
      },
    },
    {
      name: "public reader on the last frozen day",
      visibility: "hidden",
      input: {
        tier: "public",
        frozenFrom: params.frozenFrom,
        frozenUntil: params.frozenUntil,
        onDate: params.frozenUntil,
      },
    },
    {
      name: "day after the freeze",
      visibility: "hidden",
      input: {
        tier: "student",
        frozenFrom: params.frozenFrom,
        frozenUntil: params.frozenUntil,
        onDate: addDays(params.frozenUntil, 1),
      },
    },
    {
      name: "staff during the freeze",
      visibility: "hidden",
      input: {
        tier: "staff",
        frozenFrom: params.frozenFrom,
        frozenUntil: params.frozenUntil,
        onDate: params.frozenUntil,
      },
    },
    {
      name: "reversed range",
      visibility: "hidden",
      input: {
        tier: "public",
        frozenFrom: params.frozenUntil,
        frozenUntil: params.frozenFrom,
        onDate: params.frozenFrom,
      },
    },
    {
      name: "slashed date",
      visibility: "hidden",
      input: {
        tier: "public",
        frozenFrom: "2026/08/01",
        frozenUntil: params.frozenUntil,
        onDate: params.frozenFrom,
      },
    },
  ];
  return {
    params: asRecord(params),
    difficulty: params.staffBypass ? "adversarial" : "standard",
    title: "Honour a Pune Central Library membership freeze",
    summary: params.staffBypass
      ? `Freeze dates ${params.frozenFrom} through ${params.frozenUntil} are inclusive. Staff can still borrow.`
      : `Freeze dates ${params.frozenFrom} through ${params.frozenUntil} are inclusive for every tier, including staff.`,
    rules: [
      `R1. frozenFrom, frozenUntil, and onDate must match /^\\d{4}-\\d{2}-\\d{2}$/. Otherwise return { allowed: false, reason: "INVALID_DATE" }.`,
      `R2. If frozenFrom is strictly after frozenUntil, return { allowed: false, reason: "INVALID_RANGE" }.`,
      `R3. tier must be "student", "public", or "staff". Otherwise return { allowed: false, reason: "UNKNOWN_TIER" }.`,
      `R4. A date is inside the freeze when it is greater than or equal to frozenFrom and less than or equal to frozenUntil.`,
      staffRule,
      `R6. If the date is outside the freeze, return { allowed: true, reason: "ALLOWED" }.`,
      `R7. Apply the checks in the order R1, R2, R3, then the freeze rules.`,
    ],
    cases: inputs.map((item) =>
      testCase(item.name, item.input, asRecord(oracleFreeze(item.input, params)), item.visibility),
    ),
    referenceSource: renderFreeze(params),
    integration: async (fixtureRoot) => {
      const member = { id: "M-0177", name: "Leela Deshpande", tier: "staff" };
      const tier = (await invokeExport(
        path.join(fixtureRoot, "src/lending.js"),
        "membershipTier",
        [member],
      )) as string;
      const input = {
        tier,
        frozenFrom: params.frozenFrom,
        frozenUntil: params.frozenUntil,
        onDate: params.frozenFrom,
      };
      const expected = oracleFreeze(input, params);
      return `test("integration: tier comes from membershipTier()", () => {
  const tier = membershipTier(${JSON.stringify(member)});
  assert.equal(tier, ${JSON.stringify(tier)});
  assert.deepEqual(borrowWindow({
    tier,
    frozenFrom: ${JSON.stringify(params.frozenFrom)},
    frozenUntil: ${JSON.stringify(params.frozenUntil)},
    onDate: ${JSON.stringify(params.frozenFrom)},
  }), ${JSON.stringify(expected)});
});`;
    },
  };
}

export const FAMILIES: FamilySpec[] = [
  {
    id: "discount-code",
    codebaseId: "narmada-mart",
    title: "Discount codes",
    blurb: "Quote a code against the existing paise subtotal, with expiry, a minimum basket, and an optional cap.",
    variation: "parameters",
    requiredExports: ["subtotal"],
    relatedFiles: ["src/pricing.js", "src/catalog.js"],
    solutionFilename: "discount.js",
    exportName: "quoteDiscount",
    signature: "quoteDiscount({ code, subtotalPaise, now })",
    mutantFlag: "MUTANT_SKIP_EXPIRY",
    mutantReason: "The broken solution ignores the expiry date.",
    fixtureImports: [{ local: "subtotal", from: "pricing.js" }],
    build: buildDiscount,
  },
  {
    id: "shipping-waiver",
    codebaseId: "narmada-mart",
    title: "Shipping waiver",
    blurb: "Waive a local delivery fee above a threshold, and keep charging remote pincodes.",
    variation: "parameters",
    requiredExports: ["subtotal"],
    relatedFiles: ["src/pricing.js"],
    solutionFilename: "shipping.js",
    exportName: "quoteShipping",
    signature: "quoteShipping({ subtotalPaise, pincode })",
    mutantFlag: "MUTANT_WAIVE_REMOTE",
    mutantReason: "The broken solution also waives remote pincodes.",
    fixtureImports: [{ local: "subtotal", from: "pricing.js" }],
    build: buildShipping,
  },
  {
    id: "loyalty-redeem",
    codebaseId: "narmada-mart",
    title: "Loyalty redemption",
    blurb: "Spend whole points up to a share of the subtotal.",
    variation: "parameters",
    requiredExports: ["subtotal"],
    relatedFiles: ["src/pricing.js"],
    solutionFilename: "loyalty.js",
    exportName: "quoteLoyalty",
    signature: "quoteLoyalty({ subtotalPaise, points })",
    mutantFlag: "MUTANT_IGNORE_CAP",
    mutantReason: "The broken solution ignores the maximum share of the subtotal.",
    fixtureImports: [{ local: "subtotal", from: "pricing.js" }],
    build: buildLoyalty,
  },
  {
    id: "gst-split",
    codebaseId: "narmada-mart",
    title: "GST split",
    blurb: "Split a floored GST total into CGST/SGST or IGST using the existing tax helper.",
    variation: "parameters",
    requiredExports: ["gstPaise"],
    relatedFiles: ["src/tax.js", "src/pricing.js"],
    solutionFilename: "taxsplit.js",
    exportName: "splitTax",
    signature: "splitTax({ taxablePaise, buyerState })",
    mutantFlag: "MUTANT_ALWAYS_IGST",
    mutantReason: "The broken solution charges IGST even for an intra-state buyer.",
    fixtureImports: [{ local: "gstPaise", from: "tax.js" }],
    build: buildGst,
  },
  {
    id: "late-fine",
    codebaseId: "pune-library",
    title: "Late fines",
    blurb: "Charge a capped daily fine with grace days, a student rate, and a staff waiver.",
    variation: "parameters",
    requiredExports: ["loanPeriodDays"],
    relatedFiles: ["src/lending.js"],
    solutionFilename: "fine.js",
    exportName: "quoteFine",
    signature: "quoteFine({ daysLate, memberTier })",
    mutantFlag: "MUTANT_IGNORE_CAP",
    mutantReason: "The broken solution does not cap the fine.",
    fixtureImports: [{ local: "loanPeriodDays", from: "lending.js" }],
    build: buildFine,
  },
  {
    id: "borrow-limit",
    codebaseId: "pune-library",
    title: "Borrow limits",
    blurb: "Block reference-only books and readers who are already at their tier limit.",
    variation: "parameters",
    requiredExports: ["isReferenceOnly"],
    relatedFiles: ["src/lending.js", "src/catalog.js"],
    solutionFilename: "borrow.js",
    exportName: "canBorrow",
    signature: "canBorrow({ tier, openLoans, referenceOnly })",
    mutantFlag: "MUTANT_ALLOW_REFERENCE",
    mutantReason: "The broken solution lends reference-only books.",
    fixtureImports: [{ local: "isReferenceOnly", from: "lending.js" }],
    build: buildBorrow,
  },
  {
    id: "reservation-hold",
    codebaseId: "pune-library",
    title: "Reservation holds",
    blurb: "Tell the desk whether a hold is ready, waiting, expired, or for someone else.",
    variation: "parameters",
    requiredExports: ["copiesAvailable"],
    relatedFiles: ["src/lending.js", "src/catalog.js"],
    solutionFilename: "hold.js",
    exportName: "holdStatus",
    signature: "holdStatus({ reservedBy, memberId, expiresAt, now, copies })",
    mutantFlag: "MUTANT_SKIP_EXPIRY",
    mutantReason: "The broken solution treats an expired hold as still open.",
    fixtureImports: [{ local: "copiesAvailable", from: "lending.js" }],
    build: buildHold,
  },
  {
    id: "membership-freeze",
    codebaseId: "pune-library",
    title: "Membership freeze",
    blurb: "Block borrows on inclusive freeze dates, with an optional staff bypass.",
    variation: "parameters",
    requiredExports: ["membershipTier"],
    relatedFiles: ["src/lending.js"],
    solutionFilename: "freeze.js",
    exportName: "borrowWindow",
    signature: "borrowWindow({ tier, frozenFrom, frozenUntil, onDate })",
    mutantFlag: "MUTANT_EXCLUSIVE_UNTIL",
    mutantReason: "The broken solution treats the last freeze date as already open.",
    fixtureImports: [{ local: "membershipTier", from: "lending.js" }],
    build: buildFreeze,
  },
];

export function familyById(id: string): FamilySpec {
  const family = FAMILIES.find((item) => item.id === id);
  if (!family) throw new Error(`Unknown task family ${id}`);
  return family;
}
