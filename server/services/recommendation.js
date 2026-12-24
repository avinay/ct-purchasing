// Transparent order suggestion: stock-out safe first, then lowest landed cost.
// No AI is involved in the numbers. A language model may only write the explanation.

import { roundUpTo } from './stockCover.js';

export function recommend({ cover, quotes, totalQtyKg, minLotKg, market, lastPricePerKg }) {
  const daily = cover.dailyUse;
  const byCost = [...quotes].sort((a, b) => a.landedPerKg - b.landedPerKg);
  const feasibleNow = byCost.filter((q) => q.leadDays <= cover.coverDays);

  const rejected = [];
  let plan = null;

  for (const main of byCost) {
    if (main.leadDays <= cover.coverDays) {
      plan = { type: 'single', orders: [{ quote: main, qtyKg: totalQtyKg }] };
      break;
    }
    const gapKg = (main.leadDays - cover.coverDays) * daily;
    const bridgeQty = roundUpTo(gapKg, minLotKg);
    const bridge = feasibleNow[0];
    if (!bridge) { rejected.push({ id: main.id, reason: 'No supplier can deliver before stock runs out' }); continue; }
    if (bridgeQty > totalQtyKg * 0.5) {
      rejected.push({ id: main.id, reason: `Lead time of ${main.leadDays} days needs a bridge order of ${bridgeQty} kg, more than half the total` });
      continue;
    }
    plan = {
      type: 'split',
      orders: [
        { quote: bridge, qtyKg: bridgeQty, role: 'bridge' },
        { quote: main, qtyKg: totalQtyKg - bridgeQty, role: 'main' }
      ]
    };
    break;
  }

  if (!plan) return { plan: null, rejected };

  const orders = plan.orders.map((o) => ({
    supplierId: o.quote.supplierId,
    supplierName: o.quote.supplierName,
    supplierMeta: o.quote.supplierMeta,
    role: o.role || 'main',
    qtyKg: o.qtyKg,
    landedPerKg: o.quote.landedPerKg,
    leadDays: o.quote.leadDays,
    payment: o.quote.payment,
    lineTotalIdr: o.qtyKg * o.quote.landedPerKg
  }));
  const totalIdr = orders.reduce((s, o) => s + o.lineTotalIdr, 0);
  const avgPerKg = totalIdr / totalQtyKg;
  const minStock = minimumStock(cover, orders);

  return {
    plan: { type: plan.type, orders },
    totalQtyKg,
    totalIdr,
    avgPerKg: Math.round(avgPerKg),
    vsMarketPct: Math.round(((avgPerKg - market) / market) * 1000) / 10,
    vsLastPricePct: Math.round(((avgPerKg - lastPricePerKg) / lastPricePerKg) * 1000) / 10,
    minStockKg: Math.round(minStock.kg),
    minStockDay: minStock.day,
    rejected
  };
}

// Lowest projected stock over 30 days with the planned deliveries.
export function minimumStock(cover, orders, horizon = 30) {
  let min = { kg: cover.onHand + cover.openPO, day: 0 };
  for (let d = 0; d <= horizon; d += 1) {
    // Count only deliveries that landed before day d, so the dip just before a delivery shows.
    const before = orders.filter((o) => o.leadDays < d).reduce((s, o) => s + o.qtyKg, 0);
    const stock = cover.onHand + cover.openPO - cover.dailyUse * d + before;
    if (stock < min.kg) min = { kg: stock, day: d };
  }
  return min;
}
