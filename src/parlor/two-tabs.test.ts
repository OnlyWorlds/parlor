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
const kept = () => JSON.parse(store.get(STORE) ?? 'null') as { token: string; pin?: string; keys: Record<string, string>; readKeys?: Record<string, string> };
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

  it('a tab signed out elsewhere is signed out too: never written back, and it mints nothing', async () => {
    const a = await tab();
    const b = await tab();
    b.signOut();
    expect(store.has(STORE)).toBe(false);
    a.setPin('1111');
    next = [write('a')];
    await expect(a.worldClient(world('w1'))).rejects.toThrow(/not signed in/);
    expect(minted).toEqual([]);
    expect(store.has(STORE)).toBe(false);
  });

  it("a password sign-in keeps its token once, after the profile names the account: no record without an id in between", async () => {
    const T2 = 'ow_a_' + 'p'.repeat(40);
    const b = await tab();
    next = [write('b')];
    await b.worldClient(world('w1'));
    const a = await tab();
    const seen: Array<string | undefined> = [];
    const before = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.endsWith('/auth/login')) return json({ meta: { session_token: 'sess' } });
      if (url.endsWith('/account/tokens') && init?.method === 'POST') return json({ token: T2, name: 'Parlor', last4: 'pppp' }, 201);
      if (/\/account$/.test(url)) {
        // b routes while a waits for the profile: the stored record is still the account's own.
        seen.push((JSON.parse(store.get(STORE) ?? '{}') as { accountId?: string }).accountId);
        return json({ id: 'acc-1', username: 'ada' });
      }
      if (/\/auth\//.test(url)) return new Response(null, { status: 204 });
      return before(input, init);
    }) as typeof fetch;
    await a.signIn('ada', 'pw');
    globalThis.fetch = before;
    expect(seen).toEqual(['acc-1']);
    expect(kept()).toMatchObject({ token: T2, accountId: 'acc-1', keys: { w1: write('b') } });
    // b follows: same account, so its next open takes the new record and its key.
    expect(await keyOf(b, 'w1')).toBe(write('b'));
  });

  it('a store that refuses writes keeps the tab signed in on its own copy', async () => {
    store.delete(STORE);
    const a = await tab();
    const setItem = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    try {
      a.adopt(TOKEN, { id: 'acc-1', username: 'ada' });
      a.setPin('1234');
      next = [write('a')];
      expect(await keyOf(a, 'w1')).toBe(write('a'));
      expect(a.signedIn).toBe(true);
      expect(a.pin).toBe('1234');
    } finally {
      localStorage.setItem = setItem;
    }
  });

  it("a refused save never lets a tab write back a record the person signed out of in another tab", async () => {
    const a = await tab();
    const b = await tab();
    const setItem = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    a.setPin('5555');
    localStorage.setItem = setItem;
    b.signOut();
    next = [write('a')];
    await expect(a.worldClient(world('w1'))).rejects.toThrow(/not signed in/);
    a.setPin('6666');
    expect(store.has(STORE)).toBe(false);
    expect(minted).toEqual([]);
  });

  it('a store that refused one save is read again: the next change stores the copy, and another account or a sign-out elsewhere is followed', async () => {
    store.delete(STORE);
    const a = await tab();
    const setItem = localStorage.setItem;
    localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    a.adopt(TOKEN, { id: 'acc-1', username: 'ada' });
    localStorage.setItem = setItem;
    // The store works again: the next change lands the copy, the key with it.
    next = [write('a')];
    await a.worldClient(world('w1'));
    expect(kept()).toMatchObject({ token: TOKEN, accountId: 'acc-1', keys: { w1: write('a') } });
    // Another account signs in elsewhere: a's Sign out leaves it.
    const other = { token: 'ow_a_' + 'z'.repeat(40), login: 'bo', accountId: 'acc-2', keys: {} };
    store.set(STORE, JSON.stringify(other));
    next = [write('b')];
    await expect(a.worldClient(world('w2'))).rejects.toThrow(/not signed in/);
    expect(minted).toEqual([write('a')]);
    a.signOut();
    expect(kept()).toEqual(other);
  });

  it('a key minted while another tab signs out is taken back, never left in memory', async () => {
    const a = await tab();
    const b = await tab();
    const before = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (/\/keys$/.test(String(input)) && init?.method === 'POST') b.signOut();
      return before(input, init);
    }) as typeof fetch;
    next = [write('a')];
    await expect(a.worldClient(world('w1'))).rejects.toThrow(/not signed in/);
    await vi.waitFor(() => expect(revoked).toEqual(['id-' + write('a').slice(-4)]));
    expect(store.has(STORE)).toBe(false);
  });

  it("another account's record is never written over, and this tab is signed out", async () => {
    const a = await tab();
    const other = { token: 'ow_a_' + 'z'.repeat(40), login: 'bo', accountId: 'acc-2', keys: { w9: write('z') } };
    store.set(STORE, JSON.stringify(other));
    a.setPin('1111');
    next = [write('a')];
    await expect(a.worldClient(world('w1'))).rejects.toThrow(/not signed in/);
    expect(kept()).toEqual(other);
    // Its Sign out leaves the other account's record alone.
    a.signOut();
    expect(kept()).toEqual(other);
  });

  it('a sign-out after a refused token keeps a newer sign-in of the same account', async () => {
    const a = await tab();
    const b = await tab();
    // Another tab signed the same account in again: a new token, the keys kept.
    const s = kept();
    store.set(STORE, JSON.stringify({ ...s, token: 'ow_a_' + 'n'.repeat(40), keys: { w1: write('k') } }));
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: { code: 'invalid_credentials', message: 'x' } }), { status: 401, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
    await expect(b.worlds()).rejects.toBeTruthy();
    expect(kept().token).toBe('ow_a_' + 'n'.repeat(40));
    expect(kept().keys.w1).toBe(write('k'));
    expect(b.signedIn).toBe(true);
    expect(a.signedIn).toBe(true);
  });

  it("a person's Sign out in a tab whose store moved to the same account's newer sign-in clears it", async () => {
    const b = await tab();
    const s = kept();
    store.set(STORE, JSON.stringify({ ...s, token: 'ow_a_' + 'n'.repeat(40) }));
    b.setPin('9999');
    b.signOut();
    expect(store.has(STORE)).toBe(false);
  });

  it('a PIN refused at an open is dropped only while it is still the one kept', async () => {
    const a = await tab();
    const b = await tab();
    next = [write('a')];
    await a.worldClient(world('w1'));
    // The open went out with 1234; another tab kept the right PIN since.
    b.setPin('8642');
    a.dropRefusedPin('w1');
    expect(kept().pin).toBe('8642');
    // With nothing newer, the refused PIN goes.
    await a.worldClient(world('w1'));
    a.dropRefusedPin('w1');
    expect(kept().pin).toBe('');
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

describe('a sign-in that moved stops a join and an open room\'s writes', () => {
  const CODE = 'ow_j_' + 'q'.repeat(24);
  /** Every request a tab sends, by method and path. */
  function spy(): string[] {
    const sent: string[] = [];
    const inner = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(`${init?.method ?? 'GET'} ${new URL(String(input)).pathname}`);
      return inner(input, init);
    }) as typeof fetch;
    return sent;
  }

  it('a tab still signed in here joins; one signed out in another tab spends no invite', async () => {
    const a = await tab();
    const b = await tab();
    const sent = spy();
    expect(a.stillMine()).toBe(true);
    await a.join(CODE).catch(() => undefined);
    expect(sent.filter(s => s.startsWith('POST') && s.endsWith('/join'))).toHaveLength(1);
    b.signOut();
    expect(a.stillMine()).toBe(false);
    sent.length = 0;
    // The type the page reads (each tab is its own module, so by its name).
    expect((await a.join(CODE).catch((e: Error) => e))?.constructor.name).toBe('SignedOutElsewhere');
    expect(sent).toEqual([]);
  });

  it('a tab whose store holds another account now spends no invite', async () => {
    const a = await tab();
    store.set(STORE, JSON.stringify({ token: 'ow_a_' + 'z'.repeat(40), login: 'bo', accountId: 'acc-2', keys: {} }));
    const sent = spy();
    expect(a.stillMine()).toBe(false);
    // The type the page reads (each tab is its own module, so by its name).
    expect((await a.join(CODE).catch((e: Error) => e))?.constructor.name).toBe('SignedOutElsewhere');
    expect(sent).toEqual([]);
  });

  it('a newer sign-in of the same account in another tab is still this tab\'s', async () => {
    const a = await tab();
    store.set(STORE, JSON.stringify({ token: 'ow_a_' + 'n'.repeat(40), login: 'ada', accountId: 'acc-1', keys: {} }));
    expect(a.stillMine()).toBe(true);
  });
});
