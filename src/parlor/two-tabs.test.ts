// Two tabs of one account share one stored record. Each tab read it once, at its own load, so every
// change after a sign-in is made to the record as it is now: a tab never writes its old copy whole,
// which dropped the other tab's keys (minted, never revoked, never found again) and put back the ones
// it had taken out. Each tab is its own module instance on one store.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwAccountWorld } from '@onlyworlds/sdk';

const STORE = 'parlor.session.v1';
const TOKEN = 'ow_a_' + 'm'.repeat(40);
const store = vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
  };
  return m;
});

type Session = (typeof import('./session'))['session'];
/** A tab: a fresh module, so a Session that read the store at its own load. */
async function tab(): Promise<Session> {
  vi.resetModules();
  return (await import('./session')).session;
}

const write = (n: string) => 'ow_w_' + n.repeat(40);
const read = (n: string) => 'ow_r_' + n.repeat(40);
let minted: string[];
let revoked: string[];
let next: string[];
beforeEach(() => {
  store.clear();
  store.set(STORE, JSON.stringify({ token: TOKEN, login: 'ada', accountId: 'acc-1', pin: '1234', keys: {} }));
  minted = [];
  revoked = [];
  next = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (/\/account\/worlds\/[^/]+\/keys\/[^/]+$/.test(url) && init?.method === 'DELETE') {
      revoked.push(url.split('/').pop()!);
      return new Response(null, { status: 204 });
    }
    if (/\/account\/worlds\/[^/]+\/keys/.test(url) && init?.method === 'POST') {
      const key = next.shift()!;
      minted.push(key);
      return json({ id: 'id-' + key.slice(-4), key, scope: key.startsWith('ow_w_') ? 'WRITE' : 'READ' }, 201);
    }
    return json({});
  }) as typeof fetch;
});

const world = (id: string) => ({ id, role: 'collaborator', member_role: 'contributor' }) as unknown as OwAccountWorld;
const kept = () => JSON.parse(store.get(STORE) ?? 'null') as { pin?: string; keys: Record<string, string>; readKeys?: Record<string, string> };
const keyOf = async (s: Session, id: string) => {
  let sent: string | null = null;
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!/\/account\//.test(String(input))) sent = new Headers(init?.headers).get('API-Key');
    return before(input, init);
  }) as typeof fetch;
  await (await s.worldClient(world(id))).me().catch(() => null);
  globalThis.fetch = before;
  return sent;
};

describe('two tabs of one account', () => {
  it('a key one tab mints survives the other tab setting the PIN, minting, and forgetting a key', async () => {
    const a = await tab();
    const b = await tab();
    next = [write('a')];
    await a.worldClient(world('w1'));
    expect(kept().keys.w1).toBe(write('a'));

    // b read the store before a's key was kept: none of its saves may drop it.
    b.setPin('9876');
    expect(kept().keys.w1).toBe(write('a'));
    expect(kept().pin).toBe('9876');

    next = [write('b')];
    await b.worldClient(world('w2'));
    expect(kept().keys).toEqual({ w1: write('a'), w2: write('b') });

    b.forgetKey('w2');
    expect(kept().keys).toEqual({ w1: write('a') });
  });

  it('a tab opening a world another tab has a key for uses that key and mints none', async () => {
    const a = await tab();
    const b = await tab();
    next = [write('a')];
    await a.worldClient(world('w1'));
    expect(await keyOf(b, 'w1')).toBe(write('a'));
    expect(minted).toEqual([write('a')]);
  });

  it('two tabs minting for one world at once keep one key and take the other back', async () => {
    const a = await tab();
    const b = await tab();
    next = [write('a'), write('b')];
    // Both read the store before either mint is kept.
    const [ca, cb] = await Promise.all([a.worldClient(world('w1')), b.worldClient(world('w1'))]);
    expect(minted).toEqual([write('a'), write('b')]);
    expect(kept().keys.w1).toBe(write('a'));
    await vi.waitFor(() => expect(revoked).toEqual(['id-' + write('b').slice(-4)]));
    expect(ca && cb).toBeTruthy();
    expect(await keyOf(b, 'w1')).toBe(write('a'));
  });

  it('a key one tab forgot is never put back by the other', async () => {
    const a = await tab();
    next = [write('a')];
    await a.worldClient(world('w1'));
    const b = await tab();
    await keyOf(b, 'w1');
    a.forgetKey('w1');
    expect(kept().keys.w1).toBeUndefined();
    b.setPin('5555');
    expect(kept().keys.w1).toBeUndefined();
  });

  it('forgetting a key leaves the one another tab kept since', async () => {
    const a = await tab();
    next = [write('a')];
    await a.worldClient(world('w1'));
    // Another tab replaced the key (its own open after a forget): a's forget is about the key a used.
    const s = kept();
    s.keys.w1 = write('c');
    store.set(STORE, JSON.stringify(s));
    a.forgetKey('w1');
    expect(kept().keys.w1).toBe(write('c'));
  });

  it('a tab signed out elsewhere is never written back into the store', async () => {
    const a = await tab();
    const b = await tab();
    b.signOut();
    expect(store.has(STORE)).toBe(false);
    a.setPin('1111');
    next = [write('a')];
    await a.worldClient(world('w1'));
    expect(store.has(STORE)).toBe(false);
  });

  it("another account's record is never written over", async () => {
    const a = await tab();
    store.set(STORE, JSON.stringify({ token: 'ow_a_' + 'z'.repeat(40), login: 'bo', accountId: 'acc-2', keys: { w9: write('z') } }));
    a.setPin('1111');
    next = [write('a')];
    await a.worldClient(world('w1'));
    expect(kept()).toEqual({ token: 'ow_a_' + 'z'.repeat(40), login: 'bo', accountId: 'acc-2', keys: { w9: write('z') } });
  });

  it("a read key moved out of a build's write slot keeps a write key another tab kept", async () => {
    store.set(STORE, JSON.stringify({ token: TOKEN, login: 'ada', accountId: 'acc-1', pin: '1234', keys: { w1: read('o') } }));
    const a = await tab();
    next = [write('a')];
    await a.worldClient(world('w1'));
    expect(kept().keys.w1).toBe(write('a'));
    expect(kept().readKeys?.w1).toBe(read('o'));
  });
});
