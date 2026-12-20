// Guardrails between AI extraction and any decision.
// Extracted fields must pass these checks; low-confidence fields go to a human.

const CURRENCIES = new Set(['IDR', 'USD']);
export const CONFIDENCE_THRESHOLD = 0.95;

export function validateQuote(q) {
  const errors = [];
  if (!CURRENCIES.has(q.currency)) errors.push('Unknown currency');
  if (!(q.pricePerKg > 0)) errors.push('Price must be positive');
  if (q.freightPerKg < 0) errors.push('Freight cannot be negative');
  if (!(q.leadDays > 0 && q.leadDays < 120)) errors.push('Lead time out of range');
  if (!(q.validityDays > 0)) errors.push('Validity missing');
  return errors;
}

export function needsReview(q) {
  return q.confidence < CONFIDENCE_THRESHOLD;
}
