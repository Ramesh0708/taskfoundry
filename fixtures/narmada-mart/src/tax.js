/**
 * GST helper for the fictional Narmada Mart checkout.
 * rateBps is basis points: 1800 means 18 percent.
 * The result is floored to paise.
 */

export function gstPaise(taxablePaise, rateBps) {
  if (!Number.isInteger(taxablePaise) || taxablePaise < 0) {
    throw new Error("taxablePaise must be a non-negative integer");
  }
  if (!Number.isInteger(rateBps) || rateBps < 0) {
    throw new Error("rateBps must be a non-negative integer");
  }
  return Math.floor((taxablePaise * rateBps) / 10000);
}
