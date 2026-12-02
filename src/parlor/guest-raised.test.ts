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

import { session } from './session';
import type { OwAccountWorld } from '@onlyworlds/sdk';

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
    expect(kept().readKeys?.raised).toBeUndefined();
  });
  it('a guest still a guest keeps its read key and mints nothing, open after open', async () => {
    await (await session.worldClient(world('still', 'guest'))).me();
    await (await session.worldClient(world('still', 'guest'))).me();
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
