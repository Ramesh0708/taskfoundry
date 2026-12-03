import type {
  BorrowParams,
  DiscountParams,
  FineParams,
  FreezeParams,
  GstParams,
  HoldParams,
  LoyaltyParams,
  ShippingParams,
} from "./oracles";
import type { TestCase } from "./types";

function flag(name: string): string {
  return `const ${name} = false;`;
}

export function withMutant(source: string, mutantFlag: string): string {
  const needle = flag(mutantFlag);
  if (!source.includes(needle)) {
    throw new Error(`Reference source is missing ${needle}`);
  }
  return source.replace(needle, `const ${mutantFlag} = true;`);
}

export function renderDiscount(params: DiscountParams): string {
  return `// Reference solution. Hidden from the model under test.
export function quoteDiscount({ code, subtotalPaise, now }) {
  const CODE = ${JSON.stringify(params.code)};
  const KIND = ${JSON.stringify(params.kind)};
  const PERCENT = ${params.percent};
  const FLAT_PAISE = ${params.flatPaise};
  const MIN_SUBTOTAL_PAISE = ${params.minSubtotalPaise};
  const EXPIRES_ON = ${JSON.stringify(params.expiresOn)};
  const CAP_PAISE = ${JSON.stringify(params.capPaise)};
  ${flag("MUTANT_SKIP_EXPIRY")}

  if (!Number.isInteger(subtotalPaise) || subtotalPaise < 0) {
    return { discountPaise: 0, totalPaise: 0, reason: "INVALID_SUBTOTAL" };
  }
  if (typeof now !== "string" || !/^\\d{4}-\\d{2}-\\d{2}/.test(now)) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "INVALID_DATE" };
  }
  if (code == null || String(code).trim() === "") {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "NO_CODE" };
  }
  if (String(code).trim().toLowerCase() !== String(CODE).toLowerCase()) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "UNKNOWN_CODE" };
  }
  const day = now.slice(0, 10);
  if (!MUTANT_SKIP_EXPIRY && day > EXPIRES_ON) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "EXPIRED" };
  }
  if (subtotalPaise < MIN_SUBTOTAL_PAISE) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "MIN_SUBTOTAL" };
  }
  let discount = KIND === "percent" ? Math.floor((subtotalPaise * PERCENT) / 100) : FLAT_PAISE;
  if (CAP_PAISE != null) discount = Math.min(discount, CAP_PAISE);
  discount = Math.min(Math.max(discount, 0), subtotalPaise);
  return { discountPaise: discount, totalPaise: subtotalPaise - discount, reason: "APPLIED" };
}
`;
}

export function renderShipping(params: ShippingParams): string {
  return `// Reference solution. Hidden from the model under test.
export function quoteShipping({ subtotalPaise, pincode }) {
  const FREE_ABOVE_PAISE = ${params.freeAbovePaise};
  const STANDARD_FEE_PAISE = ${params.standardFeePaise};
  const REMOTE_FEE_PAISE = ${params.remoteFeePaise};
  const REMOTE_PREFIXES = ${JSON.stringify(params.remotePrefixes)};
  ${flag("MUTANT_WAIVE_REMOTE")}

  if (!Number.isInteger(subtotalPaise) || subtotalPaise < 0) {
    return { feePaise: 0, reason: "INVALID_SUBTOTAL" };
  }
  const pin = typeof pincode === "string" ? pincode.trim() : "";
  if (!/^\\d{6}$/.test(pin)) {
    return { feePaise: STANDARD_FEE_PAISE, reason: "INVALID_PIN" };
  }
  const remote = REMOTE_PREFIXES.some((prefix) => pin.startsWith(prefix));
  if ((MUTANT_WAIVE_REMOTE || !remote) && subtotalPaise >= FREE_ABOVE_PAISE) {
    return { feePaise: 0, reason: "WAIVED" };
  }
  return { feePaise: remote ? REMOTE_FEE_PAISE : STANDARD_FEE_PAISE, reason: "CHARGED" };
}
`;
}

export function renderLoyalty(params: LoyaltyParams): string {
  return `// Reference solution. Hidden from the model under test.
export function quoteLoyalty({ subtotalPaise, points }) {
  const PAISE_PER_POINT = ${params.paisePerPoint};
  const MIN_POINTS = ${params.minPoints};
  const MAX_SHARE_BPS = ${params.maxShareBps};
  ${flag("MUTANT_IGNORE_CAP")}

  if (!Number.isInteger(subtotalPaise) || subtotalPaise < 0) {
    return { pointsUsed: 0, discountPaise: 0, totalPaise: 0, reason: "INVALID_SUBTOTAL" };
  }
  if (!Number.isInteger(points) || points < 0) {
    return { pointsUsed: 0, discountPaise: 0, totalPaise: subtotalPaise, reason: "INVALID_POINTS" };
  }
  if (points < MIN_POINTS) {
    return { pointsUsed: 0, discountPaise: 0, totalPaise: subtotalPaise, reason: "BELOW_MINIMUM" };
  }
  const shareCap = MUTANT_IGNORE_CAP ? subtotalPaise : Math.floor((subtotalPaise * MAX_SHARE_BPS) / 10000);
  const capped = Math.min(points * PAISE_PER_POINT, shareCap, subtotalPaise);
  const pointsUsed = Math.floor(capped / PAISE_PER_POINT);
  const discountPaise = pointsUsed * PAISE_PER_POINT;
  if (pointsUsed === 0) {
    return { pointsUsed: 0, discountPaise: 0, totalPaise: subtotalPaise, reason: "NOTHING_TO_REDEEM" };
  }
  return { pointsUsed, discountPaise, totalPaise: subtotalPaise - discountPaise, reason: "APPLIED" };
}
`;
}

export function renderGst(params: GstParams): string {
  return `// Reference solution. Hidden from the model under test.
import { gstPaise } from "./tax.js";

export function splitTax({ taxablePaise, buyerState }) {
  const RATE_BPS = ${params.rateBps};
  const SELLER_STATE = ${JSON.stringify(params.sellerState)};
  ${flag("MUTANT_ALWAYS_IGST")}

  if (!Number.isInteger(taxablePaise) || taxablePaise < 0) {
    return { cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalTaxPaise: 0, reason: "INVALID_AMOUNT" };
  }
  if (typeof buyerState !== "string" || !/^[A-Z]{2}$/.test(buyerState)) {
    return { cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalTaxPaise: 0, reason: "INVALID_STATE" };
  }
  const totalTaxPaise = gstPaise(taxablePaise, RATE_BPS);
  const intra = buyerState === SELLER_STATE && !MUTANT_ALWAYS_IGST;
  if (intra) {
    const cgstPaise = Math.floor(totalTaxPaise / 2);
    return {
      cgstPaise,
      sgstPaise: totalTaxPaise - cgstPaise,
      igstPaise: 0,
      totalTaxPaise,
      reason: "INTRA_STATE",
    };
  }
  return {
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: totalTaxPaise,
    totalTaxPaise,
    reason: "INTER_STATE",
  };
}
`;
}

export function renderFine(params: FineParams): string {
  return `// Reference solution. Hidden from the model under test.
export function quoteFine({ daysLate, memberTier }) {
  const GRACE_DAYS = ${params.graceDays};
  const PER_DAY_PAISE = ${params.perDayPaise};
  const CAP_PAISE = ${params.capPaise};
  const STUDENT_MULTIPLIER_BPS = ${params.studentMultiplierBps};
  ${flag("MUTANT_IGNORE_CAP")}

  if (!Number.isInteger(daysLate) || daysLate < 0) {
    return { finePaise: 0, reason: "INVALID_DAYS" };
  }
  if (memberTier !== "student" && memberTier !== "public" && memberTier !== "staff") {
    return { finePaise: 0, reason: "UNKNOWN_TIER" };
  }
  if (memberTier === "staff") return { finePaise: 0, reason: "STAFF_WAIVED" };
  if (daysLate <= GRACE_DAYS) return { finePaise: 0, reason: "WITHIN_GRACE" };
  let raw = (daysLate - GRACE_DAYS) * PER_DAY_PAISE;
  if (memberTier === "student") raw = Math.floor((raw * STUDENT_MULTIPLIER_BPS) / 10000);
  if (!MUTANT_IGNORE_CAP && raw > CAP_PAISE) return { finePaise: CAP_PAISE, reason: "CAPPED" };
  return { finePaise: raw, reason: "CHARGED" };
}
`;
}

export function renderBorrow(params: BorrowParams): string {
  return `// Reference solution. Hidden from the model under test.
export function canBorrow({ tier, openLoans, referenceOnly }) {
  const LIMITS = ${JSON.stringify(params.limits)};
  ${flag("MUTANT_ALLOW_REFERENCE")}

  if (tier !== "student" && tier !== "public" && tier !== "staff") {
    return { allowed: false, reason: "UNKNOWN_TIER" };
  }
  if (!Number.isInteger(openLoans) || openLoans < 0) {
    return { allowed: false, reason: "INVALID_LOANS" };
  }
  if (!MUTANT_ALLOW_REFERENCE && referenceOnly === true) {
    return { allowed: false, reason: "REFERENCE_ONLY" };
  }
  if (openLoans >= LIMITS[tier]) return { allowed: false, reason: "AT_LIMIT" };
  return { allowed: true, reason: "ALLOWED" };
}
`;
}

export function renderHold(params: HoldParams): string {
  return `// Reference solution. Hidden from the model under test.
export function holdStatus({ reservedBy, memberId, expiresAt, now, copies }) {
  const PICKUP_NEEDS_COPY = ${params.pickupNeedsCopy ? "true" : "false"};
  ${flag("MUTANT_SKIP_EXPIRY")}
  const STAMP = /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$/;

  if (!Number.isInteger(copies) || copies < 0) {
    return { state: "INVALID", reason: "INVALID_COPIES" };
  }
  if (typeof expiresAt !== "string" || !STAMP.test(expiresAt) || typeof now !== "string" || !STAMP.test(now)) {
    return { state: "INVALID", reason: "INVALID_TIME" };
  }
  if (typeof reservedBy !== "string" || typeof memberId !== "string" || reservedBy === "" || memberId === "") {
    return { state: "INVALID", reason: "INVALID_MEMBER" };
  }
  if (reservedBy !== memberId) return { state: "NOT_YOURS", reason: "NOT_YOURS" };
  if (!MUTANT_SKIP_EXPIRY && now > expiresAt) return { state: "EXPIRED", reason: "EXPIRED" };
  if (copies > 0 || !PICKUP_NEEDS_COPY) return { state: "READY", reason: "READY" };
  return { state: "WAITING", reason: "WAITING" };
}
`;
}

export function renderFreeze(params: FreezeParams): string {
  return `// Reference solution. Hidden from the model under test.
export function borrowWindow({ tier, frozenFrom, frozenUntil, onDate }) {
  const STAFF_BYPASS = ${params.staffBypass ? "true" : "false"};
  ${flag("MUTANT_EXCLUSIVE_UNTIL")}
  const DAY = /^\\d{4}-\\d{2}-\\d{2}$/;

  if (![frozenFrom, frozenUntil, onDate].every((date) => typeof date === "string" && DAY.test(date))) {
    return { allowed: false, reason: "INVALID_DATE" };
  }
  if (frozenFrom > frozenUntil) return { allowed: false, reason: "INVALID_RANGE" };
  if (tier !== "student" && tier !== "public" && tier !== "staff") {
    return { allowed: false, reason: "UNKNOWN_TIER" };
  }
  const frozen = frozenFrom <= onDate && (MUTANT_EXCLUSIVE_UNTIL ? onDate < frozenUntil : onDate <= frozenUntil);
  if (frozen && STAFF_BYPASS && tier === "staff") return { allowed: true, reason: "STAFF_BYPASS" };
  if (frozen) return { allowed: false, reason: "FROZEN" };
  return { allowed: true, reason: "ALLOWED" };
}
`;
}

export function renderTests(options: {
  exportName: string;
  solutionFilename: string;
  fixtureImports: { local: string; from: string }[];
  cases: TestCase[];
  integration: string;
}): string {
  const imports = options.fixtureImports
    .map((item) => `import { ${item.local} } from "../src/${item.from}";`)
    .join("\n");
  return `import assert from "node:assert/strict";
import test from "node:test";
import { ${options.exportName} } from "../src/${options.solutionFilename}";
${imports}

const cases = ${JSON.stringify(options.cases, null, 2)};

for (const current of cases) {
  test(current.name + " [" + current.visibility + "]", () => {
    assert.deepEqual(${options.exportName}(current.input), current.expected);
  });
}

${options.integration}
`;
}

export function renderPrompt(options: {
  codebaseName: string;
  title: string;
  summary: string;
  solutionFilename: string;
  exportName: string;
  signature: string;
  rules: string[];
  files: { path: string; source: string }[];
  publicCases: TestCase[];
}): string {
  const files = options.files
    .map(
      (file) => `### Existing file: ${file.path}\n\n\`\`\`js\n${file.source.trim()}\n\`\`\``,
    )
    .join("\n\n");
  const examples = options.publicCases
    .map(
      (item, index) =>
        `Example ${index + 1} (${item.name})\ninput: ${JSON.stringify(item.input)}\noutput: ${JSON.stringify(item.expected)}`,
    )
    .join("\n\n");
  return `# ${options.title}

Repository: ${options.codebaseName} (fictional demo data).

${options.summary}

Add \`${options.solutionFilename}\` under \`src/\`. Do not modify the existing files.
Export \`${options.exportName}\` with this call shape:

\`\`\`js
${options.signature}
\`\`\`

## Rules

${options.rules.join("\n")}

## Existing code

${files}

## Public examples

These examples are also executed as tests. Further tests are hidden. They follow the same rules, including invalid input and boundaries.

${examples}

## Notes

- Money is integer paise. Do not convert to rupees.
- Dates are zero-padded \`YYYY-MM-DD\` and compare correctly as strings.
- Timestamps, where used, are \`YYYY-MM-DDTHH:mm:ssZ\` and compare correctly as strings.
- Return a plain object. Follow the reason codes exactly.
- The evaluator loads your file from \`src/${options.solutionFilename}\` and imports existing modules from \`src/\` as well.
`;
}
