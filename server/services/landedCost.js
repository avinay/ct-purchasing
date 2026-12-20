// Normalise a supplier quote to landed cost in IDR per kg.
// Imports get an estimated duty and clearance uplift; local quotes do not.

export function landedCostIdrPerKg(quote, { fxUsdIdr, importDutyClearanceRate }) {
  const base = quote.pricePerKg + (quote.freightPerKg || 0);
  const inIdr = quote.currency === 'USD' ? base * fxUsdIdr : base;
  const uplift = quote.imported ? 1 + importDutyClearanceRate : 1;
  return Math.round(inIdr * uplift);
}

export function pctVs(value, reference) {
  return Math.round(((value - reference) / reference) * 1000) / 10;
}
