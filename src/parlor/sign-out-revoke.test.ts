// Sign out ends the parlor's own token on keel (DELETE /account/tokens/{id}, the token its own bearer),
// after the sign-in is forgotten here, waiting a bounded time, and says when keel did not confirm it.
// A token keel already refused is only forgotten: nothing is sent for it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const STORE = 'parlor.session.v1';
const TOKEN = 'ow_a_' + 'm'.repeat(40);
const OTHER = 'ow_a_' + 'q'.repeat(40);
const ID = '0b9e8c1a-7d4f-4e2b-9a61-3c5d7e9f1a2b';
const K1 = 'ow_w_' + 'a'.repeat(40);
const K2 = 'ow_w_' + 'b'.repeat(40);
const R2 = 'ow_r_' + 'c'.repeat(40);
const ID2 = '5f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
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
async function tab(): Promise<Session> {
  vi.resetModules();
  return (await import('./session')).session;
}

interface Sent { url: string; method: string; bearer: string | null; storedAtSend: string | null; keepalive?: boolean }
let sent: Sent[];
/** What keel answers a token DELETE: a status, or a thrown network error, or never. */
let answer: () => Promise<Response>;
/** A world key's mint waits on this. */
let mintHold: Promise<void>;
/** What keel answers a world key DELETE. */
let keyAnswer: () => Promise<Response>;
beforeEach(() => {
  store.clear();
  sent = [];
  answer = async () => new Response(null, { status: 204 });
  mintHold = Promise.resolve();
  keyAnswer = async () => new Response(null, { status: 204 });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const method = init?.method ?? 'GET';
    sent.push({ url, method, bearer: headers.get('Authorization'), storedAtSend: store.get(STORE) ?? null, keepalive: init?.keepalive });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (/\/account\/tokens\/[^/]+$/.test(url) && method === 'DELETE') {
      const signal = init?.signal;
      return Promise.race([
        answer(),
        new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason ?? new DOMException('aborted', 'AbortError')))),
      ]);
    }
    if (/\/account\/worlds\/[^/]+\/keys$/.test(url) && method === 'POST') {
      await mintHold;
      return json({ id: 'key-1', key: 'ow_w_' + 'z'.repeat(40), scope: 'WRITE' }, 201);
    }
    if (/\/account\/worlds\/[^/]+\/keys\/[^/]+$/.test(url) && method === 'DELETE') {
      const signal = init?.signal;
      return Promise.race([
        keyAnswer(),
        new Promise<Response>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason ?? new DOMException('aborted', 'AbortError')))),
      ]);
    }
    if (url.endsWith('/auth/login')) return json({ meta: { session_token: 'sess' } });
    if (url.endsWith('/account/tokens') && method === 'POST') return json({ token: TOKEN, id: ID, name: 'Parlor in Chrome', last4: 'mmmm' }, 201);
    if (url.endsWith('/account')) return json({ id: 'acc-1', username: 'ada' });
    if (url.endsWith('/account/worlds')) return new Response(JSON.stringify({ detail: 'revoked' }), { status: 401 });
    return json({});
  }) as typeof fetch;
});

const deletes = () => sent.filter(s => s.method === 'DELETE');
const kept = () => JSON.parse(store.get(STORE) ?? 'null') as { token: string; tokenId?: string; keyIds?: Record<string, string> } | null;

describe('the id is kept at every door', () => {
  it('a password sign-in keeps the id keel answered', async () => {
    const s = await tab();
    await s.signIn('ada', 'pw');
    expect(kept()).toMatchObject({ token: TOKEN, tokenId: ID });
  });
  it('Sign in with OnlyWorlds keeps its tokenId; a new sign-in of the same account never keeps the old id', async () => {
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    expect(kept()).toMatchObject({ token: TOKEN, tokenId: ID });
    s.adopt(OTHER, { id: 'acc-1', username: 'ada' }, null);
    expect(kept()?.tokenId).toBeUndefined();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID2);
    expect(kept()).toMatchObject({ token: TOKEN, tokenId: ID2 });
  });
});

describe('Sign out ends the token', () => {
  it('sends DELETE /account/tokens/{id} on the token itself, after the record is gone', async () => {
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    const out = await s.signOut();
    expect(out).toEqual({ tokenKept: false });
    expect(deletes()).toHaveLength(1);
    expect(deletes()[0].url).toMatch(new RegExp(`/api/v2/account/tokens/${ID}$`));
    expect(deletes()[0].bearer).toBe(`Bearer ${TOKEN}`);
    expect(deletes()[0].storedAtSend).toBeNull();
    expect(s.signedIn).toBe(false);
  });
  it('a 401 is a token already ended: not kept', async () => {
    answer = async () => new Response(JSON.stringify({ detail: 'revoked' }), { status: 401 });
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    expect(await s.signOut()).toEqual({ tokenKept: false });
  });
  for (const [name, a] of [
    ['a 500', async () => new Response(null, { status: 500 })],
    ['a 404', async () => new Response(JSON.stringify({ detail: 'nope' }), { status: 404 })],
    ['no connection', async () => { throw new TypeError('Failed to fetch'); }],
  ] as const) {
    it(`${name} is said as kept, and the record is gone all the same`, async () => {
      answer = a;
      const s = await tab();
      s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
      expect(await s.signOut()).toEqual({ tokenKept: true });
      expect(kept()).toBeNull();
    });
  }
  it('no answer is waited for at most 8 s, then said as kept', async () => {
    vi.useFakeTimers();
    try {
      answer = () => new Promise<Response>(() => {});
      const s = await tab();
      s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
      const pending = s.signOut();
      expect(kept()).toBeNull();
      await vi.advanceTimersByTimeAsync(8_100);
      expect(await pending).toEqual({ tokenKept: true });
    } finally {
      vi.useRealTimers();
    }
  });
  it('a silent mint and two silent tokens: done within 11 s in all, said as kept', async () => {
    vi.useFakeTimers();
    try {
      answer = () => new Promise<Response>(() => {});
      mintHold = new Promise<void>(() => {});
      store.set(STORE, JSON.stringify({ token: TOKEN, tokenId: ID, login: 'ada', accountId: 'acc-1', pin: '1234', keys: {} }));
      const mine = await tab();
      void mine.worldClient({ id: 'w1', role: 'collaborator', member_role: 'contributor' } as never).catch(() => null);
      await vi.advanceTimersByTimeAsync(10);
      const theirs = await tab();
      theirs.adopt(OTHER, { id: 'acc-1', username: 'ada' }, ID2);
      let done = false;
      const pending = mine.signOut().then(r => { done = true; return r; });
      await vi.advanceTimersByTimeAsync(10_900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
      expect(await pending).toEqual({ tokenKept: true });
    } finally {
      vi.useRealTimers();
    }
  });
  it('a record kept before the id sends nothing and is said as kept', async () => {
    store.set(STORE, JSON.stringify({ token: TOKEN, login: 'ada', accountId: 'acc-1', keys: {} }));
    const s = await tab();
    expect(await s.signOut()).toEqual({ tokenKept: true });
    expect(deletes()).toHaveLength(0);
    expect(kept()).toBeNull();
  });
  it('signed out already: nothing sent, nothing kept', async () => {
    const s = await tab();
    expect(await s.signOut()).toEqual({ tokenKept: false });
    expect(sent).toHaveLength(0);
  });
});

describe('in flight at Sign out', () => {
  it('the token goes with keepalive', async () => {
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    await s.signOut();
    expect(deletes()[0].keepalive).toBe(true);
  });
  it('a key mint answered after Sign out is taken back on the token before the token ends', async () => {
    let release!: () => void;
    mintHold = new Promise<void>(r => { release = r; });
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    s.setPin('1234');
    const world = { id: 'w1', role: 'collaborator', member_role: 'contributor' } as never;
    const opening = s.worldClient(world).catch(() => 'refused');
    await vi.waitFor(() => expect(sent.some(x => x.method === 'POST' && /\/keys$/.test(x.url))).toBe(true));
    const out = s.signOut();
    release();
    expect(await out).toEqual({ tokenKept: false });
    await opening;
    const order = deletes().map(d => [d.url.replace(/^.*\/api\/v2/, ''), d.bearer]);
    expect(order).toEqual([['/account/worlds/w1/keys/key-1', `Bearer ${TOKEN}`], [`/account/tokens/${ID}`, `Bearer ${TOKEN}`]]);
  });
});

describe('two tabs', () => {
  it('another account signed in in another tab: only this tab\'s own token ends, theirs stays stored and live', async () => {
    store.set(STORE, JSON.stringify({ token: TOKEN, tokenId: ID, login: 'ada', accountId: 'acc-1', keys: {} }));
    const mine = await tab();
    const theirs = await tab();
    theirs.adopt(OTHER, { id: 'acc-2', username: 'bo' }, ID2);
    expect(await mine.signOut()).toEqual({ tokenKept: false });
    expect(deletes().map(d => [d.url.split('/').pop(), d.bearer])).toEqual([[ID, `Bearer ${TOKEN}`]]);
    expect(kept()).toMatchObject({ token: OTHER, tokenId: ID2 });
  });
  it('the same account signed in again in another tab: nothing ends at the sign-in; Sign out ends the keys, then both tokens', async () => {
    store.set(STORE, JSON.stringify({ token: TOKEN, tokenId: ID, login: 'ada', accountId: 'acc-1', keys: { w1: K1 }, keyIds: { [K1]: 'key-a' } }));
    const mine = await tab();
    const theirs = await tab();
    theirs.adopt(OTHER, { id: 'acc-1', username: 'ada' }, ID2);
    await new Promise(r => setTimeout(r, 0));
    // A replaced token is not ended at the sign-in: a Sign in with OnlyWorlds token's end would take the keys the record keeps.
    expect(deletes()).toHaveLength(0);
    expect(kept()).toMatchObject({ token: OTHER, tokenId: ID2, keys: { w1: K1 }, keyIds: { [K1]: 'key-a' } });
    expect(await mine.signOut()).toEqual({ tokenKept: false });
    // The stored record first, on its live token: its key; then the tokens, the stored one first.
    expect(deletes().map(d => [d.url.replace(/^.*\/api\/v2/, ''), d.bearer])).toEqual([
      ['/account/worlds/w1/keys/key-a', `Bearer ${OTHER}`],
      [`/account/tokens/${ID2}`, `Bearer ${OTHER}`],
      [`/account/tokens/${ID}`, `Bearer ${TOKEN}`],
    ]);
    expect(kept()).toBeNull();
  });
  it('a sign-in of the same token, or another account, ends nothing', async () => {
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    s.adopt(OTHER, { id: 'acc-2', username: 'bo' }, ID2);
    await new Promise(r => setTimeout(r, 0));
    expect(deletes()).toHaveLength(0);
  });
});

describe('the kept world keys', () => {
  it('a minted key keeps its id; Sign out revokes write and read keys by id on the token, before the token', async () => {
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    s.setPin('1234');
    await s.worldClient({ id: 'w1', role: 'collaborator', member_role: 'contributor' } as never);
    expect(kept()).toMatchObject({ keys: { w1: 'ow_w_' + 'z'.repeat(40) }, keyIds: { ['ow_w_' + 'z'.repeat(40)]: 'key-1' } });
    const rec = JSON.parse(store.get(STORE)!);
    rec.readKeys = { w2: R2 };
    rec.keyIds[R2] = 'key-r';
    rec.keys.w3 = 'ow_w_' + 'o'.repeat(40); // kept before ids: not sent
    store.set(STORE, JSON.stringify(rec));
    sent = [];
    expect(await s.signOut()).toEqual({ tokenKept: false });
    expect(deletes().map(d => [d.url.replace(/^.*\/api\/v2/, ''), d.bearer, d.keepalive])).toEqual([
      ['/account/worlds/w1/keys/key-1', `Bearer ${TOKEN}`, true],
      ['/account/worlds/w2/keys/key-r', `Bearer ${TOKEN}`, true],
      [`/account/tokens/${ID}`, `Bearer ${TOKEN}`, true],
    ]);
  });
  for (const [name, status] of [['a 500', 500], ['a 401', 401], ['a 404 (the world deleted since)', 404]] as const) {
    it(`a key answered with ${name} says nothing: the token still ends, and only its end is said`, async () => {
      keyAnswer = async () => new Response(status === 500 ? null : JSON.stringify({ detail: 'x' }), { status });
      store.set(STORE, JSON.stringify({ token: TOKEN, tokenId: ID, login: 'ada', accountId: 'acc-1', keys: { w1: K1, w2: K2 }, keyIds: { [K1]: 'key-a', [K2]: 'key-b' } }));
      const s = await tab();
      expect(await s.signOut()).toEqual({ tokenKept: false });
      expect(deletes().map(d => d.url.split('/').pop())).toEqual(['key-a', 'key-b', ID]);
    });
  }
  it('keys that never answer hold the token back at most 3 s, then the token ends', async () => {
    vi.useFakeTimers();
    try {
      keyAnswer = () => new Promise<Response>(() => {});
      store.set(STORE, JSON.stringify({ token: TOKEN, tokenId: ID, login: 'ada', accountId: 'acc-1', keys: { w1: K1, w2: K2 }, keyIds: { [K1]: 'key-a', [K2]: 'key-b' } }));
      const s = await tab();
      let out: unknown = null;
      void s.signOut().then(r => { out = r; });
      await vi.advanceTimersByTimeAsync(2_900);
      expect(deletes().map(d => d.url.split('/').pop())).toEqual(['key-a', 'key-b']);
      await vi.advanceTimersByTimeAsync(200);
      expect(out).toEqual({ tokenKept: false });
      expect(deletes().map(d => d.url.split('/').pop())).toEqual(['key-a', 'key-b', ID]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('a key forgotten as dead loses its id', async () => {
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    s.setPin('1234');
    const world = { id: 'w1', role: 'collaborator', member_role: 'contributor' } as never;
    await s.worldClient(world);
    s.forgetKey('w1');
    expect(kept()?.keyIds ?? {}).toEqual({});
  });
});

describe('a token keel refused', () => {
  it('is forgotten and nothing is sent to end it', async () => {
    const s = await tab();
    s.adopt(TOKEN, { id: 'acc-1', username: 'ada' }, ID);
    await expect(s.worlds()).rejects.toBeTruthy();
    expect(s.signedIn).toBe(false);
    expect(kept()).toBeNull();
    expect(deletes()).toHaveLength(0);
  });
});
