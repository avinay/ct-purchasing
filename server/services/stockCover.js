// Deterministic stock-cover rules. Code does the arithmetic; the AI only explains.

const MS_PER_DAY = 86_400_000;

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return new Date(d.getTime() + Math.floor(days) * MS_PER_DAY).toISOString().slice(0, 10);
}

export function computeCover(m, asOf) {
  const coverDays = (m.onHand + m.openPO) / m.dailyUse;
  const reorderPointKg = (m.leadDays + m.bufferDays) * m.dailyUse;
  const lateByDays = Math.max(0, m.leadDays - coverDays);
  let status = 'ok';
  if (coverDays < m.leadDays) status = 'critical';
  else if (coverDays < m.leadDays + m.bufferDays + 14) status = 'watch';
  else if (coverDays > 60) status = 'overstock';
  const recommendedQtyKg = roundUpTo(m.targetDays * m.dailyUse, 500);
  return {
    materialId: m.id,
    name: m.name,
    onHand: m.onHand,
    dailyUse: m.dailyUse,
    openPO: m.openPO,
    leadDays: m.leadDays,
    bufferDays: m.bufferDays,
    coverDays: round1(coverDays),
    reorderPointKg,
    stockoutDate: addDays(asOf, coverDays),
    lateByDays: round1(lateByDays),
    status,
    recommendedQtyKg
  };
}

export function roundUpTo(value, step) {
  return Math.ceil(value / step) * step;
}

export function round1(n) {
  return Math.round(n * 10) / 10;
}
