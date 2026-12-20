import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeCover } from '../server/services/stockCover.js';
import { landedCostIdrPerKg, pctVs } from '../server/services/landedCost.js';
import { recommend } from '../server/services/recommendation.js';
import { validateQuote, needsReview } from '../server/services/quoteValidation.js';
import { templateDraft } from '../server/services/rfqDraft.js';

const sample = JSON.parse(readFileSync(new URL('../server/data/sample.json', import.meta.url), 'utf8'));
const red = sample.materials[0];
const fx = { fxUsdIdr: sample.fxUsdIdr, importDutyClearanceRate: sample.importDutyClearanceRate };

test('stock cover for Reactive Dye Red', () => {
  const c = computeCover(red, sample.asOf);
  assert.equal(c.coverDays, 13.2);
  assert.equal(c.reorderPointKg, 3220);
  assert.equal(c.stockoutDate, '2027-01-02');
  assert.equal(c.status, 'critical');
  assert.equal(c.recommendedQtyKg, 4000);
});

test('other materials are classified', () => {
  assert.equal(computeCover(sample.materials[1], sample.asOf).status, 'watch');
  assert.equal(computeCover(sample.materials[2], sample.asOf).status, 'overstock');
});

test('landed cost normalises currency, freight and import uplift', () => {
  const by = Object.fromEntries(sample.rawReplies.map((q) => [q.id, landedCostIdrPerKg(q, fx)]));
  assert.deepEqual(by, { A: 101500, B: 98485, C: 99300, D: 95893 });
  assert.equal(pctVs(98485, 97500), 1);
});

test('quote validation catches bad fields and low confidence', () => {
  assert.deepEqual(validateQuote(sample.rawReplies[0]), []);
  assert.ok(validateQuote({ ...sample.rawReplies[0], pricePerKg: -1 }).length > 0);
  assert.equal(needsReview(sample.rawReplies[3]), true);
  assert.equal(needsReview(sample.rawReplies[0]), false);
});

test('recommendation splits the order so stock never runs out', () => {
  const cover = { ...computeCover(red, sample.asOf), onHand: red.onHand, openPO: red.openPO };
  const quotes = sample.rawReplies.map((q) => ({
    ...q,
    supplierName: sample.suppliers.find((s) => s.id === q.supplierId).name,
    landedPerKg: landedCostIdrPerKg(q, fx)
  }));
  const r = recommend({ cover, quotes, totalQtyKg: 4000, minLotKg: 500, market: 97500, lastPricePerKg: 99000 });
  assert.equal(r.plan.type, 'split');
  const [bridge, main] = r.plan.orders;
  assert.equal(bridge.supplierId, 'C');
  assert.equal(bridge.qtyKg, 1500);
  assert.equal(main.supplierId, 'B');
  assert.equal(main.qtyKg, 2500);
  assert.equal(r.totalIdr, 395162500);
  assert.equal(r.vsMarketPct, 1.3);
  assert.equal(r.vsLastPricePct, -0.2);
  assert.ok(r.minStockKg > 0, 'stock must stay above zero');
  assert.ok(r.rejected.some((x) => x.id === 'D'), 'cheapest but slow supplier is rejected with a reason');
});

test('RFQ templates keep reference and quantity in both languages', () => {
  const input = { reference: 'RFQ-2026-0142', material: red, qtyKg: 4000, deadline: { en: 'Thursday', id: 'Kamis' } };
  const en = templateDraft({ ...input, lang: 'en' });
  const id = templateDraft({ ...input, lang: 'id' });
  assert.ok(en.includes('RFQ-2026-0142') && en.includes('4,000 kg'));
  assert.ok(id.includes('RFQ-2026-0142') && id.includes('4.000 kg'));
});
