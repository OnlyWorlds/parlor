/**
 * Who is here, on their own credential (design sheet §4): no shared key and no
 * server in between. A person signs in with OnlyWorlds (keel's handoff, #515,
 * `signin.ts`) or with their email and password through the SDK; either way
 * this browser holds an account token, and
 * the token mints a world key per parlor world, bound to the person's own
 * seat. The password is never kept; the token, the keys and the PIN are, in
 * this browser only, as Atlas keeps them.
 */

import { OwV2Client, OwSignInError, OwApiError, detectKeyKind, pinExpectation, type OwAccountWorld } from '@onlyworlds/sdk';

export const API_BASE = 'https://www.onlyworlds.com/api/v2';

/**
 * A dev run may point at staging: `?api=<base>` once, kept for the tab. Never in
 * a production build: there a crafted link would send a person's password to
 * whatever host it named.
 */
export function apiBase(): string {
  if (!import.meta.env.DEV) return API_BASE;
  try {
    const q = new URLSearchParams(location.search).get('api');
    if (q && /^https:\/\/[\w.-]+(:\d+)?\/api\/v2\/?$/.test(q)) sessionStorage.setItem('parlor.api', q.replace(/\/$/, ''));
    return sessionStorage.getItem('parlor.api') ?? API_BASE;
  } catch {
    return API_BASE;
  }
}

/** One world on the account, as GET /account/worlds lists it (SDK 4.45's listAccountWorlds). */
export type AccountWorld = OwAccountWorld;

interface Stored {
  token: string;
  /** keel's id for the token, as the sign-in answered it: Sign out ends the token by it. A record kept before 2026-12-12 has none. */
  tokenId?: string;
  login: string;
  /** keel's account id, when the door named it: keys and the PIN outlive a sign-in only for the same id. */
  accountId?: string;
  pin?: string;
  /** A write key per world (a build before 2026-12-02 kept a guest's read key here too; the next open moves it). */
  keys: Record<string, string>;
  /**
   * A read key per world: a guest's, or an account's with no PIN yet. It reads until a write key can be had,
   * and stays listed after one is, so every key this browser minted can still be found and revoked.
   */
  readKeys?: Record<string, string>;
  /** keel's id for each kept key, by the key itself (Sign out revokes by it). A key kept before 2026-12-12 has none. */
  keyIds?: Record<string, string>;
}

const STORE = 'parlor.session.v1';
/** Sign in with OnlyWorlds' round trip: the SDK's record (`ow_signin:` and the client id) and where the person was going. */
export const SIGN_IN_RECORD_KEY = 'ow_signin:parlor';
export const RESUME_KEY = 'parlor.signin.resume';

/** The prefix of the removed elements' names a room keeps per world and reader (room.ts): Sign out forgets them. */
export const KEPT_REMOVALS = 'parlor.removed.';

function forgetKeptRemovals(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(KEPT_REMOVALS)) keys.push(k); }
    for (const k of keys) localStorage.removeItem(k);
  } catch { /* no storage, nothing kept */ }
}

/** A sign-in by another door, or a sign-out, leaves no round trip waiting. */
function dropSignInRecord(): void {
  try {
    localStorage.removeItem(SIGN_IN_RECORD_KEY);
    localStorage.removeItem(RESUME_KEY);
  } catch { /* no storage, no record */ }
}

/** The stored record; null when there is none; undefined when this browser's storage cannot be read or written. */
function load(): Stored | null | undefined {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORE);
  } catch {
    return undefined;
  }
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Stored;
    return typeof s.token === 'string' && s.token ? { ...s, keys: s.keys ?? {} } : null;
  } catch {
    return null;
  }
}

/** Store a record, or none; false when the browser refused (a private window or a full store: the session lasts the tab). */
function save(s: Stored | null): boolean {
  try {
    if (s) localStorage.setItem(STORE, JSON.stringify(s));
    else localStorage.removeItem(STORE);
    return true;
  } catch {
    return false;
  }
}

/** This tab's sign-in is no longer the browser's: signed out in another tab, or another account signed in there. */
export class SignedOutElsewhere extends Error {
  constructor() {
    super('not signed in');
  }
}

/** What a tab whose sign-in moved says, at an open, a write and a join: only a reload shows who is signed in now. */
export const ELSEWHERE_LINE = 'This browser was signed out in another tab, or signed in there as someone else. Reload to see who is signed in here.';

/** Two records of one account: the id keel named when both have one, else the same token. */
function sameAccount(a: Stored, b: Stored): boolean {
  return a.accountId && b.accountId ? a.accountId === b.accountId : a.token === b.token;
}

export function tokenName(ua: string = navigator.userAgent): string {
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : 'a browser';
  return `Parlor in ${browser}`;
}

/** What to tell the person for each refusal. Never keel's raw text. */
export function signInLine(err: unknown): string {
  if (err instanceof OwSignInError) {
    switch (err.reason) {
      case 'invalid_credentials': return 'That email or username and password did not match an OnlyWorlds account.';
      case 'email_unverified': return 'Confirm your email first: the link is in the mail onlyworlds.com sent you.';
      case 'rate_limited': return 'Too many attempts. Wait a moment and try again.';
      case 'offline': return 'OnlyWorlds could not be reached. Check your connection and try again.';
      default: return 'Signing in did not work. Try again in a moment.';
    }
  }
  return 'Signing in did not work. Try again in a moment.';
}

/** keel's join code (`ow_j_` + urlsafe characters), found in a pasted link or code. */
export function joinCodeIn(text: string): string | null {
  const m = /ow_j_[\w-]{16,128}/.exec(text);
  return m ? m[0] : null;
}

/**
 * End one token on keel by its id (DELETE /account/tokens/{id}, the token its own bearer), until
 * `signal` ends the wait. True when keel answers it ended (a 2xx) or that the token no longer works
 * (a 401: ended before); false for anything else, a record with no id included.
 */
async function endToken(rec: Stored, signal: AbortSignal): Promise<boolean> {
  if (!rec.tokenId) return false;
  const id = rec.tokenId;
  const client = new OwV2Client({ apiKey: rec.token, baseUrl: apiBase() });
  return (await revokeOnce(signal, (s, keepalive) => client.revokeAccountToken(id, { signal: s, keepalive }))) !== 'kept';
}

/**
 * Revoke a record's kept world keys by their ids, on the record's own token, all at once, until `signal`
 * ends the wait. Best effort, nothing said: a key a Sign in with OnlyWorlds token minted goes with its
 * token anyway; one under a password token stays listed on the world's keys page when this does not land.
 * A key kept before its id was (2026-12-12) is not sent. `done` holds the ids already sent, so a key in
 * two records goes once.
 */
async function endKeys(rec: Stored, signal: AbortSignal, done: Set<string>): Promise<void> {
  const client = new OwV2Client({ apiKey: rec.token, baseUrl: apiBase() });
  const sends: Promise<unknown>[] = [];
  for (const slot of [rec.keys, rec.readKeys ?? {}]) {
    for (const [worldId, key] of Object.entries(slot)) {
      const keyId = rec.keyIds?.[key];
      if (!keyId || done.has(keyId)) continue;
      done.add(keyId);
      sends.push(revokeOnce(signal, (sg, keepalive) => client.revokeWorldKey(worldId, keyId, { signal: sg, keepalive })));
    }
  }
  await Promise.all(sends);
}

/**
 * One revoke, with keepalive (a tab closed during the wait still sends it), once more without it when
 * the browser refused the keepalive request (one that needs a preflight), until `signal` ends the wait.
 * 'revoked' on a 2xx; 'refused' on a 401 (the bearer is no longer live); 'kept' for anything else.
 */
async function revokeOnce(signal: AbortSignal, send: (s: AbortSignal, keepalive: boolean) => Promise<void>): Promise<'revoked' | 'refused' | 'kept'> {
  if (signal.aborted) return 'kept';
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal.addEventListener('abort', stop);
  try {
    try {
      await send(ctl.signal, true);
    } catch (err) {
      if (ctl.signal.aborted || err instanceof OwApiError) throw err;
      await send(ctl.signal, false);
    }
    return 'revoked';
  } catch (err) {
    return err instanceof OwApiError && err.status === 401 ? 'refused' : 'kept';
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

/** keel's profile (`GET /account`): the account's id and username, or null when it does not answer in time. */
async function whoIs(token: string): Promise<{ id: string; username: string } | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const c = new OwV2Client({ apiKey: token, baseUrl: apiBase(), fetch: (i, init) => fetch(i, { ...init, signal: ctl.signal }) });
    const r = await c.request<{ id?: string; username?: string; data?: { id?: string; username?: string } }>('GET', '/account');
    const who = r?.data ?? r;
    return typeof who?.id === 'string' && typeof who.username === 'string' ? { id: who.id, username: who.username } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** A 401 that names the PIN as the refused part (keel: `invalid_credentials`, `param` API-Pin), not the key. */
export function pinWasRefused(err: unknown): boolean {
  return err instanceof OwApiError && err.status === 401 && err.code === 'invalid_credentials' && err.param === 'API-Pin';
}

/** Why a world's room reads only: the account has no PIN yet, or opening the room again may give a write key (a guest, or a refusal). */
export type ReadOnlyWhy = 'no-pin' | 'reopen';

class Session {
  private s: Stored | null = load() ?? null;
  /**
   * Whether this tab has seen its own sign-in stored. Until it has (its sign-in's save was refused), an
   * empty store is no news and the tab's own copy is the session; after, an empty store is a sign-out
   * in another tab.
   */
  private seenOwn = !!this.s;
  /** Why each world's key this page holds reads only, set at each open (never stored). */
  private readOnly = new Map<string, ReadOnlyWhy>();
  /** The key each world's last open went out on: the one forgetKey forgets. */
  private used = new Map<string, string>();
  /** The PIN each world's last open went out with: the one a refusal may drop. */
  private pinUsed = new Map<string, string>();

  /**
   * The stored record, when it is still this account's: another tab of this browser may have minted a
   * key or set the PIN since this page read it. True while this tab's sign-in is the browser's (or the
   * browser's storage cannot be used, when the tab's own copy is the session); false when the record is
   * gone (signed out in another tab) or another account's, and then this tab mints and writes nothing.
   */
  private refresh(): boolean {
    if (!this.s) return false;
    const stored = load();
    if (stored === undefined || (stored === null && !this.seenOwn)) return true;
    if (!stored || !sameAccount(stored, this.s)) return false;
    this.s = stored;
    this.seenOwn = true;
    return true;
  }

  /**
   * Every change after a sign-in is made to the stored record as it is now, never by writing this page's
   * copy whole: a whole write drops what another tab added (a key it minted, left unrevoked and unfound)
   * and puts back what it took out. A record gone or of another account is never written over, and the
   * change is not made. False when it was not made.
   */
  private persist(change: (s: Stored) => void): boolean {
    if (!this.s) return false;
    const stored = load();
    if (stored === undefined || (stored === null && !this.seenOwn)) {
      // The tab's own copy is the session: changed, and offered to the store again.
      change(this.s);
      if (stored === null && save(this.s)) this.seenOwn = true;
      return true;
    }
    if (!stored || !sameAccount(stored, this.s)) return false;
    change(stored);
    this.s = stored;
    this.seenOwn = true;
    save(stored);
    return true;
  }

  /**
   * Whether this tab's sign-in is still the browser's, asked before every write an open room sends and
   * before a join: false once it signed out, or another tab signed out or signed in as someone else.
   */
  stillMine(): boolean {
    return this.refresh();
  }

  readOnlyBecause(worldId: string): ReadOnlyWhy | null {
    return this.readOnly.get(worldId) ?? null;
  }

  get signedIn(): boolean {
    return !!this.s;
  }

  get login(): string {
    return this.s?.login ?? '';
  }

  get pin(): string {
    return this.s?.pin ?? '';
  }
  async signIn(login: string, password: string): Promise<void> {
    const id = login.trim();
    const client = new OwV2Client({ baseUrl: apiBase() });
    const signed = await client.signInWithPassword({
      ...(id.includes('@') ? { email: id } : { username: id }),
      password,
      tokenName: tokenName(),
    });
    const tokenId = typeof signed.id === 'string' && signed.id ? signed.id : null;
    // The password's answer names no account; keel's profile does, when it answers, and the keys and PIN
    // the browser holds now are judged against it. The token is kept once, after the profile: a record
    // with no account id in between would read to every other tab as another account.
    const who = await whoIs(signed.token);
    if (who) this.adopt(signed.token, who, tokenId);
    else this.adopt(signed.token, { username: id }, tokenId, null);
  }

  /**
   * Keep a new account token (every door). The world keys and the PIN are a seat's and an
   * account's: they stay only when keel named the same account as the record before (`before`,
   * the record this browser holds now, another tab's keys included); otherwise this browser starts clean.
   */
  adopt(token: string, account: { id?: string; username: string }, tokenId: string | null = null, before: Stored | null = load() ?? this.s): void {
    const same = !!before?.accountId && !!account.id && before.accountId === account.id;
    const id = tokenId ? { tokenId } : {};
    if (same && before) {
      const { tokenId: _old, ...rest } = before;
      this.s = { ...rest, token, ...id, login: account.username || before.login };
    } else {
      this.s = { token, ...id, login: account.username, ...(account.id ? { accountId: account.id } : {}), keys: {} };
    }
    this.seenOwn = save(this.s);
    dropSignInRecord();
  }

  /** Keep the PIN; false when it was not kept (this tab's sign-in is no longer the browser's). */
  setPin(pin: string): boolean {
    const p = pin.trim();
    return this.persist(s => { s.pin = p; });
  }

  /**
   * Sign out: forget the sign-in here at once (`forget`), then, for each record it dropped, revoke the
   * world keys it kept by their ids (best effort, `endKeys`), then end its token by the id its sign-in
   * answered, each on the record's own token (keys first: the token is their bearer). At most 14 s in
   * all: up to 3 s for a mint in flight to land (`settle`), 3 s for the keys, 8 s shared by the tokens.
   * `tokenKept` when keel did not confirm a token ended (no id kept, no answer, a refusal): it stays
   * on the account until it is removed there.
   */
  async signOut(): Promise<{ tokenKept: boolean }> {
    const dropped = this.forget();
    await this.settle();
    // What did not land is the old token's: a later sign-out in this page never waits on it again.
    this.pending.clear();
    const keysCtl = new AbortController();
    const keysTimer = setTimeout(() => keysCtl.abort(), 3000);
    const done = new Set<string>();
    try {
      for (const rec of dropped) await endKeys(rec, keysCtl.signal, done);
    } finally {
      clearTimeout(keysTimer);
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    // One after the other: a Sign in with OnlyWorlds token's keys pass to another live token of the tool.
    let tokenKept = false;
    try {
      for (const rec of dropped) if (!(await endToken(rec, ctl.signal))) tokenKept = true;
    } finally {
      clearTimeout(timer);
    }
    return { tokenKept };
  }

  /** Mints and key take-backs in flight: a sign-out waits for them (at most 3 s), so none goes out on a token it ended. */
  private pending = new Set<Promise<unknown>>();

  private track<T>(p: Promise<T>): Promise<T> {
    this.pending.add(p);
    const done = () => { this.pending.delete(p); };
    p.then(done, done);
    return p;
  }

  /** Wait for what is in flight, and for what it starts as it lands (a take-back after a mint), at most 3 s in all. */
  private async settle(): Promise<void> {
    const deadline = Date.now() + 3000;
    while (this.pending.size) {
      const left = deadline - Date.now();
      if (left <= 0) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.allSettled([...this.pending]),
        new Promise<void>(resolve => { timer = setTimeout(resolve, left); }),
      ]);
      clearTimeout(timer);
    }
  }

  /**
   * Forget this tab's sign-in, and the browser's with it while the stored record is this tab's account:
   * one another tab signed in since is that tab's. Sends nothing; answers the records it dropped (the stored
   * one it erased, and this tab's own when that held another token).
   */
  private forget(): Stored[] {
    const mine = this.s;
    this.s = null;
    this.seenOwn = false;
    const stored = load();
    if (stored && (!mine || !sameAccount(stored, mine))) return mine ? [mine] : [];
    // The stored record first: it holds every key this browser kept (another tab's too) and the live token;
    // this tab's own copy only when it holds another token (one a sign-in in another tab replaced).
    const dropped: Stored[] = stored ? [stored] : [];
    if (mine && mine.token !== stored?.token) dropped.push(mine);
    save(null);
    dropSignInRecord();
    forgetKeptRemovals();
    return dropped;
  }

  private account(): OwV2Client {
    if (!this.s) throw new Error('not signed in');
    return new OwV2Client({ apiKey: this.s.token, baseUrl: apiBase() });
  }

  /**
   * An account call; a token keel no longer knows signs this browser out, unless another tab has
   * signed the same account in again since: then this tab takes that sign-in and the call's refusal
   * is still the caller's to read.
   */
  private async withAccount<T>(call: (c: OwV2Client) => Promise<T>): Promise<T> {
    const refused = this.s?.token;
    try {
      return await call(this.account());
    } catch (err) {
      if (err instanceof OwApiError && err.status === 401) {
        const stored = load();
        if (stored && this.s && sameAccount(stored, this.s) && stored.token !== refused) this.s = stored;
        else this.forget();
      }
      throw err;
    }
  }

  /** Every world on the account: owned first, then the ones joined. */
  async worlds(): Promise<AccountWorld[]> {
    return this.withAccount(c => c.listAccountWorlds());
  }

  /** Accept an invite link's code as this account: the person's own seat in that world. */
  async join(code: string): Promise<{ worldId: string; worldName: string }> {
    // An invite is spent once: never by a sign-in that is no longer this browser's.
    if (!this.refresh() || !this.s) throw new SignedOutElsewhere();
    try {
      const m = await this.account().acceptJoin(code);
      return { worldId: m.world_id, worldName: m.world_name };
    } catch (err) {
      if (err instanceof OwApiError && err.isAlreadyMember) {
        const preview = await new OwV2Client({ baseUrl: apiBase() }).previewJoin(code).catch(() => null);
        const name = preview?.world.name;
        const row = name ? (await this.worlds()).find(w => w.name === name) : undefined;
        if (row) return { worldId: row.id, worldName: row.name };
      }
      throw err;
    }
  }

  /**
   * A client on this person's own seat in a world. A write key is minted once for
   * this browser and kept; it writes with the account's PIN. A read key (a guest's,
   * or an account with no PIN yet) is kept apart, and every open asks again whether
   * the seat may now hold a write key: a guest the host raises to member, or an
   * account that has since set its PIN, writes at its next open.
   */
  async worldClient(world: AccountWorld): Promise<OwV2Client> {
    if (!this.refresh() || !this.s) throw new SignedOutElsewhere();
    const id = world.id;
    let key: string | undefined = this.s.keys[id];
    this.readOnly.delete(id);
    if (key && detectKeyKind(key) === 'read') {
      // A guest's read key, kept here by a build before this one: asked again below.
      const old = key;
      const moved = this.persist(s => {
        s.readKeys ??= {};
        s.readKeys[id] = old;
        if (s.keys[id] === old) delete s.keys[id];
      });
      if (!moved || !this.s) throw new SignedOutElsewhere();
      key = undefined;
    }
    if (!key) {
      const guest = world.role === 'collaborator' && world.member_role === 'guest';
      let why: ReadOnlyWhy = 'reopen';
      if (!guest) {
        try {
          key = this.keep(id, 'write', await this.mint(id, 'write'));
        } catch (err) {
          // A token keel refused signs this browser out (withAccount): that refusal is the person's to read.
          if (!this.s) throw err;
          // An account with no PIN cannot hold a write key (409 pin_required): it reads below. Any other
          // refusal reads on a read key already kept, rather than shutting the room.
          const noPin = err instanceof OwApiError && err.isPinRequired;
          if (!noPin && !this.s.readKeys?.[id]) throw err;
          why = noPin ? 'no-pin' : 'reopen';
        }
      }
      if (!key) {
        // The write mint awaited: another tab may have kept a read key since, or signed out.
        if (!this.refresh() || !this.s) throw new SignedOutElsewhere();
        key = this.s.readKeys?.[id];
        if (!key) key = this.keep(id, 'read', await this.mint(id, 'read'));
        this.readOnly.set(id, why);
      }
    }
    if (!this.s) throw new Error('not signed in');
    this.used.set(id, key);
    // 'parlor' on every write (keel's changed_client), so another tool can say where a line came from.
    // The PIN goes only with a key that can use one: a read key (a guest's, or an account with no PIN
    // yet) never carries it, so the saved PIN is not sent beside it on every open.
    const pin = pinExpectation(detectKeyKind(key)) === 'never' ? undefined : this.s.pin || undefined;
    this.pinUsed.set(id, pin ?? '');
    return new OwV2Client({ apiKey: key, apiPin: pin, baseUrl: apiBase(), client: 'parlor' });
  }

  /**
   * A world key, under an Idempotency-Key: when the answer is lost on the way back (no answer, a 5xx, a
   * body without the key), keel may have made the key all the same, so the key this call made is asked
   * for by it and taken back by the id keel names. A 4xx made nothing. No key this browser holds is ever
   * asked for: the lost answer's key never reached it.
   */
  private mint(worldId: string, scope: 'read' | 'write'): Promise<{ id: string; key: string; token: string }> {
    return this.track(this.mintOnce(worldId, scope));
  }

  private async mintOnce(worldId: string, scope: 'read' | 'write'): Promise<{ id: string; key: string; token: string }> {
    const idempotencyKey = crypto.randomUUID();
    // The token the mint goes out on (withAccount's client is made in this same tick): a take-back uses it.
    const token = this.s?.token ?? '';
    let minted;
    try {
      minted = await this.withAccount(c => c.mintWorldKey(worldId, { scope, name: tokenName(), idempotencyKey }));
    } catch (err) {
      if (!(err instanceof OwApiError && err.status >= 400 && err.status < 500)) await this.takeBackLostMint(worldId, idempotencyKey, token);
      throw err;
    }
    if (!minted?.key) {
      await this.takeBackLostMint(worldId, idempotencyKey, token);
      throw new Error('no key in the answer');
    }
    return { id: minted.id, key: minted.key, token };
  }

  /**
   * Keep a key this page just minted, in the stored record as it is now. When another tab kept one of the
   * same kind for this world meanwhile, that one stays (the other tab writes with it) and this one is taken
   * back, so no key this browser minted is left unfound. A tab signed out meanwhile (in another tab)
   * keeps nothing: the key is taken back and the open fails as signed out.
   */
  private keep(worldId: string, scope: 'read' | 'write', minted: { id: string; key: string; token: string }): string {
    let theirs: string | undefined;
    const kept = this.persist(s => {
      const slot = scope === 'write' ? s.keys : (s.readKeys ??= {});
      const held = slot[worldId];
      if (held && held !== minted.key && detectKeyKind(held) === scope) theirs = held;
      else {
        slot[worldId] = minted.key;
        if (minted.id) (s.keyIds ??= {})[minted.key] = minted.id;
      }
    });
    if (kept && !theirs) return minted.key;
    if (minted.token) void this.track(this.revokeQuietly(worldId, minted.id, minted.token));
    if (!kept) throw new SignedOutElsewhere();
    return theirs!;
  }

  /** Revoke a key by its id, on the token that minted it; quiet, 8 s. A failure leaves it listed on the account's keys page. */
  private async revokeQuietly(worldId: string, keyId: string, token: string): Promise<void> {
    try {
      await new OwV2Client({ apiKey: token, baseUrl: apiBase() }).revokeWorldKey(worldId, keyId, { signal: AbortSignal.timeout(8000) });
    } catch { /* left listed */ }
  }

  /** The key a lost mint made, asked by its Idempotency-Key and revoked by the id keel names; quiet, 8 s each. */
  private async takeBackLostMint(worldId: string, idempotencyKey: string, token: string): Promise<void> {
    if (!token) return;
    try {
      // On the token the mint went out on: a sign-out meanwhile has forgotten it here, and waits for this.
      const c = new OwV2Client({ apiKey: token, baseUrl: apiBase() });
      const row = await c.madeWorldKey(worldId, idempotencyKey, { signal: AbortSignal.timeout(8000) });
      if (!row || row.revoked) return;
      await c.revokeWorldKey(worldId, row.id, { signal: AbortSignal.timeout(8000) });
    } catch {
      // Left listed on the account's keys page.
    }
  }

  /**
   * Whether keel takes this PIN with the world's write key (its whoami checks a PIN sent with a key that
   * can write: a wrong one is a 401). True or false; any other failure throws.
   */
  async pinMatches(worldId: string, pin: string): Promise<boolean> {
    const key = this.s?.keys[worldId];
    if (!key) throw new Error('no write key for this world');
    try {
      await new OwV2Client({ apiKey: key, apiPin: pin.trim(), baseUrl: apiBase(), client: 'parlor' }).me();
      return true;
    } catch (err) {
      // keel names the PIN as the refused part (param API-Pin); the same code with no param is the key itself.
      if (pinWasRefused(err)) return false;
      throw err;
    }
  }

  /**
   * A PIN keel refused at this world's open: dropped so the room asks for it again, but only while it is
   * still the one kept (another tab may have kept the right one since).
   */
  dropRefusedPin(worldId: string): void {
    const refused = this.pinUsed.get(worldId);
    if (refused === undefined) return;
    this.persist(s => { if ((s.pin ?? '') === refused) s.pin = ''; });
  }

  /** A key that stopped working (revoked, or the seat removed): forget it so the next open mints anew. */
  forgetKey(worldId: string): void {
    // Only the key the open used, and only while it is still the one kept: a read key beside it may still
    // work, and a key another tab kept since is that tab's.
    const dead = this.used.get(worldId);
    if (!dead) return;
    this.used.delete(worldId);
    this.persist(s => {
      if (s.keys[worldId] === dead) delete s.keys[worldId];
      if (s.readKeys?.[worldId] === dead) delete s.readKeys[worldId];
      if (s.keyIds && s.keys[worldId] !== dead && s.readKeys?.[worldId] !== dead) delete s.keyIds[dead];
    });
  }
}

export const session = new Session();
