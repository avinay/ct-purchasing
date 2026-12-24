// In-memory demo state. Replace with a database for the real pilot.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
export const sample = JSON.parse(readFileSync(path.join(dir, 'data', 'sample.json'), 'utf8'));

export const state = {
  audit: [],
  rfq: null,
  confirmed: new Set(),
  decision: null,
  recLogged: false
};

export function resetState() {
  state.audit = [];
  state.rfq = null;
  state.confirmed = new Set();
  state.decision = null;
  state.recLogged = false;
}

export function log(actor, text) {
  const minutes = 9 * 60 + 12 + state.audit.length * 2;
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  const entry = { time: `${hh}:${mm}`, actor, text };
  state.audit.push(entry);
  return entry;
}
