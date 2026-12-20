// Front end for the prototype. All numbers come from the API; this file only renders and collects approvals.

const S = {
  step: 0, reached: 0, done: [false, false, false, false],
  cfg: null, alerts: [], suppliers: [], selected: {},
  lang: 'en', draft: { en: null, id: null }, sent: false, replies: null, rec: null,
  decision: null, overriding: false, note: '', audit: [], auditOpen: false, error: ''
};
const STEPS = [
  { t: 'Low-stock alert', s: 'Spot the gap early' },
  { t: 'Supplier emails', s: 'Draft, approve, send' },
  { t: 'Quote comparison', s: 'Quotes vs market price' },
  { t: 'Order suggestion', s: 'Explained, then approved' }
];
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('en-US');
const sgn = (n) => (n > 0 ? '+' : '') + Number(n).toFixed(1) + '%';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const longDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

async function call(path, opts) {
  const res = await fetch('/api' + path, opts && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(opts) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
async function refreshAudit() { S.audit = await call('/audit'); }

function stockChart(cover, orders) {
  const W = 640, H = 230, L = 52, R = 16, T = 14, B = 34, ymax = Math.ceil((cover.reorderPointKg * 1.12) / 500) * 500, xmax = 30;
  const X = (d) => L + (W - L - R) * d / xmax, Y = (v) => T + (H - T - B) * (1 - v / ymax);
  const start = cover.onHand + cover.openPO, use = cover.dailyUse;
  const ev = (orders || []).slice().sort((a, b) => a.leadDays - b.leadDays);
  let pts, extra = '';
  if (!ev.length) {
    pts = [[0, start], [start / use, 0]];
    const so = start / use;
    extra = `<rect x="${X(so)}" y="${T}" width="${X(xmax) - X(so)}" height="${H - T - B}" fill="var(--alert-soft)"/>` +
      `<text x="${X(21)}" y="${T + 38}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--alert)">Out of stock from day ${Math.floor(so)}</text>` +
      `<line x1="${X(cover.leadDays)}" x2="${X(cover.leadDays)}" y1="${T}" y2="${H - B}" stroke="var(--ink2)" stroke-dasharray="3 3"/>` +
      `<text x="${X(cover.leadDays) + 5}" y="${Y(ymax * 0.62)}" font-size="11" fill="var(--ink2)">Normal supplier lead time: ${cover.leadDays} days</text>`;
  } else {
    pts = [[0, start]]; let cur = start, day = 0;
    ev.forEach((o) => {
      const v = cur - use * (o.leadDays - day); pts.push([o.leadDays, v]); cur = v + o.qtyKg; pts.push([o.leadDays, cur]); day = o.leadDays;
      extra += `<circle cx="${X(o.leadDays)}" cy="${Y(cur)}" r="4" fill="var(--ok)"/><text x="${X(o.leadDays) + 6}" y="${Y(cur) - 8}" font-size="11" font-weight="600" fill="var(--ok)">${esc(o.supplierName.split(' ').slice(0, 2).join(' '))} ${fmt(o.qtyKg)} kg</text>`;
    });
    pts.push([xmax, cur - use * (xmax - day)]);
  }
  const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(Math.max(0, p[1])).toFixed(1)).join(' ');
  let g = '';
  for (let v = 0; v <= ymax; v += 1000) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--ink2)">${fmt(v)}</text>`;
  [0, 7, 14, 21, 28].forEach((v) => { g += `<text x="${X(v)}" y="${H - 12}" text-anchor="middle" font-size="11" fill="var(--ink2)">${v ? 'Day ' + v : 'Today'}</text>`; });
  const rp = `<line x1="${L}" x2="${W - R}" y1="${Y(cover.reorderPointKg)}" y2="${Y(cover.reorderPointKg)}" stroke="var(--warn)" stroke-dasharray="5 4"/><text x="${W - R}" y="${Y(cover.reorderPointKg) - 5}" text-anchor="end" font-size="11" fill="var(--warn)">Reorder point ${fmt(cover.reorderPointKg)} kg</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Projected stock over 30 days">${g}${extra}${rp}<path d="${d}" fill="none" stroke="var(--primary)" stroke-width="2.5"/></svg>`;
}

function nav() {
  $('steps').innerHTML = STEPS.map((s, i) =>
    `<li><button type="button" class="${S.done[i] ? 'done' : ''}" data-go="${i}" ${i > S.reached ? 'disabled' : ''} ${i === S.step ? 'aria-current="step"' : ''}><span class="dot">${S.done[i] ? '&#10003;' : i + 1}</span><span><b>${s.t}</b><small>${s.s}</small></span></button></li>`).join('');
}
function auditHtml() {
  const rows = S.audit.map((e) => `<li><time>${e.time}</time><span class="chip ${e.actor === 'AI' ? 'ai' : e.actor === 'Buyer' ? 'ok' : ''}">${e.actor}</span><span>${esc(e.text)}</span></li>`).join('');
  return `<details class="audit card" ${S.auditOpen ? 'open' : ''}><summary>Audit trail (${S.audit.length} events)</summary>${rows ? `<ol>${rows}</ol>` : '<p class="note">Every alert, draft, approval and override is recorded here.</p>'}</details>`;
}
const pilot = () => S.alerts.find((a) => a.status === 'critical') || S.alerts[0];
const chipFor = (s) => ({ critical: ['crit', 'Critical'], watch: ['warn', 'Watch'], overstock: ['', 'Overstock'], ok: ['ok', 'OK'] }[s]);

function v0() {
  const p = pilot();
  const rows = S.alerts.map((a) => { const [c, l] = chipFor(a.status); return `<div class="alertrow ${a.materialId === p.materialId ? 'sel' : ''}"><div><b>${esc(a.name)}</b><small>${a.coverDays} days of cover, lead time ${a.leadDays} days</small></div><span class="chip ${c}">${l}</span></div>`; }).join('');
  return `<h2>${esc(p.name)} will run out before a normal order could arrive</h2><p class="lede">Rules watch stock, daily use and supplier lead time for every pilot material, and warn the buyer early.</p>
  <div class="grid2"><div>
   <div class="card"><h3>Alerts for ${esc(S.cfg.plant)}, dyes and chemicals</h3>${rows}</div>
   <div class="card"><h3>Projected stock, next 30 days</h3>${stockChart(p, null)}</div></div>
  <div><div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(p.name)}</h3><span class="chip crit">Critical</span></div>
   <div class="metrics" style="margin-top:12px"><div class="metric"><span>On hand</span><b>${fmt(p.onHand)} kg</b></div><div class="metric"><span>Daily use</span><b>${p.dailyUse} kg</b></div><div class="metric bad"><span>Cover</span><b>${Math.floor(p.coverDays)} days</b></div><div class="metric"><span>Open orders</span><b>${p.openPO}</b></div></div>
   <div class="ai-say"><p><span class="chip ai">Explanation</span></p><p>At the current use of ${p.dailyUse} kg a day, this material runs out on ${longDate(p.stockoutDate)}. The usual supplier lead time is ${p.leadDays} days, so an order placed today would arrive about ${Math.round(p.lateByDays)} days late.</p><p>Suggested quote request: ${fmt(p.recommendedQtyKg)} kg, about ${Math.round(p.recommendedQtyKg / p.dailyUse)} days of use.</p></div>
   <details class="how"><summary>How this was worked out</summary><div>Cover = (on hand + open orders) ÷ daily use = ${fmt(p.onHand)} ÷ ${p.dailyUse} ≈ ${Math.floor(p.coverDays)} days. Reorder point = (${p.leadDays}-day lead time + ${p.bufferDays}-day buffer) × ${p.dailyUse} kg = ${fmt(p.reorderPointKg)} kg. Computed in server/services/stockCover.js.</div></details>
   <div class="row" style="margin-top:14px"><button class="btn primary" data-act="start">Start quotation request</button><button class="btn" data-act="notuseful">Mark alert as not useful</button></div>
   ${S.note ? `<p class="note" style="margin-top:10px">${S.note}</p>` : ''}</div></div></div>`;
}
function v1() {
  const sup = S.suppliers.map((s) => `<label class="sup"><input type="checkbox" data-sup="${s.id}" ${S.selected[s.id] ? 'checked' : ''} ${S.sent ? 'disabled' : ''}><span><b>${esc(s.name)}</b><small>${esc(s.meta)} · On-time ${s.onTimePct}%</small></span></label>`).join('');
  let replies = '';
  if (S.sent) {
    replies = '<div class="card"><h3>Replies</h3>';
    if (!S.replies) replies += '<p class="note">Request sent. Waiting for supplier replies.</p><button class="btn primary" data-act="replies">Show supplier replies</button>';
    else {
      replies += S.replies.map((q) => `<div class="reply"><b>${esc(q.supplierName)}</b><span>${esc(q.channel)}</span><span>${q.review ? `<span class="flag">Check: ${esc(q.lowConfidenceField === 'validityDays' ? 'quote validity' : q.lowConfidenceField || 'a field')} (${Math.round(q.confidence * 100)}% sure)</span>` : `<span class="chip ok">${q.confidence >= 1 ? 'Entered by buyer' : 'Read, ' + Math.round(q.confidence * 100) + '% sure'}</span>`}</span></div>`).join('');
      const flagged = S.replies.find((q) => q.review);
      replies += flagged ? `<p class="note" style="margin-top:10px">The AI was less sure about one field, so it asks the buyer to confirm.</p><button class="btn primary" data-confirm="${flagged.id}">Confirm: valid for ${flagged.validityDays} days</button>`
        : '<div class="ok-banner">All quotes are ready to compare.</div><button class="btn primary" data-act="tocompare">Compare quotes</button>';
    }
    replies += '</div>';
  }
  const body = S.draft[S.lang]?.body || 'Drafting…';
  return `<h2>Draft the quotation request, then approve it</h2><p class="lede">The email is drafted in English or Bahasa Indonesia. The buyer edits and approves before anything is sent.</p>
  <div class="grid2"><div><div class="card"><h3>Suppliers for dyes and chemicals</h3>${sup}<p class="note">Only invited suppliers receive the request.</p></div>${replies}</div>
  <div><div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Email draft</h3><div class="seg" role="group" aria-label="Language"><button type="button" data-lang="en" aria-pressed="${S.lang === 'en'}">English</button><button type="button" data-lang="id" aria-pressed="${S.lang === 'id'}">Bahasa Indonesia</button></div></div>
   <p class="note" style="margin:8px 0">Reference ${esc(S.cfg.reference)} · ${S.cfg.llmEnabled ? 'Wording polished by an LLM, numbers unchanged' : 'Built-in template'}${S.draft[S.lang] ? ' (' + S.draft[S.lang].source + ')' : ''}</p>
   <textarea class="mail" id="mail" aria-label="Email draft" ${S.sent ? 'readonly' : ''}>${esc(body)}</textarea>
   ${S.sent ? `<div class="ok-banner">Approved by the buyer and sent to ${Object.values(S.selected).filter(Boolean).length} suppliers (demo outbox, no real email).</div>`
     : '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="send">Approve and send to selected suppliers</button></div>'}
   ${S.error ? `<p class="bad">${esc(S.error)}</p>` : ''}</div></div></div>`;
}
function v2() {
  const m = S.cfg.market, p = pilot();
  const rows = S.replies.map((q) => { const late = q.leadDays > p.coverDays; const quote = `${q.currency} ${q.pricePerKg.toLocaleString('en-US')}/kg${q.freightPerKg ? ' + ' + q.freightPerKg.toLocaleString('en-US') + ' freight' : ''}`;
    return `<tr><td><b>${esc(q.supplierName)}</b></td><td>${esc(quote)}</td><td>${esc(q.incoterms)}</td><td class="num ${late ? 'bad' : 'good'}">${q.leadDays} days${late ? '<br><small>after stock-out</small>' : ''}</td><td>${esc(q.payment)}</td><td class="num"><b>IDR ${fmt(q.landedPerKg)}</b></td><td class="num">${sgn(q.vsMarketPct)}</td><td class="num">${sgn(q.vsLastPricePct)}</td><td>${esc(q.channel)}</td></tr>`; }).join('');
  const cheapest = [...S.replies].sort((a, b) => a.landedPerKg - b.landedPerKg)[0];
  const fast = S.replies.filter((q) => q.leadDays <= p.coverDays).map((q) => q.supplierName).join(' and ');
  return `<h2>Four quotes, one fair comparison</h2><p class="lede">Quotes from email, WhatsApp and phone are brought to the same basis: price per kilogram delivered to the plant, in rupiah.</p>
  <div class="metrics"><div class="metric"><span>Market reference</span><b>IDR ${fmt(m.pricePerKg)}/kg</b></div><div class="metric"><span>Last price paid</span><b>IDR ${fmt(m.lastPricePerKg)}/kg</b></div><div class="metric"><span>Exchange rate</span><b>${fmt(m.fxUsdIdr)} IDR/USD</b></div><div class="metric bad"><span>Stock-out in</span><b>${Math.floor(p.coverDays)} days</b></div></div>
  <p class="note" style="margin:-6px 0 14px">${esc(m.source)}, dated ${longDate(m.date)}. The source and date are shown for every price.</p>
  <div class="card scroll"><table><thead><tr><th>Supplier</th><th>Quote</th><th>Incoterms</th><th>Lead time</th><th>Payment</th><th>Landed cost per kg</th><th>vs market</th><th>vs last price</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table></div>
  <div class="ai-say"><p><span class="chip ai">Summary</span></p><p><b>${esc(cheapest.supplierName)} is cheapest</b> (${sgn(cheapest.vsMarketPct)} vs market), but its ${cheapest.leadDays}-day lead time means about ${Math.round(cheapest.leadDays - p.coverDays)} days without stock.</p><p><b>Only ${esc(fast)} can deliver before the stock runs out.</b></p></div>
  <details class="how"><summary>Show the landed cost calculation</summary><div>Imports: (price + freight) × exchange rate, plus an estimated duty and clearance uplift. Local quotes: price + freight. All arithmetic is in server/services/landedCost.js, not done by an AI.</div></details>
  <div class="row" style="margin-top:16px"><button class="btn primary" data-act="torec">See the order suggestion</button></div>`;
}
function v3() {
  const r = S.rec, p = r.cover;
  if (!r.plan) return '<h2>No safe suggestion found</h2><p class="lede">No supplier combination avoids a stock-out. Escalate to the buyer.</p>';
  const orders = r.plan.orders;
  const pos = orders.map((o, i) => `<div class="po"><b>PO draft ${i + 1} · ${esc(o.supplierName)}</b><br>${fmt(o.qtyKg)} kg ${esc(p.name)} · IDR ${fmt(o.landedPerKg)}/kg · delivery in ${o.leadDays} days · ${esc(o.payment)}</div>`).join('');
  const why = r.rejected.map((x) => `<li><b>Not chosen:</b> ${esc(S.replies.find((q) => q.id === x.id).supplierName)}. ${esc(x.reason)}.</li>`).join('');
  let decision;
  if (S.decision === 'approved') decision = '<div class="ok-banner">Approved by the buyer. Both drafts are ready to be created as purchase orders in the current system.</div><p class="note">In the first pilot the buyer creates the PO in the existing system. Automatic write-back comes later, after testing.</p>';
  else if (S.decision === 'override') decision = '<div class="ok-banner">Override recorded. The reason is saved and used to improve future suggestions.</div>';
  else decision = `<div class="row"><button class="btn primary" data-act="approve">Approve suggestion</button><button class="btn" data-act="override">Choose a different option</button></div>${S.overriding ? '<div class="row" style="margin-top:12px"><label for="why" class="note">Reason</label><select id="why"><option>Prefer a different supplier</option><option>Quantity should change</option><option>Need a written quote first</option><option>Budget approval pending</option></select><button class="btn" data-act="saveoverride">Save reason</button></div>' : ''}`;
  return `<h2>Suggestion: ${r.plan.type === 'split' ? 'split the order across two suppliers' : 'order from one supplier'}</h2><p class="lede">Chosen to avoid a stock-out first, then for the lowest landed cost.</p>
  <div class="grid2"><div><div class="card"><h3>Stock with the suggested orders</h3>${stockChart(p, orders)}<p class="note">Lowest point: about ${fmt(r.minStockKg)} kg on day ${r.minStockDay}. Without orders, stock runs out on day ${Math.floor(p.coverDays)}.</p></div>
   <div class="card"><h3>Why this suggestion</h3><ul class="reasons"><li><b>Avoids the stock-out.</b> ${orders.map((o) => `${fmt(o.qtyKg)} kg from ${esc(o.supplierName)} in ${o.leadDays} days`).join('; ')}.</li><li><b>Price.</b> Estimated landed cost IDR ${(r.totalIdr / 1e6).toFixed(1)} million for ${fmt(r.totalQtyKg)} kg: ${sgn(r.vsMarketPct)} vs market, ${sgn(r.vsLastPricePct)} vs last price paid.</li>${why}</ul></div></div>
  <div><div class="card"><h3>Draft purchase orders</h3>${pos}${decision}</div></div></div>`;
}
function render() {
  nav();
  const v = [v0, v1, v2, v3][S.step]();
  $('view').innerHTML = `<div class="fade">${v}${auditHtml()}</div>`;
  const ta = $('mail');
  if (ta && !S.sent) ta.addEventListener('input', () => { S.draft[S.lang].body = ta.value; });
  const det = document.querySelector('.audit');
  if (det) det.addEventListener('toggle', () => { S.auditOpen = det.open; });
}
async function loadDraft(lang) {
  if (S.draft[lang]) return;
  S.draft[lang] = await call('/rfq/draft', { lang });
}
async function go(i) {
  S.step = i;
  if (i === 1) { render(); await loadDraft(S.lang); }
  await refreshAudit(); render(); window.scrollTo({ top: 0 });
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-go],[data-act],[data-lang],[data-confirm]');
  if (!b) return;
  try {
    S.error = '';
    if (b.dataset.go !== undefined) return go(+b.dataset.go);
    if (b.dataset.lang) { S.lang = b.dataset.lang; await loadDraft(S.lang); await refreshAudit(); return render(); }
    if (b.dataset.confirm) { await call(`/quotes/${b.dataset.confirm}/confirm`, {}); S.replies = await call('/quotes'); await refreshAudit(); return render(); }
    const a = b.dataset.act;
    if (a === 'start') { S.done[0] = true; S.reached = Math.max(S.reached, 1); return go(1); }
    if (a === 'notuseful') { await call('/feedback', { useful: false }); S.note = 'Feedback saved. In the pilot, this helps tune alert thresholds. You can still start the request.'; await refreshAudit(); return render(); }
    if (a === 'send') {
      const ids = Object.keys(S.selected).filter((k) => S.selected[k]);
      await call('/rfq/send', { body: S.draft[S.lang].body, supplierIds: ids });
      S.sent = true; await refreshAudit(); return render();
    }
    if (a === 'replies') { S.replies = await call('/quotes'); await refreshAudit(); return render(); }
    if (a === 'tocompare') { S.done[1] = true; S.reached = Math.max(S.reached, 2); return go(2); }
    if (a === 'torec') { S.rec = await call('/recommendation'); S.done[2] = true; S.reached = Math.max(S.reached, 3); return go(3); }
    if (a === 'approve') { await call('/decision', { action: 'approve' }); S.decision = 'approved'; S.done[3] = true; S.auditOpen = true; await refreshAudit(); return render(); }
    if (a === 'override') { S.overriding = true; return render(); }
    if (a === 'saveoverride') { await call('/decision', { action: 'override', reason: $('why').value }); S.decision = 'override'; S.done[3] = true; S.auditOpen = true; await refreshAudit(); return render(); }
  } catch (err) { S.error = err.message; render(); }
});
document.addEventListener('change', (e) => { const id = e.target.getAttribute('data-sup'); if (id) S.selected[id] = e.target.checked; });
$('reset').addEventListener('click', async () => { await call('/reset', {}); location.reload(); });

(async function init() {
  [S.cfg, S.alerts, S.suppliers] = await Promise.all([call('/config'), call('/alerts'), call('/suppliers')]);
  S.suppliers.forEach((s) => { S.selected[s.id] = true; });
  await refreshAudit(); render();
})();
