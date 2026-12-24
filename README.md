# Purchasing AI prototype

A clickable prototype of four P0 purchasing capabilities for a carpet manufacturer, using sample data for dyes and chemicals:

1. AI reminders for low inventory
2. AI emails for quotations to suppliers
3. AI comparison of supplier quotes with the market price
4. AI final suggestion to place the order

Principle: **AI proposes, the buyer approves.** Nothing is sent or ordered without a click, and every action is written to an audit trail.

All names, prices and rates are invented. No real email is sent: messages go to an in-memory outbox.

## Run it on localhost

Requires Node.js 18 or newer.

```bash
npm install
npm start
# open http://localhost:3000
```

Other commands:

```bash
npm run dev     # restart the server on file changes
npm test        # unit tests for the business logic
PORT=4000 npm start   # use another port
```

## Demo script (about 5 minutes)

1. **Low-stock alert:** Reactive Dye Red has 13 days of cover against an 18-day lead time. Click *Start quotation request*.
2. **Supplier emails:** switch English and Bahasa Indonesia, edit the draft, click *Approve and send*, then *Show supplier replies*. Confirm the one flagged field.
3. **Quote comparison:** four quotes (email, WhatsApp, phone) on one landed-cost basis against the market reference.
4. **Order suggestion:** a split order that avoids the stock-out. Approve, or override with a reason. Open the audit trail.

*Restart the demo* in the left bar resets the server state.

## How it is built

```
server/
  index.js                  Express app, static files, optional .env loading
  routes/api.js             REST API for the four steps
  state.js                  In-memory demo state and audit log
  data/sample.json          Sample materials, suppliers, quotes, market reference
  services/
    stockCover.js           Cover days, reorder point, stock-out date, status
    landedCost.js           Currency, freight and import uplift to IDR per kg
    quoteValidation.js      Guardrails and low-confidence review rule
    recommendation.js       Stock-out-safe, then lowest-cost order plan
    rfqDraft.js             RFQ templates (EN and ID), optional LLM polish
    mailer.js               Mail adapter (demo outbox)
public/                     Front end (plain HTML, CSS and JavaScript)
tests/logic.test.js         Unit tests for the rules above
```

Code does the numbers (stock cover, landed cost, scoring). Language is the only part an AI model touches: the email wording, and in a real build the reading of supplier quotes. This matches the architecture in the technical design document.

### API

| Method and path | Purpose |
| --- | --- |
| `GET /api/config` | Plant, market reference, RFQ reference |
| `GET /api/alerts` | Stock cover and status per material |
| `GET /api/suppliers` | Suppliers for the material group |
| `POST /api/rfq/draft` | Draft the RFQ email (`{ "lang": "en" or "id" }`) |
| `POST /api/rfq/send` | Approve and send (`{ "body", "supplierIds", "lang" }`) |
| `GET /api/enquiries` | Enquiries sent: reference, sent time, suppliers and reply status |
| `GET /api/quotes` | Quotes with landed cost and review flags |
| `POST /api/quotes/:id/confirm` | Buyer confirms a flagged field |
| `GET /api/recommendation` | Order suggestion and projected minimum stock |
| `POST /api/decision` | `{ "action": "approve" }` or `{ "action": "override", "reason" }` |
| `GET /api/audit` | Audit trail |
| `POST /api/reset` | Reset demo state |

## Optional: LLM-polished emails

Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. The model may only polish wording. The polished text is rejected, and the template used instead, if it loses the RFQ reference or the quantity. Without a key, the built-in templates are used. Never commit `.env`.

## From prototype to pilot

| Prototype | Real pilot |
| --- | --- |
| `data/sample.json` | Read-only extracts or views from the ERP |
| `mailer.js` outbox | Shared purchasing mailbox through the mail provider's API |
| `rawReplies` in sample data | AI extraction of emailed quotes and attachments, with the same validation and review rules |
| Fixed market reference | Agreed, dated price sources maintained by Procurement |
| In-memory state | Database, single sign-on, roles and a durable audit log |
| Manual PO creation | Controlled PO write-back after testing |

## Push to Git

```bash
git remote add origin <your-repository-url>
git branch -M main
git push -u origin main
```
