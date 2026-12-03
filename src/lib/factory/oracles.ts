export type DiscountParams = {
  code: string;
  kind: "percent" | "flat";
  percent: number;
  flatPaise: number;
  minSubtotalPaise: number;
  expiresOn: string;
  capPaise: number | null;
};

export type ShippingParams = {
  freeAbovePaise: number;
  standardFeePaise: number;
  remoteFeePaise: number;
  remotePrefixes: string[];
};

export type LoyaltyParams = {
  paisePerPoint: number;
  minPoints: number;
  maxShareBps: number;
};

export type GstParams = {
  rateBps: number;
  sellerState: string;
};

export type FineParams = {
  graceDays: number;
  perDayPaise: number;
  capPaise: number;
  studentMultiplierBps: number;
};

export type BorrowParams = {
  limits: { student: number; public: number; staff: number };
};

export type HoldParams = {
  memberId: string;
  otherMemberId: string;
  expiresAt: string;
  pickupNeedsCopy: boolean;
};

export type FreezeParams = {
  staffBypass: boolean;
  frozenFrom: string;
  frozenUntil: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export function oracleDiscount(
  input: { code?: unknown; subtotalPaise?: unknown; now?: unknown },
  params: DiscountParams,
) {
  const subtotal = input.subtotalPaise;
  if (!Number.isInteger(subtotal) || (subtotal as number) < 0) {
    return { discountPaise: 0, totalPaise: 0, reason: "INVALID_SUBTOTAL" };
  }
  const subtotalPaise = subtotal as number;
  if (typeof input.now !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(input.now)) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "INVALID_DATE" };
  }
  if (input.code == null || String(input.code).trim() === "") {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "NO_CODE" };
  }
  if (String(input.code).trim().toLowerCase() !== params.code.toLowerCase()) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "UNKNOWN_CODE" };
  }
  if (input.now.slice(0, 10) > params.expiresOn) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "EXPIRED" };
  }
  if (subtotalPaise < params.minSubtotalPaise) {
    return { discountPaise: 0, totalPaise: subtotalPaise, reason: "MIN_SUBTOTAL" };
  }
  let discount =
    params.kind === "percent"
      ? Math.floor((subtotalPaise * params.percent) / 100)
      : params.flatPaise;
  if (params.capPaise != null) discount = Math.min(discount, params.capPaise);
  discount = Math.min(Math.max(discount, 0), subtotalPaise);
  return {
    discountPaise: discount,
    totalPaise: subtotalPaise - discount,
    reason: "APPLIED",
  };
}

export function oracleShipping(
  input: { subtotalPaise?: unknown; pincode?: unknown },
  params: ShippingParams,
) {
  const subtotal = input.subtotalPaise;
  if (!Number.isInteger(subtotal) || (subtotal as number) < 0) {
    return { feePaise: 0, reason: "INVALID_SUBTOTAL" };
  }
  const subtotalPaise = subtotal as number;
  const pin = typeof input.pincode === "string" ? input.pincode.trim() : "";
  if (!/^\d{6}$/.test(pin)) {
    return { feePaise: params.standardFeePaise, reason: "INVALID_PIN" };
  }
  const remote = params.remotePrefixes.some((prefix) => pin.startsWith(prefix));
  if (!remote && subtotalPaise >= params.freeAbovePaise) {
    return { feePaise: 0, reason: "WAIVED" };
  }
  return {
    feePaise: remote ? params.remoteFeePaise : params.standardFeePaise,
    reason: "CHARGED",
  };
}

export function oracleLoyalty(
  input: { subtotalPaise?: unknown; points?: unknown },
  params: LoyaltyParams,
) {
  const subtotal = input.subtotalPaise;
  if (!Number.isInteger(subtotal) || (subtotal as number) < 0) {
    return {
      pointsUsed: 0,
      discountPaise: 0,
      totalPaise: 0,
      reason: "INVALID_SUBTOTAL",
    };
  }
  const subtotalPaise = subtotal as number;
  const points = input.points;
  if (!Number.isInteger(points) || (points as number) < 0) {
    return {
      pointsUsed: 0,
      discountPaise: 0,
      totalPaise: subtotalPaise,
      reason: "INVALID_POINTS",
    };
  }
  const pointCount = points as number;
  if (pointCount < params.minPoints) {
    return {
      pointsUsed: 0,
      discountPaise: 0,
      totalPaise: subtotalPaise,
      reason: "BELOW_MINIMUM",
    };
  }
  const shareCap = Math.floor((subtotalPaise * params.maxShareBps) / 10000);
  const capped = Math.min(pointCount * params.paisePerPoint, shareCap, subtotalPaise);
  const pointsUsed = Math.floor(capped / params.paisePerPoint);
  const discountPaise = pointsUsed * params.paisePerPoint;
  if (pointsUsed === 0) {
    return {
      pointsUsed: 0,
      discountPaise: 0,
      totalPaise: subtotalPaise,
      reason: "NOTHING_TO_REDEEM",
    };
  }
  return {
    pointsUsed,
    discountPaise,
    totalPaise: subtotalPaise - discountPaise,
    reason: "APPLIED",
  };
}

export function oracleGst(
  input: { taxablePaise?: unknown; buyerState?: unknown },
  params: GstParams,
) {
  const taxable = input.taxablePaise;
  if (!Number.isInteger(taxable) || (taxable as number) < 0) {
    return {
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      reason: "INVALID_AMOUNT",
    };
  }
  if (typeof input.buyerState !== "string" || !/^[A-Z]{2}$/.test(input.buyerState)) {
    return {
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      reason: "INVALID_STATE",
    };
  }
  const totalTaxPaise = Math.floor(((taxable as number) * params.rateBps) / 10000);
  if (input.buyerState === params.sellerState) {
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

export function oracleFine(
  input: { daysLate?: unknown; memberTier?: unknown },
  params: FineParams,
) {
  const days = input.daysLate;
  if (!Number.isInteger(days) || (days as number) < 0) {
    return { finePaise: 0, reason: "INVALID_DAYS" };
  }
  const tier = input.memberTier;
  if (tier !== "student" && tier !== "public" && tier !== "staff") {
    return { finePaise: 0, reason: "UNKNOWN_TIER" };
  }
  if (tier === "staff") return { finePaise: 0, reason: "STAFF_WAIVED" };
  const daysLate = days as number;
  if (daysLate <= params.graceDays) {
    return { finePaise: 0, reason: "WITHIN_GRACE" };
  }
  let raw = (daysLate - params.graceDays) * params.perDayPaise;
  if (tier === "student") {
    raw = Math.floor((raw * params.studentMultiplierBps) / 10000);
  }
  if (raw > params.capPaise) return { finePaise: params.capPaise, reason: "CAPPED" };
  return { finePaise: raw, reason: "CHARGED" };
}

export function oracleBorrow(
  input: { tier?: unknown; openLoans?: unknown; referenceOnly?: unknown },
  params: BorrowParams,
) {
  const tier = input.tier;
  if (tier !== "student" && tier !== "public" && tier !== "staff") {
    return { allowed: false, reason: "UNKNOWN_TIER" };
  }
  const loans = input.openLoans;
  if (!Number.isInteger(loans) || (loans as number) < 0) {
    return { allowed: false, reason: "INVALID_LOANS" };
  }
  if (input.referenceOnly === true) {
    return { allowed: false, reason: "REFERENCE_ONLY" };
  }
  const limit = params.limits[tier];
  if ((loans as number) >= limit) return { allowed: false, reason: "AT_LIMIT" };
  return { allowed: true, reason: "ALLOWED" };
}

export function oracleHold(
  input: {
    reservedBy?: unknown;
    memberId?: unknown;
    expiresAt?: unknown;
    now?: unknown;
    copies?: unknown;
  },
  params: HoldParams,
) {
  const copies = input.copies;
  if (!Number.isInteger(copies) || (copies as number) < 0) {
    return { state: "INVALID", reason: "INVALID_COPIES" };
  }
  if (
    typeof input.expiresAt !== "string" ||
    !STAMP.test(input.expiresAt) ||
    typeof input.now !== "string" ||
    !STAMP.test(input.now)
  ) {
    return { state: "INVALID", reason: "INVALID_TIME" };
  }
  if (
    typeof input.reservedBy !== "string" ||
    typeof input.memberId !== "string" ||
    input.reservedBy === "" ||
    input.memberId === ""
  ) {
    return { state: "INVALID", reason: "INVALID_MEMBER" };
  }
  if (input.reservedBy !== input.memberId) {
    return { state: "NOT_YOURS", reason: "NOT_YOURS" };
  }
  if (input.now > input.expiresAt) return { state: "EXPIRED", reason: "EXPIRED" };
  if ((copies as number) > 0 || !params.pickupNeedsCopy) {
    return { state: "READY", reason: "READY" };
  }
  return { state: "WAITING", reason: "WAITING" };
}

export function oracleFreeze(
  input: {
    tier?: unknown;
    frozenFrom?: unknown;
    frozenUntil?: unknown;
    onDate?: unknown;
  },
  params: FreezeParams,
) {
  const dates = [input.frozenFrom, input.frozenUntil, input.onDate];
  if (dates.some((date) => typeof date !== "string" || !DAY.test(date))) {
    return { allowed: false, reason: "INVALID_DATE" };
  }
  const frozenFrom = input.frozenFrom as string;
  const frozenUntil = input.frozenUntil as string;
  const onDate = input.onDate as string;
  if (frozenFrom > frozenUntil) return { allowed: false, reason: "INVALID_RANGE" };
  const tier = input.tier;
  if (tier !== "student" && tier !== "public" && tier !== "staff") {
    return { allowed: false, reason: "UNKNOWN_TIER" };
  }
  const frozen = onDate >= frozenFrom && onDate <= frozenUntil;
  if (frozen && params.staffBypass && tier === "staff") {
    return { allowed: true, reason: "STAFF_BYPASS" };
  }
  if (frozen) return { allowed: false, reason: "FROZEN" };
  return { allowed: true, reason: "ALLOWED" };
}
