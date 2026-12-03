/**
 * Cart math for the fictional Narmada Mart checkout.
 * Money is integer paise. Callers must not pass rupee floats.
 */

export function lineTotal(item) {
  if (!item || !Number.isInteger(item.unitPricePaise) || item.unitPricePaise < 0) {
    throw new Error("unitPricePaise must be a non-negative integer");
  }
  if (!Number.isInteger(item.qty) || item.qty < 0) {
    throw new Error("qty must be a non-negative integer");
  }
  return item.unitPricePaise * item.qty;
}

export function subtotal(items) {
  if (!Array.isArray(items)) {
    throw new Error("items must be an array");
  }
  return items.reduce((sum, item) => sum + lineTotal(item), 0);
}
