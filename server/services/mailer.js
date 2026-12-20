// Mail adapter. The prototype never sends real email: messages go to an in-memory outbox.
// Replace sendMail with a Microsoft Graph or Gmail API call for the real pilot.

const outbox = [];

export async function sendMail({ to, subject, body }) {
  outbox.push({ to, subject, body, at: new Date().toISOString() });
  return { ok: true, queued: outbox.length };
}

export function getOutbox() {
  return outbox;
}

export function clearOutbox() {
  outbox.length = 0;
}
