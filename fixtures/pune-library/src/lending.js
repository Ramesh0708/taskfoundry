/**
 * Loan helpers for the fictional Pune Central Library desk.
 * Reference-only books do not leave the room.
 */

export function membershipTier(member) {
  if (!member || typeof member.tier !== "string") {
    throw new Error("member.tier is required");
  }
  return member.tier;
}

export function isReferenceOnly(book) {
  return Boolean(book && book.referenceOnly === true);
}

export function copiesAvailable(book) {
  if (!book || !Number.isInteger(book.copiesOnShelf) || book.copiesOnShelf < 0) {
    throw new Error("copiesOnShelf must be a non-negative integer");
  }
  return book.copiesOnShelf;
}

export function loanPeriodDays(member, book) {
  if (isReferenceOnly(book)) return 0;
  const tier = membershipTier(member);
  if (tier === "staff") return 28;
  if (tier === "student") return 14;
  if (tier === "public") return 21;
  throw new Error("unknown membership tier");
}
