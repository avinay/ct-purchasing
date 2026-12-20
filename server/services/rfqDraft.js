// RFQ drafting. Templates are the default; an LLM may polish wording if a key is set.
// Safety: commercial fields come from structured data, and the polished text is
// rejected unless it still contains the reference and quantity unchanged.

const fmtEn = (n) => n.toLocaleString('en-US');
const fmtId = (n) => n.toLocaleString('de-DE');

export function templateDraft({ lang, reference, material, qtyKg, deadline }) {
  const drums = Math.round(qtyKg / 25);
  if (lang === 'id') {
    return `Perihal: Permintaan penawaran ${reference}: ${material.name}, ${fmtId(qtyKg)} kg

Yth. Tim [Nama pemasok],

Mohon kirimkan penawaran terbaik Anda untuk barang berikut.

Material: ${material.name}, ${material.pack.replace('drums', 'drum')}
Jumlah: ${fmtId(qtyKg)} kg (${drums} drum)
Pengiriman: Gudang Pabrik A. Pengiriman dalam 14 hari lebih diutamakan, dan pengiriman parsial pertama dapat diterima.

Mohon cantumkan: harga satuan dan mata uang, Incoterms, waktu pengiriman, syarat pembayaran, dan masa berlaku penawaran.

Mohon balas paling lambat ${deadline.id}, dengan menyebut referensi ${reference}.

Hormat kami,
Tim Pembelian`;
  }
  return `Subject: Request for quotation ${reference}: ${material.name}, ${fmtEn(qtyKg)} kg

Dear [Supplier name] team,

Please send us your best quotation for the item below.

Material: ${material.name}, ${material.pack}
Quantity: ${fmtEn(qtyKg)} kg (${drums} drums)
Delivery: Plant A stores. Delivery within 14 days is preferred, and a first partial delivery is welcome.

Please include: unit price and currency, Incoterms, lead time, payment terms and how long the quote is valid.

Please reply by ${deadline.en}, quoting reference ${reference}.

Best regards,
Purchasing Team`;
}

export async function draftRfq(input, env = process.env) {
  const base = templateDraft(input);
  if (!env.ANTHROPIC_API_KEY) return { body: base, source: 'template' };
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
        max_tokens: 800,
        system:
          'You polish purchasing emails. Keep every number, reference, date and line item exactly as given. Do not add prices or promises. Return only the email text.',
        messages: [{ role: 'user', content: base }]
      })
    });
    if (!res.ok) throw new Error(`LLM call failed: ${res.status}`);
    const data = await res.json();
    const text = data.content?.find((c) => c.type === 'text')?.text?.trim();
    const qtyOk = text && text.includes(input.reference) && (text.includes(fmtEn(input.qtyKg)) || text.includes(fmtId(input.qtyKg)));
    if (!qtyOk) throw new Error('Polished text lost required fields');
    return { body: text, source: 'llm' };
  } catch (err) {
    console.warn('[rfqDraft] falling back to template:', err.message);
    return { body: base, source: 'template' };
  }
}
