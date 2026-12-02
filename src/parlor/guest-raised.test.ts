// A guest the host raises to member writes at the next open: the read key a guest was given is never
// kept as the world's key, so each open asks again which key the seat may hold. Played on the SDK's own
// request path: the mint keel would see, and the key the room's /me/ goes out on.
import { beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';

const OLD_GUEST = 'ow_r_' + 'o'.repeat(40);
const MINTED_WRITE = 'ow_w_' + 'n'.repeat(40);
const MINTED_READ = 'ow_r_' + 'n'.repeat(40);
const store = vi.hoisted(() => {
  const m = new Map<string, string>();
  m.set('parlor.session.v1', JSON.stringify({
    token: 'ow_a_' + 'm'.repeat(40), login: 'ada', pin: '1234',
    // A build before this one kept a guest's read key here.
    keys: { raised: 'ow_r_' + 'o'.repeat(40), still: 'ow_r_' + 'o'.repeat(40) },
  }));
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
  };
  return m;
});

import { session, pinWasRefused } from './session';
import { problemLine } from './room';
import { fileProblem } from './files';
import { parseErrorEnvelope, type OwAccountWorld } from '@onlyworlds/sdk';

let mints: string[];
let sent: Array<{ key: string | null; pin: string | null }>;
beforeEach(() => {
  mints = [];
  sent = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const h = new Headers(init?.headers);
    if (/\/account\/worlds\/[^/]+\/keys/.test(url) && init?.method === 'POST') {
      const scope = JSON.parse(String(init.body)).scope as string;
      mints.push(scope);
      const key = scope === 'write' ? MINTED_WRITE : MINTED_READ;
      return new Response(JSON.stringify({ id: 'k1', key, scope }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    sent.push({ key: h.get('API-Key'), pin: h.get('API-Pin') });
    return new Response(JSON.stringify({ world: { id: 'w' }, member: null }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
});

const world = (id: string, role: 'guest' | 'contributor') => ({ id, role: 'collaborator', member_role: role }) as unknown as OwAccountWorld;
const kept = () => JSON.parse(store.get('parlor.session.v1') ?? 'null') as { keys: Record<string, string>; readKeys?: Record<string, string> };

describe('a guest raised to member', () => {
  it('opens on a write key, with the PIN, after it held a read key', async () => {
    await (await session.worldClient(world('raised', 'contributor'))).me();
    expect(mints).toEqual(['write']);
    expect(sent).toEqual([{ key: MINTED_WRITE, pin: '1234' }]);
    expect(kept().keys.raised).toBe(MINTED_WRITE);
    // The read key stays listed: every key this browser minted can still be found and revoked.
    expect(kept().readKeys?.raised).toBe(OLD_GUEST);
    expect(session.readOnlyBecause('raised')).toBeNull();
  });
  it('a guest still a guest keeps its read key and mints nothing, open after open', async () => {
    await (await session.worldClient(world('still', 'guest'))).me();
    const after1 = store.get('parlor.session.v1');
    // Another tab writes meanwhile; this tab's second open changes nothing, so it writes nothing over it.
    const other = JSON.parse(after1!);
    other.keys.elsewhere = 'ow_w_' + 'e'.repeat(40);
    store.set('parlor.session.v1', JSON.stringify(other));
    await (await session.worldClient(world('still', 'guest'))).me();
    expect(kept().keys.elsewhere).toBe('ow_w_' + 'e'.repeat(40));
    expect(session.readOnlyBecause('still')).toBe('reopen');
    expect(mints).toEqual([]);
    expect(sent).toEqual([{ key: OLD_GUEST, pin: null }, { key: OLD_GUEST, pin: null }]);
    expect(kept().keys.still).toBeUndefined();
    expect(kept().readKeys?.still).toBe(OLD_GUEST);
  });
  it('a new guest is given a read key, kept apart from the world keys', async () => {
    await (await session.worldClient(world('fresh', 'guest'))).me();
    expect(mints).toEqual(['read']);
    expect(kept().keys.fresh).toBeUndefined();
    expect(kept().readKeys?.fresh).toBe(MINTED_READ);
  });
});

describe("a 401's sentence", () => {
  const e401 = parseErrorEnvelope(401, { error: { type: 'authentication_error', code: 'invalid_credentials', message: 'raw keel text' } });
  it('a read never blames the PIN', () => {
    expect(problemLine(e401, 'reading your worlds', 'read')).toBe("OnlyWorlds did not accept this browser's sign-in while reading your worlds. Open the room again from Your worlds, or sign out and in.");
  });
  const pin401 = parseErrorEnvelope(401, { error: { type: 'authentication_error', code: 'invalid_credentials', param: 'API-Pin', message: 'raw keel text' } });
  it('a write that keel refused for its PIN says the PIN did not match when one is kept, and that none is kept otherwise', () => {
    session.setPin('4826');
    expect(problemLine(pin401, 'sending your line')).toBe('Your PIN did not match while sending your line. Check your PIN on Your worlds.');
    expect(fileProblem(pin401, 'a.png').line).toBe('a.png was not added: your PIN did not match. Check your PIN on Your worlds.');
    session.setPin('');
    expect(problemLine(pin401, 'sending your line')).toMatch(/^Writing needs your account PIN, and this browser keeps none yet/);
    expect(fileProblem(pin401, 'a.png').line).toMatch(/writing needs your account PIN/);
  });
  it('a write refused for its key never blames the PIN, kept or not', () => {
    for (const pin of ['4826', '']) {
      session.setPin(pin);
      expect(problemLine(e401, 'sending your line')).toMatch(/^OnlyWorlds did not accept this browser's sign-in while sending your line/);
      expect(fileProblem(e401, 'a.png').line).toMatch(/did not accept this browser's sign-in/);
    }
  });
});

describe('the PIN asked of keel', () => {
  const whoami = (pinOk: string | null, keyOk = true) => {
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      sent.push({ key: h.get('API-Key'), pin: h.get('API-Pin') });
      const pin = h.get('API-Pin');
      if (!keyOk) return new Response(JSON.stringify({ error: { code: 'key_revoked', message: 'x' } }), { status: 401, headers: { 'Content-Type': 'application/json' } });
      if (pin !== null && pin !== pinOk) return new Response(JSON.stringify({ error: { code: 'invalid_credentials', message: 'x', param: 'API-Pin' } }), { status: 401, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify({ world: { id: 'w' }, member: null }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
  };
  it('a PIN keel refuses is not kept; one it takes is', async () => {
    whoami('4826');
    expect(await session.pinMatches('raised', '1111')).toBe(false);
    expect(await session.pinMatches('raised', '4826')).toBe(true);
    expect(sent.map(s => s.pin)).toEqual(['1111', '4826']);
  });
  it("a 401 at open is the PIN's only when keel names it: the key is kept then, forgotten otherwise", () => {
    const pinRefusal = parseErrorEnvelope(401, { error: { type: 'authentication_error', code: 'invalid_credentials', message: 'Incorrect PIN', param: 'API-Pin' } });
    const deadKey = parseErrorEnvelope(401, { error: { type: 'authentication_error', code: 'invalid_credentials', message: 'x' } });
    const revoked = parseErrorEnvelope(401, { error: { type: 'authentication_error', code: 'key_revoked', message: 'x' } });
    expect(pinWasRefused(pinRefusal)).toBe(true);
    expect(pinWasRefused(deadKey)).toBe(false);
    expect(pinWasRefused(revoked)).toBe(false);
  });
  it('at the PIN box, a key keel refuses (the same code, no param) is not called a wrong PIN', async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: { code: 'invalid_credentials', message: 'x' } }), { status: 401, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
    await expect(session.pinMatches('raised', '4826')).rejects.toMatchObject({ status: 401, param: null });
  });
});

describe('a key that stopped working', () => {
  it('is forgotten alone: the read key kept beside the write key stays listed', () => {
    session.forgetKey('raised');
    expect(kept().keys.raised).toBeUndefined();
    expect(kept().readKeys?.raised).toBe(OLD_GUEST);
  });
});
