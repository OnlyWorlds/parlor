// The test accounts, from the environment: CREW_WALK_<X>_LOGIN (the account's name),
// CREW_WALK_<X>_PASSWORD and CREW_WALK_<X>_PIN (absent for an account without one), X the account's
// letter in upper case, set from outside this repository, read for a walk and never printed.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

export function account(label) {
  const m = /^crew-walk-([a-d])$/.exec(label);
  if (!m) throw new Error(`no test account ${label}`);
  const X = m[1].toUpperCase();
  const env = (k) => process.env[`CREW_WALK_${X}_${k}`] ?? '';
  for (const k of ['LOGIN', 'PASSWORD']) {
    if (!env(k)) {
      console.error(`set CREW_WALK_${X}_${k}: the team's walk-accounts runner sets it, from outside the repository`);
      process.exit(2);
    }
  }
  const pin = env('PIN');
  return { label, login: env('LOGIN'), password: env('PASSWORD'), pin: /^\d+$/.test(pin) ? pin : '' };
}

/** The sign-in keel takes: a login holding an @ as the email, any other (the account's name) as the username. */
export function credentials(a) {
  return { ...(a.login.includes('@') ? { email: a.login } : { username: a.login }), password: a.password };
}

/** The walk's own state: tokens and ids it minted, so teardown revokes only those. */
export const STATE = process.env.WALK_STATE;
export function readState() {
  if (!STATE) throw new Error('set WALK_STATE to a file outside the repo');
  return existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { tokens: {}, minted: [] };
}
export function writeState(s) {
  writeFileSync(STATE, JSON.stringify(s, null, 2));
}

export const API = 'https://www.onlyworlds.com/api/v2';

export async function accountCall(token, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw Object.assign(new Error(`${method} ${path} ${res.status} ${json?.error?.code ?? ''}`), { status: res.status, body: json });
  return json;
}
