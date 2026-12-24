import { Router } from 'express';
import { sample, state, log, resetState } from '../state.js';
import { computeCover } from '../services/stockCover.js';
import { landedCostIdrPerKg, pctVs } from '../services/landedCost.js';
import { validateQuote, needsReview } from '../services/quoteValidation.js';
import { recommend } from '../services/recommendation.js';
import { draftRfq } from '../services/rfqDraft.js';
import { sendMail } from '../services/mailer.js';

export const api = Router();

const REFERENCE = 'RFQ-2026-0142';
const DEADLINE = { en: 'Thursday 24 December 2026, 17:00 WIB', id: 'Kamis, 24 Desember 2026, pukul 17.00 WIB' };

const pilot = () => sample.materials.find((m) => m.id === sample.pilotMaterialId);
const coverOf = (m) => computeCover(m, sample.asOf);

api.get('/config', (_req, res) => {
  res.json({
    asOf: sample.asOf,
    plant: sample.plant,
    market: { ...sample.marketReference, lastPricePerKg: sample.lastPricePerKg, fxUsdIdr: sample.fxUsdIdr },
    reference: REFERENCE,
    llmEnabled: Boolean(process.env.ANTHROPIC_API_KEY)
  });
});

api.get('/alerts', (_req, res) => {
  res.json(sample.materials.map(coverOf));
});

api.get('/suppliers', (_req, res) => res.json(sample.suppliers));

api.post('/rfq/draft', async (req, res) => {
  const lang = req.body?.lang === 'id' ? 'id' : 'en';
  const m = pilot();
  const cover = coverOf(m);
  const draft = await draftRfq({ lang, reference: REFERENCE, material: m, qtyKg: cover.recommendedQtyKg, deadline: DEADLINE });
  log('AI', `Drafted the quotation request in ${lang === 'id' ? 'Bahasa Indonesia' : 'English'} (${draft.source})`);
  res.json({ ...draft, reference: REFERENCE, qtyKg: cover.recommendedQtyKg });
});

api.post('/rfq/send', async (req, res) => {
  const { body, supplierIds, lang } = req.body || {};
  const ids = (supplierIds || []).filter((id) => sample.suppliers.some((s) => s.id === id));
  if (!body || ids.length === 0) return res.status(400).json({ error: 'A draft and at least one supplier are required' });
  const m = pilot();
  const cover = coverOf(m);
  const sentTo = ids.map((id) => {
    const s = sample.suppliers.find((x) => x.id === id);
    return { id: s.id, name: s.name, meta: s.meta, onTimePct: s.onTimePct };
  });
  for (const s of sentTo) {
    await sendMail({ to: s.name, subject: REFERENCE, body: body.replaceAll('[Supplier name]', s.name).replaceAll('[Nama pemasok]', s.name) });
  }
  state.rfq = {
    reference: REFERENCE,
    supplierIds: ids,
    sentTo,
    material: { id: m.id, name: m.name },
    qtyKg: cover.recommendedQtyKg,
    lang: lang === 'id' ? 'id' : 'en',
    sentAt: new Date().toISOString(),
    quotesLogged: false,
    repliesViewed: false
  };
  state.confirmed = new Set();
  state.decision = null;
  state.recLogged = false;
  log('Buyer', `Approved and sent ${REFERENCE} to ${sentTo.map((s) => s.name).join(', ')}`);
  res.json({ ok: true, sentTo: sentTo.length, suppliers: sentTo.map((s) => s.name), reference: REFERENCE, sentAt: state.rfq.sentAt });
});

function buildQuotes() {
  const fx = { fxUsdIdr: sample.fxUsdIdr, importDutyClearanceRate: sample.importDutyClearanceRate };
  const mkt = sample.marketReference.pricePerKg;
  const invited = state.rfq?.supplierIds;
  return sample.rawReplies
    .filter((q) => !invited || invited.includes(q.supplierId))
    .map((q) => {
      const supplier = sample.suppliers.find((s) => s.id === q.supplierId);
      const landedPerKg = landedCostIdrPerKg(q, fx);
      return {
        ...q,
        supplierName: supplier.name,
        supplierMeta: supplier.meta,
        onTimePct: supplier.onTimePct,
        landedPerKg,
        vsMarketPct: pctVs(landedPerKg, mkt),
        vsLastPricePct: pctVs(landedPerKg, sample.lastPricePerKg),
        errors: validateQuote(q),
        review: needsReview(q) && !state.confirmed.has(q.id)
      };
    });
}

api.get('/quotes', (_req, res) => {
  if (!state.rfq) return res.status(409).json({ error: 'Send the quotation request first' });
  const quotes = buildQuotes();
  if (!state.rfq.quotesLogged) {
    log('System', `Received ${quotes.length} quotes from ${quotes.map((q) => q.supplierName).join(', ')}`);
    state.rfq.quotesLogged = true;
  }
  state.rfq.repliesViewed = true;
  res.json(quotes);
});

api.get('/enquiries', (_req, res) => {
  if (!state.rfq) return res.json({ enquiries: [] });
  const rfq = state.rfq;
  const quotes = rfq.repliesViewed ? buildQuotes() : [];
  const suppliers = rfq.sentTo.map((s) => {
    const q = quotes.find((x) => x.supplierId === s.id);
    const status = !q ? 'awaiting' : q.review ? 'review' : 'replied';
    return {
      ...s,
      status,
      channel: q ? q.channel : null,
      landedPerKg: q ? q.landedPerKg : null,
      leadDays: q ? q.leadDays : null,
      vsMarketPct: q ? q.vsMarketPct : null
    };
  });
  const answered = suppliers.filter((s) => s.status !== 'awaiting').length;
  const needsReview = suppliers.filter((s) => s.status === 'review').length;
  const status = !answered ? 'awaiting' : needsReview ? 'needs_review' : answered < suppliers.length ? 'partial' : 'replied';
  res.json({
    enquiries: [{
      reference: rfq.reference,
      sentAt: rfq.sentAt,
      material: rfq.material,
      qtyKg: rfq.qtyKg,
      lang: rfq.lang,
      decision: state.decision,
      status,
      answered,
      total: suppliers.length,
      suppliers
    }]
  });
});

api.post('/quotes/:id/confirm', (req, res) => {
  const q = sample.rawReplies.find((r) => r.id === req.params.id);
  if (!q) return res.status(404).json({ error: 'Unknown quote' });
  state.confirmed.add(q.id);
  log('Buyer', `Confirmed ${q.lowConfidenceField === 'validityDays' ? 'quote validity' : (q.lowConfidenceField || 'flagged field')} for ${sample.suppliers.find((s) => s.id === q.supplierId).name}`);
  res.json({ ok: true });
});

api.get('/recommendation', (_req, res) => {
  if (!state.rfq) return res.status(409).json({ error: 'Send the quotation request first' });
  const m = pilot();
  const cover = coverOf(m);
  const quotes = buildQuotes();
  if (quotes.some((q) => q.review)) return res.status(409).json({ error: 'Confirm the flagged quote fields first' });
  const result = recommend({
    cover: { ...cover, onHand: m.onHand, openPO: m.openPO },
    quotes,
    totalQtyKg: cover.recommendedQtyKg,
    minLotKg: m.minLotKg,
    market: sample.marketReference.pricePerKg,
    lastPricePerKg: sample.lastPricePerKg
  });
  if (!state.recLogged) {
    log('AI', 'Suggested an order based on landed cost and stock cover');
    state.recLogged = true;
  }
  res.json({ ...result, cover });
});

api.post('/decision', (req, res) => {
  const { action, reason } = req.body || {};
  if (action === 'approve') {
    state.decision = 'approved';
    log('Buyer', 'Approved the suggestion and the draft purchase orders');
  } else if (action === 'override') {
    state.decision = 'override';
    log('Buyer', `Chose a different option. Reason: ${reason || 'not given'}`);
  } else return res.status(400).json({ error: 'Unknown action' });
  res.json({ ok: true, decision: state.decision });
});

api.post('/feedback', (req, res) => {
  log('Buyer', `Marked the alert as ${req.body?.useful === false ? 'not useful' : 'useful'} (used to tune thresholds)`);
  res.json({ ok: true });
});

api.get('/audit', (_req, res) => res.json(state.audit));

api.post('/reset', (_req, res) => {
  resetState();
  res.json({ ok: true });
});
