// Front end for the prototype. All numbers come from the API; this file only renders, tracks enquiries and collects approvals.

const S = {
  step: 0, reached: 0, done: [false, false, false, false],
  cfg: null, alerts: [], suppliers: [], selected: {},
  lang: 'en', draft: { en: null, id: null }, sent: false, replies: null, rec: null,
  decision: null, overriding: false, note: '', audit: [], auditOpen: false,
  enquiry: null, busy: false, error: ''
};
const STEPS = [
  { t: 'Low-stock alert', s: 'Spot the gap early' },
  { t: 'Supplier emails', s: 'Draft, approve, send' },
  { t: 'Quote comparison', s: 'Quotes vs market price' },
  { t: 'Order suggestion', s: 'Explained, then approved' }
];
const CHIP = { critical: ['crit', 'Critical'], watch: ['warn', 'Watch'], overstock: ['', 'Overstock'], ok: ['ok', 'Healthy'] };
const TRACK = { awaiting: ['', 'Awaiting reply'], review: ['warn', 'Needs a check'], replied: ['ok', 'Replied'] };
const ENQ_STATUS = { awaiting: ['', 'Awaiting replies'], partial: ['warn', 'Partly replied'], needs_review: ['warn', 'Needs a check'], replied: ['ok', 'All replied'] };

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('en-US');
const sgn = (n) => (n > 0 ? '+' : '') + Number(n).toFixed(1) + '%';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const longDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortestDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const initials = (name) => String(name).replace(/^PT\s+/i, '').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

async function call(path, opts) {
  const res = await fetch('/api' + path, opts && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(opts) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
async function sync() {
  const [audit, enquiries] = await Promise.all([call('/audit'), call('/enquiries')]);
  S.audit = audit;
  S.enquiry = enquiries.enquiries[0] || null;
}

function stockChart(cover, orders) {
  const W = 640, H = 248, L = 54, R = 18, T = 16, B = 38, xmax = 30;
  const start = cover.onHand + cover.openPO, use = cover.dailyUse;
  const ev = (orders || []).slice().sort((a, b) => a.leadDays - b.leadDays);
  let peak = start, run = start, lastDay = 0;
  ev.forEach((o) => { run -= use * (o.leadDays - lastDay); run += o.qtyKg; peak = Math.max(peak, run); lastDay = o.leadDays; });
  const ymax = Math.ceil((Math.max(cover.reorderPointKg, peak) * 1.1) / 500) * 500;
  const X = (d) => L + (W - L - R) * d / xmax, Y = (v) => T + (H - T - B) * (1 - v / ymax);
  let pts, extra = '';
  if (!ev.length) {
    const so = start / use;
    pts = [[0, start], [Math.min(so, xmax), 0]];
    if (so < xmax * 0.75) {
      extra = `<rect x="${X(so).toFixed(1)}" y="${T}" width="${(X(xmax) - X(so)).toFixed(1)}" height="${H - T - B}" fill="var(--alert-soft)"/>` +
        `<circle cx="${X(so).toFixed(1)}" cy="${Y(0).toFixed(1)}" r="4" fill="var(--alert)"/>` +
        `<text x="${(X(so) + 8).toFixed(1)}" y="${T + 20}" font-size="12.5" font-weight="700" fill="var(--alert)">Out of stock from day ${Math.floor(so)}</text>`;
    }
    extra += `<line x1="${X(cover.leadDays).toFixed(1)}" x2="${X(cover.leadDays).toFixed(1)}" y1="${T}" y2="${H - B}" stroke="var(--ink2)" stroke-dasharray="3 3"/>` +
      `<text x="${Math.min(X(cover.leadDays) + 6, W - 190).toFixed(1)}" y="${Y(ymax * 0.74).toFixed(1)}" font-size="12" fill="var(--ink2)">Normal lead time: ${cover.leadDays} days</text>`;
  } else {
    pts = [[0, start]]; let cur = start, day = 0;
    ev.forEach((o) => {
      const dip = cur - use * (o.leadDays - day);
      pts.push([o.leadDays, dip]); cur = dip + o.qtyKg; pts.push([o.leadDays, cur]); day = o.leadDays;
      const label = `${o.supplierName.split(' ').slice(0, 2).join(' ')} · ${fmt(o.qtyKg)} kg`;
      extra += `<circle cx="${X(o.leadDays).toFixed(1)}" cy="${Y(cur).toFixed(1)}" r="4.5" fill="var(--ok)"/>` +
        `<text x="${X(o.leadDays) + 8 < W - 170 ? X(o.leadDays) + 8 : X(o.leadDays) - 8}" y="${Y(cur) - 10}" text-anchor="${X(o.leadDays) + 8 < W - 170 ? 'start' : 'end'}" font-size="12" font-weight="600" fill="var(--ok)">${esc(label)}</text>`;
    });
    pts.push([xmax, cur - use * (xmax - day)]);
  }
  const line = pts.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(Math.max(0, p[1])).toFixed(1)).join(' ');
  const area = `${line} L ${X(xmax).toFixed(1)} ${Y(0).toFixed(1)} L ${X(0).toFixed(1)} ${Y(0).toFixed(1)} Z`;
  let g = '';
  const step = ymax > 5000 ? 2000 : 1000;
  for (let v = 0; v <= ymax; v += step) {
    g += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--line)"/>` +
      `<text x="${L - 8}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="var(--ink2)">${fmt(v)}</text>`;
  }
  [0, 7, 14, 21, 28].forEach((v) => {
    g += `<text x="${X(v).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="12" fill="var(--ink2)">${v ? 'Day ' + v : 'Today'}</text>`;
  });
  const rp = `<line x1="${L}" x2="${W - R}" y1="${Y(cover.reorderPointKg).toFixed(1)}" y2="${Y(cover.reorderPointKg).toFixed(1)}" stroke="var(--accent)" stroke-dasharray="5 4"/>` +
    `<text x="${L + 6}" y="${(Y(cover.reorderPointKg) - 6).toFixed(1)}" text-anchor="start" font-size="12" fill="var(--accent)">Reorder point ${fmt(cover.reorderPointKg)} kg</text>`;
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Projected stock over 30 days${ev.length ? ' with the suggested orders' : ' without a new order'}">${g}${extra}${rp}<path d="${area}" fill="var(--primary-soft)" opacity=".6"/><path d="${line}" fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
}

function recipientChips(list) {
  return `<span class="eyebrow">To</span>${list.length
    ? list.map((s) => `<span class="pill">${esc(s.name)}</span>`).join('')
    : '<span class="note">No suppliers selected yet</span>'}`;
}

function enquiryBarHtml() {
  const e = S.enquiry;
  if (!e) return '';
  const [c, l] = ENQ_STATUS[e.status] || ['', e.status];
  const sups = e.suppliers.map((s) => {
    const label = TRACK[s.status] ? TRACK[s.status][1] : s.status;
    return `<span class="enq-sup ${s.status}" title="${esc(s.name)}: ${label}"><span class="dot-mini" aria-hidden="true"></span>${esc(s.name)}</span>`;
  }).join('');
  return `<section class="enqbar" aria-label="Enquiries sent">
    <div class="enqbar-top">
      <div class="enqbar-id"><span class="eyebrow">Enquiries sent</span><b>${esc(e.reference)}</b></div>
      <span class="enqbar-meta">${esc(e.material.name)} · ${fmt(e.qtyKg)} kg · ${e.answered}/${e.total} replied</span>
      <span class="chip ${c}">${l}</span>
    </div>
    <div class="enqbar-sups">${sups}</div>
  </section>`;
}

function trackerHtml() {
  const e = S.enquiry;
  if (!e) return '';
  const [c, l] = ENQ_STATUS[e.status] || ['', e.status];
  const sentAt = new Date(e.sentAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const rows = e.suppliers.map((s) => {
    const [sc, sl] = TRACK[s.status] || ['', s.status];
    const detail = s.status === 'awaiting'
      ? esc(s.meta)
      : `${esc(s.meta)} · ${esc(s.channel)}${s.landedPerKg ? ` · landed IDR ${fmt(s.landedPerKg)}/kg · ${s.leadDays} days` : ''}`;
    return `<li class="track ${s.status}">
      <span class="avatar" aria-hidden="true">${initials(s.name)}</span>
      <div class="track-main"><b>${esc(s.name)}</b><small>${detail}</small></div>
      <span class="chip ${sc}">${sl}</span>
    </li>`;
  }).join('');
  return `<section class="card tracker-card" aria-label="Enquiries sent details">
    <div class="card-head"><div><p class="eyebrow">Enquiries sent</p><h3>${esc(e.reference)} · ${esc(e.material.name)}</h3></div><span class="chip ${c}">${l}</span></div>
    <p class="note">Sent ${esc(sentAt)} to ${e.total} suppliers for ${fmt(e.qtyKg)} kg. Replies arrive by email, WhatsApp or phone and are logged against the supplier name.</p>
    <ul class="track-list">${rows}</ul>
  </section>`;
}

function nav() {
  $('steps').innerHTML = STEPS.map((s, i) =>
    `<li><button type="button" class="${S.done[i] ? 'done' : ''}" data-go="${i}" ${i > S.reached ? 'disabled' : ''} ${i === S.step ? 'aria-current="step"' : ''}>
      <span class="dot">${S.done[i] ? '&#10003;' : i + 1}</span>
      <span><b>${s.t}</b><small class="step-sub">${s.s}</small></span>
    </button></li>`).join('');
  const doneCount = S.done.filter(Boolean).length;
  $('progressBar').style.width = `${(doneCount / STEPS.length) * 100}%`;
  $('progressText').textContent = `${doneCount} of ${STEPS.length} steps done`;
  const list = $('steps');
  const active = list.querySelector('[aria-current="step"]');
  if (active && list.scrollWidth > list.clientWidth) {
    const a = active.getBoundingClientRect(), l = list.getBoundingClientRect();
    if (a.left < l.left) list.scrollLeft -= l.left - a.left + 8;
    else if (a.right > l.right) list.scrollLeft += a.right - l.right + 8;
  }
}

function auditHtml() {
  const rows = S.audit.map((e) => {
    const cls = e.actor === 'AI' ? 'ai' : e.actor === 'Buyer' ? 'ok' : 'sys';
    return `<li><time>${esc(e.time)}</time><span class="chip ${cls}">${esc(e.actor)}</span><span class="audit-text">${esc(e.text)}</span></li>`;
  }).join('');
  return `<details class="audit card" ${S.auditOpen ? 'open' : ''}><summary><span>Audit trail</span><span class="chip">${S.audit.length} events</span></summary>${rows ? `<ol>${rows}</ol>` : '<p class="note">Every alert, draft, approval and override is recorded here.</p>'}</details>`;
}

const pilot = () => S.alerts.find((a) => a.status === 'critical') || S.alerts[0];

function v0() {
  const p = pilot();
  const alertRows = S.alerts.map((a) => {
    const [c, l] = CHIP[a.status] || CHIP.ok;
    const coverPct = Math.min(100, (a.coverDays / 40) * 100);
    const leadPct = Math.min(100, (a.leadDays / 40) * 100);
    return `<li class="alertrow ${a.materialId === p.materialId ? 'sel' : ''}">
      <div class="alert-main">
        <div class="alert-name"><b>${esc(a.name)}</b>${a.materialId === p.materialId ? '<span class="pin">In focus</span>' : ''}</div>
        <small>${a.coverDays} days of cover · lead time ${a.leadDays} days</small>
      </div>
      <div class="coverbar" style="--cover:${coverPct}%;--lead:${leadPct}%" role="img" aria-label="${esc(a.name)}: ${a.coverDays} days of cover against a ${a.leadDays}-day lead time"><span></span></div>
      <span class="chip ${c}">${l}</span>
    </li>`;
  }).join('');
  return `<div class="page">
    <header class="page-head">
      <p class="eyebrow">Step 1 · Low-stock alert</p>
      <h2>${esc(p.name)} runs out before a normal order can arrive</h2>
      <p class="lede">Rules watch stock, daily use and supplier lead time for every dye and chemical at ${esc(S.cfg.plant)}, and surface the gap while there is still time to ask suppliers.</p>
    </header>
    <div class="metrics">
      <div class="metric bad"><span>Days of cover</span><b>${Math.floor(p.coverDays)} days</b><small>Lead time ${p.leadDays} days</small></div>
      <div class="metric"><span>On hand</span><b>${fmt(p.onHand)} kg</b><small>Open orders ${fmt(p.openPO)} kg</small></div>
      <div class="metric"><span>Daily use</span><b>${fmt(p.dailyUse)} kg</b><small>Production rate</small></div>
      <div class="metric"><span>Reorder point</span><b>${fmt(p.reorderPointKg)} kg</b><small>Lead time + ${p.bufferDays}-day buffer</small></div>
      <div class="metric bad"><span>Stock-out date</span><b>${shortestDate(p.stockoutDate)}</b><small>At current use</small></div>
    </div>
    <div class="grid2">
      <div class="stack">
        <section class="card">
          <div class="card-head"><h3>Dyes &amp; chemicals at ${esc(S.cfg.plant)}</h3><span class="note">As of ${longDate(S.cfg.asOf)}</span></div>
          <ul class="alert-list">${alertRows}</ul>
          <p class="note legend">Bar = days of cover (to 40 days). Mark = normal supplier lead time.</p>
        </section>
        <section class="card">
          <div class="card-head"><h3>Projected stock, next 30 days</h3><span class="chip crit">Stock-out day ${Math.floor(p.coverDays)}</span></div>
          <div class="chart-scroll">${stockChart(p, null)}</div>
          <p class="note chart-hint">Swipe the chart sideways to see all 30 days.</p>
        </section>
      </div>
      <div class="stack">
        <section class="card focus-card">
          <div class="card-head"><h3>${esc(p.name)}</h3><span class="chip crit">Critical</span></div>
          <div class="ai-say">
            <p class="eyebrow">AI explanation</p>
            <p>At ${p.dailyUse} kg a day, stock runs out on <b>${longDate(p.stockoutDate)}</b>. The usual supplier lead time is ${p.leadDays} days, so an order placed today would arrive about <b>${Math.round(p.lateByDays)} days late</b>.</p>
            <p>Suggested quote request: <b>${fmt(p.recommendedQtyKg)} kg</b>, about ${Math.round(p.recommendedQtyKg / p.dailyUse)} days of use.</p>
          </div>
          <details class="how"><summary>How this was worked out</summary><div>Cover = (on hand + open orders) ÷ daily use = ${fmt(p.onHand + p.openPO)} ÷ ${p.dailyUse} ≈ ${Math.floor(p.coverDays)} days. Reorder point = (${p.leadDays}-day lead time + ${p.bufferDays}-day buffer) × ${p.dailyUse} kg = ${fmt(p.reorderPointKg)} kg. Computed in server/services/stockCover.js.</div></details>
          <div class="actions">
            <button class="btn primary" data-act="start">Start quotation request <span class="arr" aria-hidden="true">→</span></button>
            <button class="btn subtle" data-act="notuseful">Mark alert as not useful</button>
          </div>
          ${S.note ? `<p class="note saved">${esc(S.note)}</p>` : ''}
        </section>
        ${trackerHtml()}
      </div>
    </div>
  </div>`;
}

function v1() {
  const selectedSuppliers = S.suppliers.filter((s) => S.selected[s.id]);
  const sup = S.suppliers.map((s) => `<label class="sup ${S.selected[s.id] ? 'on' : ''}">
    <input type="checkbox" data-sup="${s.id}" ${S.selected[s.id] ? 'checked' : ''} ${S.sent ? 'disabled' : ''}>
    <span class="avatar" aria-hidden="true">${initials(s.name)}</span>
    <span class="sup-main"><b>${esc(s.name)}</b><small>${esc(s.meta)}</small></span>
    <span class="sup-meta"><span class="chip ${s.onTimePct >= 93 ? 'ok' : 'warn'}">${s.onTimePct}% on time</span><small>Email</small></span>
  </label>`).join('');

  let replies = '';
  if (S.sent) {
    if (!S.replies) {
      replies = `<section class="card">
        <div class="card-head"><h3>Supplier replies</h3><span class="chip">Waiting</span></div>
        <p class="note">The request is with the selected suppliers. In this demo, replies arrive as soon as you open them.</p>
        <div class="actions"><button class="btn primary" data-act="replies">Show supplier replies</button></div>
      </section>`;
    } else {
      const flagged = S.replies.filter((q) => q.review);
      const rows = S.replies.map((q) => {
        const sure = q.confidence >= 1;
        return `<li class="reply ${q.review ? 'flagged' : ''}">
          <div class="reply-who"><span class="avatar" aria-hidden="true">${initials(q.supplierName)}</span><div><b>${esc(q.supplierName)}</b><small>${esc(q.supplierMeta || '')}</small></div></div>
          ${q.review
            ? `<div class="reply-flag"><span class="flag">Check: ${q.lowConfidenceField === 'validityDays' ? 'quote validity' : esc(q.lowConfidenceField || 'a field')}</span><button class="btn small" data-confirm="${q.id}">Confirm valid for ${q.validityDays} days</button></div>`
            : '<span class="chip ok reply-ready">Ready to compare</span>'}
          <div class="reply-meta">
            <span class="chip">${esc(q.channel)}</span>
            <span class="chip ${sure || !q.review ? 'ok' : 'warn'}">${sure ? 'Entered by buyer' : 'Read · ' + Math.round(q.confidence * 100) + '% sure'}</span>
          </div>
        </li>`;
      }).join('');
      replies = `<section class="card">
        <div class="card-head"><h3>Supplier replies</h3><span class="chip ${flagged.length ? 'warn' : 'ok'}">${flagged.length ? flagged.length + ' needs a check' : 'All ready'}</span></div>
        <ul class="replies">${rows}</ul>
        ${flagged.length
          ? '<p class="note legend">The AI was less sure about one field, so it asks the buyer to confirm before comparing.</p>'
          : '<div class="actions"><button class="btn primary" data-act="tocompare">Compare quotes <span class="arr" aria-hidden="true">→</span></button></div>'}
      </section>`;
    }
  }

  const sentNames = S.enquiry ? S.enquiry.suppliers.map((s) => s.name).join(', ') : selectedSuppliers.map((s) => s.name).join(', ');
  const count = selectedSuppliers.length;
  const draft = S.draft[S.lang];
  const body = draft?.body || 'Drafting…';
  return `<div class="page">
    <header class="page-head">
      <p class="eyebrow">Step 2 · Supplier emails</p>
      <h2>Draft the quotation request, then approve it</h2>
      <p class="lede">Choose who to ask, review the email in English or Bahasa Indonesia, and approve it. Suppliers are named on the enquiry so every reply and quote stays traceable.</p>
    </header>
    ${S.error ? `<div class="error-banner" role="alert">${esc(S.error)}</div>` : ''}
    <div class="grid2">
      <div class="stack">
        <section class="card">
          <div class="card-head"><h3>Suppliers for dyes &amp; chemicals</h3><span class="note" id="supCount">${count} of ${S.suppliers.length} selected</span></div>
          ${sup}
          <p class="note legend">Only invited suppliers receive the request and can send a quote.</p>
        </section>
        ${replies}
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <h3>Quotation request</h3>
            <div class="seg" role="group" aria-label="Language">
              <button type="button" data-lang="en" aria-pressed="${S.lang === 'en'}">English</button>
              <button type="button" data-lang="id" aria-pressed="${S.lang === 'id'}">Bahasa Indonesia</button>
            </div>
          </div>
          <p class="note">Reference ${esc(S.cfg.reference)} · ${S.cfg.llmEnabled ? 'Wording polished by an LLM, numbers unchanged' : 'Built-in template'}${draft ? ' (' + esc(draft.source) + ')' : ''}</p>
          <div class="recipients" id="recipientList">${recipientChips(selectedSuppliers)}</div>
          <textarea class="mail" id="mail" aria-label="Email draft" ${S.sent ? 'readonly' : ''}>${esc(body)}</textarea>
          ${S.sent
            ? `<div class="ok-banner">Approved by the buyer and sent to ${esc(sentNames)} (demo outbox, no real email).</div>`
            : `<div class="actions"><button class="btn primary" id="sendBtn" data-act="send" ${count === 0 ? 'disabled' : ''}>Approve and send to ${count} supplier${count === 1 ? '' : 's'}</button></div>
               <p class="note legend">Nothing is sent until you approve.</p>`}
        </section>
        ${trackerHtml()}
      </div>
    </div>
  </div>`;
}

function v2() {
  const m = S.cfg.market, p = pilot();
  const sorted = [...S.replies].sort((a, b) => a.landedPerKg - b.landedPerKg);
  const rankOf = (id) => sorted.findIndex((q) => q.id === id) + 1;
  const lowestId = sorted[0].id;
  const quoteText = (q) => `${q.currency} ${q.pricePerKg.toLocaleString('en-US')}/kg${q.freightPerKg ? ' + ' + q.freightPerKg.toLocaleString('en-US') + ' freight' : ''}`;

  const rows = S.replies.map((q) => {
    const late = q.leadDays > p.coverDays;
    const diffCls = q.vsMarketPct <= 0 ? 'good' : 'bad';
    return `<tr class="${q.id === lowestId ? 'lowest ' : ''}${late ? 'after-stockout' : ''}">
      <td><div class="sup-cell"><span class="rank">${rankOf(q.id)}</span><div><b>${esc(q.supplierName)}</b><small>${esc(q.supplierMeta || '')} · ${q.onTimePct}% on time</small></div></div></td>
      <td>${esc(quoteText(q))}</td>
      <td>${esc(q.incoterms)}</td>
      <td class="num ${late ? 'bad' : 'good'}">${q.leadDays} days${late ? '<small>after stock-out</small>' : ''}</td>
      <td>${esc(q.payment)}</td>
      <td class="num"><b>IDR ${fmt(q.landedPerKg)}</b></td>
      <td class="num ${diffCls}">${sgn(q.vsMarketPct)}</td>
      <td class="num">${sgn(q.vsLastPricePct)}</td>
      <td>${esc(q.channel)}</td>
    </tr>`;
  }).join('');

  const cards = S.replies.map((q) => {
    const late = q.leadDays > p.coverDays;
    const diffCls = q.vsMarketPct <= 0 ? 'good' : 'bad';
    return `<article class="qcard ${q.id === lowestId ? 'lowest' : ''} ${late ? 'after-stockout' : ''}">
      <div class="qcard-head">
        <div class="sup-cell"><span class="rank">${rankOf(q.id)}</span><div><b>${esc(q.supplierName)}</b><small>${esc(q.supplierMeta || '')} · ${q.onTimePct}% on time</small></div></div>
        <div class="qcard-price"><b>IDR ${fmt(q.landedPerKg)}</b><small>landed per kg</small></div>
      </div>
      <dl class="qcard-grid">
        <div><dt>Quote</dt><dd>${esc(quoteText(q))}</dd></div>
        <div><dt>Incoterms</dt><dd>${esc(q.incoterms)}</dd></div>
        <div><dt>Lead time</dt><dd class="${late ? 'bad' : 'good'}">${q.leadDays} days</dd></div>
        <div><dt>Payment</dt><dd>${esc(q.payment)}</dd></div>
        <div><dt>vs market</dt><dd class="${diffCls}">${sgn(q.vsMarketPct)}</dd></div>
        <div><dt>vs last paid</dt><dd>${sgn(q.vsLastPricePct)}</dd></div>
        <div><dt>Source</dt><dd>${esc(q.channel)}</dd></div>
      </dl>
      ${late ? `<p class="qcard-warn">Arrives ${Math.round(q.leadDays - p.coverDays)} days after stock runs out.</p>` : ''}
    </article>`;
  }).join('');

  const cheapest = sorted[0];
  const fast = S.replies.filter((q) => q.leadDays <= p.coverDays);
  const fastText = fast.map((q) => `<b>${esc(q.supplierName)}</b> (${q.leadDays} days)`).join(' and ');
  const cheapestNote = cheapest.leadDays > p.coverDays
    ? `but its ${cheapest.leadDays}-day lead time lands about ${Math.round(cheapest.leadDays - p.coverDays)} days after stock runs out`
    : `and its ${cheapest.leadDays}-day lead time still arrives before stock runs out`;

  const maxLanded = Math.max(...S.replies.map((q) => q.landedPerKg), m.pricePerKg);
  const bars = sorted.map((q) => {
    const below = q.landedPerKg <= m.pricePerKg;
    const late = q.leadDays > p.coverDays;
    return `<li class="bar-row">
      <div class="bar-top"><b>${esc(q.supplierName)}</b><span class="num">IDR ${fmt(q.landedPerKg)}</span></div>
      <div class="bar-track" aria-hidden="true"><span class="bar-fill ${below ? 'below' : 'above'}" style="width:${((q.landedPerKg / maxLanded) * 100).toFixed(1)}%"></span></div>
      <small class="bar-sub">${sgn(q.vsMarketPct)} vs market · ${q.leadDays} days lead time · ${late ? 'after stock-out' : 'before stock-out'}</small>
    </li>`;
  }).join('');

  return `<div class="page">
    <header class="page-head">
      <p class="eyebrow">Step 3 · Quote comparison</p>
      <h2>${S.replies.length} quotes from named suppliers, on one fair basis</h2>
      <p class="lede">Quotes from email, WhatsApp and phone are brought to the same basis: price per kilogram delivered to the plant, in rupiah, shown against the market reference.</p>
    </header>
    <div class="metrics">
      <div class="metric"><span>Market reference</span><b>IDR ${fmt(m.pricePerKg)}/kg</b><small>${esc(m.source)}</small></div>
      <div class="metric"><span>Last price paid</span><b>IDR ${fmt(m.lastPricePerKg)}/kg</b><small>Previous order</small></div>
      <div class="metric"><span>Exchange rate</span><b>${fmt(m.fxUsdIdr)}</b><small>IDR per USD</small></div>
      <div class="metric bad"><span>Stock-out in</span><b>${Math.floor(p.coverDays)} days</b><small>${shortestDate(p.stockoutDate)}</small></div>
    </div>
    <p class="note">${esc(m.source)}, dated ${longDate(m.date)}. The source and date are shown for every price.</p>
    <section class="card">
      <div class="card-head"><h3>Quote comparison</h3><span class="note">${sorted.length} suppliers · ranked by landed cost</span></div>
      <div class="table-wrap">
        <table class="quote-table">
          <caption class="sr-only">Supplier quotes compared on landed cost per kilogram</caption>
          <thead><tr><th>Supplier</th><th>Quote</th><th>Incoterms</th><th class="num">Lead</th><th>Payment</th><th class="num">Landed/kg</th><th class="num">vs mkt</th><th class="num">vs last</th><th>Source</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="quote-cards">${cards}</div>
    </section>
    <div class="grid2">
      <section class="card">
        <div class="card-head"><h3>What the numbers say</h3><span class="chip ai">AI summary</span></div>
        <div class="ai-say">
          <p><b>${esc(cheapest.supplierName)}</b> has the lowest landed cost (IDR ${fmt(cheapest.landedPerKg)}/kg, ${sgn(cheapest.vsMarketPct)} vs market), ${cheapestNote}.</p>
          <p><b>Only ${fastText || 'no supplier'}</b> can deliver before stock runs out on day ${Math.floor(p.coverDays)}.</p>
        </div>
        <details class="how"><summary>Show the landed cost calculation</summary><div>Imports: (price + freight) × exchange rate, plus an estimated duty and clearance uplift. Local quotes: price + freight. All arithmetic is in server/services/landedCost.js, not done by an AI.</div></details>
        <div class="actions"><button class="btn primary" data-act="torec">See the order suggestion <span class="arr" aria-hidden="true">→</span></button></div>
      </section>
      <section class="card">
        <div class="card-head"><h3>Landed cost per kg</h3><span class="note">Market ref IDR ${fmt(m.pricePerKg)}</span></div>
        <ul class="bars">${bars}</ul>
        <p class="bar-legend"><span><i style="background:var(--ok)"></i>At or below market</span><span><i style="background:var(--accent)"></i>Above market</span></p>
      </section>
    </div>
  </div>`;
}

function v3() {
  const r = S.rec, p = r.cover;
  if (!r.plan) {
    return `<div class="page"><header class="page-head"><p class="eyebrow">Step 4 · Order suggestion</p><h2>No safe suggestion found</h2><p class="lede">No supplier combination avoids a stock-out. Escalate to the buyer to decide.</p></header></div>`;
  }
  const orders = r.plan.orders;
  const pos = orders.map((o) => `<article class="po">
    <div class="po-head">
      <div><p class="eyebrow">${o.role === 'bridge' ? 'Bridge order' : 'Main order'}</p><h4>${esc(o.supplierName)}</h4></div>
      <span class="chip ${o.role === 'bridge' ? 'warn' : 'ok'}">Arrives day ${o.leadDays}</span>
    </div>
    <dl class="po-grid">
      <div><dt>Quantity</dt><dd>${fmt(o.qtyKg)} kg ${esc(p.name)}</dd></div>
      <div><dt>Landed price</dt><dd>IDR ${fmt(o.landedPerKg)}/kg</dd></div>
      <div><dt>Line total</dt><dd>IDR ${fmt(Math.round(o.lineTotalIdr))}</dd></div>
      <div><dt>Payment</dt><dd>${esc(o.payment)}</dd></div>
      <div><dt>Lead time</dt><dd>${o.leadDays} days</dd></div>
      <div><dt>Location</dt><dd>${esc(o.supplierMeta || '—')}</dd></div>
      <div class="wide"><dt>Why this supplier</dt><dd>${o.role === 'bridge' ? 'Covers the gap until the cheaper main order lands.' : 'Lower landed cost for the larger share of the quantity.'}</dd></div>
    </dl>
  </article>`).join('');

  const why = r.rejected.map((x) => {
    const q = S.replies.find((item) => item.id === x.id);
    return `<li class="no"><b>Not chosen: ${esc(q ? q.supplierName : x.id)}</b> — ${esc(x.reason)}.</li>`;
  }).join('');

  const orderNames = orders.map((o) => `${fmt(o.qtyKg)} kg from <b>${esc(o.supplierName)}</b>`).join(' and ');

  let decisionHtml;
  if (S.decision === 'approved') {
    const names = orders.map((o) => `${esc(o.supplierName)} (${fmt(o.qtyKg)} kg)`).join(' and ');
    decisionHtml = `<div class="ok-banner">Approved by the buyer. Draft purchase orders for ${names} are ready to be created in the current system.</div>
      <p class="note saved">In the first pilot the buyer creates the PO in the existing system. Automatic write-back comes later, after testing.</p>`;
  } else if (S.decision === 'override') {
    decisionHtml = `<div class="ok-banner">Override recorded. The reason is saved and used to improve future suggestions.</div>`;
  } else {
    decisionHtml = `<div class="actions">
        <button class="btn primary" data-act="approve">Approve suggestion</button>
        <button class="btn subtle" data-act="override">Choose a different option</button>
      </div>
      ${S.overriding ? `<div class="override-panel">
        <label for="why">Reason for choosing a different option</label>
        <select id="why">
          <option>Prefer a different supplier</option>
          <option>Quantity should change</option>
          <option>Need a written quote first</option>
          <option>Budget approval pending</option>
        </select>
        <div class="actions">
          <button class="btn primary small" data-act="saveoverride">Save reason</button>
          <button class="btn subtle small" data-act="canceloverride">Cancel</button>
        </div>
      </div>` : ''}`;
  }

  return `<div class="page">
    <header class="page-head">
      <p class="eyebrow">Step 4 · Order suggestion</p>
      <h2>Suggestion: ${r.plan.type === 'split' ? 'split the order across two suppliers' : 'order from one supplier'}</h2>
      <p class="lede">Chosen to avoid a stock-out first, then for the lowest landed cost: ${orderNames}.</p>
    </header>
    <div class="metrics">
      <div class="metric"><span>Total landed cost</span><b>IDR ${(r.totalIdr / 1e6).toFixed(1)} M</b><small>${fmt(r.totalQtyKg)} kg in total</small></div>
      <div class="metric"><span>Average per kg</span><b>IDR ${fmt(r.avgPerKg)}</b><small>${sgn(r.vsMarketPct)} vs market</small></div>
      <div class="metric"><span>vs last price paid</span><b>${sgn(r.vsLastPricePct)}</b><small>Last paid IDR ${fmt(S.cfg.market.lastPricePerKg)}/kg</small></div>
      <div class="metric good"><span>Lowest projected stock</span><b>${fmt(r.minStockKg)} kg</b><small>On day ${r.minStockDay}</small></div>
    </div>
    <div class="grid2">
      <div class="stack">
        <section class="card">
          <div class="card-head"><h3>Stock with the suggested orders</h3><span class="chip ok">No stock-out</span></div>
          <div class="chart-scroll">${stockChart(p, orders)}</div>
          <p class="note chart-hint">Swipe the chart sideways to see all 30 days.</p>
          <p class="note legend">Lowest point: about ${fmt(r.minStockKg)} kg on day ${r.minStockDay}. Without orders, stock runs out on day ${Math.floor(p.coverDays)} (${shortestDate(p.stockoutDate)}).</p>
        </section>
        <section class="card">
          <div class="card-head"><h3>Why this suggestion</h3><span class="chip ai">AI explanation</span></div>
          <ul class="reasons">
            <li><b>Avoids the stock-out.</b> ${orders.map((o) => `${fmt(o.qtyKg)} kg from <b>${esc(o.supplierName)}</b> in ${o.leadDays} days`).join('; ')}.</li>
            <li><b>Lowest landed cost that keeps stock safe.</b> Total IDR ${(r.totalIdr / 1e6).toFixed(1)} million for ${fmt(r.totalQtyKg)} kg: ${sgn(r.vsMarketPct)} vs market, ${sgn(r.vsLastPricePct)} vs last price paid.</li>
            ${why}
          </ul>
        </section>
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h3>Draft purchase orders</h3><span class="note">${orders.length} PO draft${orders.length === 1 ? '' : 's'}</span></div>
          ${pos}
          <div class="decision">${decisionHtml}</div>
        </section>
      </div>
    </div>
  </div>`;
}

function render() {
  nav();
  const view = [v0, v1, v2, v3][S.step]();
  $('view').innerHTML = `<div class="fade">${enquiryBarHtml()}${S.step !== 1 && S.error ? `<div class="error-banner" role="alert">${esc(S.error)}</div>` : ''}${view}${auditHtml()}</div>`;
  const ta = $('mail');
  if (ta && !S.sent) ta.addEventListener('input', () => { if (S.draft[S.lang]) S.draft[S.lang].body = ta.value; });
  const det = document.querySelector('.audit');
  if (det) det.addEventListener('toggle', () => { S.auditOpen = det.open; });
}

function updateSendUI() {
  const sel = S.suppliers.filter((s) => S.selected[s.id]);
  const n = sel.length;
  const rl = $('recipientList'); if (rl) rl.innerHTML = recipientChips(sel);
  const sc = $('supCount'); if (sc) sc.textContent = `${n} of ${S.suppliers.length} selected`;
  const sb = $('sendBtn'); if (sb) { sb.disabled = n === 0; sb.textContent = `Approve and send to ${n} supplier${n === 1 ? '' : 's'}`; }
}

async function loadDraft(lang) {
  if (S.draft[lang]) return;
  S.draft[lang] = await call('/rfq/draft', { lang });
}

async function go(i) {
  if (i === 1) {
    await loadDraft(S.lang);
    if (S.sent && S.enquiry && S.enquiry.status !== 'awaiting' && !S.replies) S.replies = await call('/quotes');
  }
  if (i === 3 && !S.rec) S.rec = await call('/recommendation');
  S.step = i;
  await sync();
  window.scrollTo({ top: 0 });
}

async function run(fn) {
  if (S.busy) return;
  S.busy = true; S.error = '';
  document.body.classList.add('busy');
  try { await fn(); }
  catch (err) { S.error = err.message || 'Something went wrong'; }
  finally { S.busy = false; document.body.classList.remove('busy'); }
  render();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go],[data-act],[data-lang],[data-confirm]');
  if (!b || S.busy) return;
  run(async () => {
    if (b.dataset.go !== undefined) { await go(+b.dataset.go); return; }
    if (b.dataset.lang) { S.lang = b.dataset.lang; await loadDraft(S.lang); return; }
    if (b.dataset.confirm) {
      await call(`/quotes/${encodeURIComponent(b.dataset.confirm)}/confirm`, {});
      S.replies = await call('/quotes');
      await sync();
      return;
    }
    const a = b.dataset.act;
    if (a === 'start') { S.done[0] = true; S.reached = Math.max(S.reached, 1); await go(1); return; }
    if (a === 'notuseful') {
      await call('/feedback', { useful: false });
      S.note = 'Feedback saved. In the pilot, this helps tune alert thresholds. You can still start the request.';
      await sync();
      return;
    }
    if (a === 'send') {
      const ids = Object.keys(S.selected).filter((k) => S.selected[k]);
      if (!S.draft[S.lang] || ids.length === 0) throw new Error('A draft and at least one supplier are required');
      await call('/rfq/send', { body: S.draft[S.lang].body, supplierIds: ids, lang: S.lang });
      S.sent = true; S.replies = null; S.note = '';
      await sync();
      return;
    }
    if (a === 'replies') { S.replies = await call('/quotes'); await sync(); return; }
    if (a === 'tocompare') { S.done[1] = true; S.reached = Math.max(S.reached, 2); await go(2); return; }
    if (a === 'torec') { S.rec = await call('/recommendation'); S.done[2] = true; S.reached = Math.max(S.reached, 3); await go(3); return; }
    if (a === 'approve') { await call('/decision', { action: 'approve' }); S.decision = 'approved'; S.done[3] = true; S.auditOpen = true; await sync(); return; }
    if (a === 'override') { S.overriding = true; return; }
    if (a === 'canceloverride') { S.overriding = false; return; }
    if (a === 'saveoverride') {
      const sel = $('why');
      if (!sel || !sel.value) throw new Error('Choose a reason first');
      await call('/decision', { action: 'override', reason: sel.value });
      S.decision = 'override'; S.overriding = false; S.done[3] = true; S.auditOpen = true;
      await sync();
      return;
    }
  });
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-sup]');
  if (!el) return;
  S.selected[el.dataset.sup] = el.checked;
  const label = el.closest('.sup');
  if (label) label.classList.toggle('on', el.checked);
  updateSendUI();
});

$('reset').addEventListener('click', async () => {
  try { await call('/reset', {}); location.reload(); }
  catch (err) { S.error = err.message; render(); }
});

(async function init() {
  try {
    [S.cfg, S.alerts, S.suppliers] = await Promise.all([call('/config'), call('/alerts'), call('/suppliers')]);
    S.suppliers.forEach((s) => { S.selected[s.id] = true; });
    $('plantLine').textContent = `${S.cfg.plant} · dyes & chemicals · as of ${shortestDate(S.cfg.asOf)}`;
    await sync();
    const e = S.enquiry;
    if (e) {
      S.sent = true; S.done[0] = true; S.reached = Math.max(S.reached, 1);
      S.lang = e.lang || 'en';
      S.selected = {};
      S.suppliers.forEach((s) => { S.selected[s.id] = e.suppliers.some((x) => x.id === s.id); });
      if (e.status !== 'awaiting') {
        S.replies = await call('/quotes');
        S.done[1] = true; S.reached = Math.max(S.reached, 2);
      }
      if (e.decision) {
        S.decision = e.decision; S.done[2] = true; S.done[3] = true;
        S.reached = Math.max(S.reached, 3);
      }
      await sync();
    }
    render();
  } catch (err) {
    $('view').innerHTML = `<div class="error-banner" role="alert">Could not load the demo: ${esc(err.message)}</div>`;
  }
})();
