/**
 * OnlyWorlds Parlor: a room on a world. Three pages: sign in, your worlds,
 * the room. An invite link (`#/join/<code>`, or keel's own `/join#ow_j_…`
 * pasted in) joins first; the code leaves the address bar before anything
 * else runs. Sign in with OnlyWorlds comes back to `/signin/callback`, whose
 * exchange starts before anything else (`parlor/signin.ts`).
 */

import '@onlyworlds/sdk/waymark.css';
import '@onlyworlds/sdk/waymark-card.css';
import './style.css';
import { session, joinCodeIn, pinWasRefused, SignedOutElsewhere, type AccountWorld } from './parlor/session';
import { isSignInCallback, startSignInCallback, takeResume, applySignInOutcome, type SignInOutcome } from './parlor/signin';
import { Room, problemLine } from './parlor/room';
import { readAddress, resumeHashOf } from './parlor/address';
import { signInView, confirmJoinView, worldsView, previewOf, elsewhereView } from './ui/doors';
import { roomView } from './ui/room-view';
import { h, clear, notice } from './ui/dom';
import { watchPresses } from './ui/press';
import { signOutAndReload, signOutSaying, takeSignOutKept } from './ui/sign-out';

// The code is traded first, before the router or any other request (contract P2).
let signingIn: Promise<SignInOutcome> | null = isSignInCallback() ? startSignInCallback() : null;

const root = document.getElementById('app')!;
const PENDING_JOIN = 'parlor.pendingJoin';
/**
 * An invite waiting to be joined, kept for the tab so a reload of the screen that asks about it
 * keeps it (the sign-in gate's G3). A signed-in browser asks before it spends one ("Join X as Y"),
 * whichever door signed it in (the gate's G1): only the password form's own sign-in, where the
 * person typed the account, joins at once.
 */
let pendingJoin: string | null = (() => {
  try { return joinCodeIn(sessionStorage.getItem(PENDING_JOIN) ?? ''); } catch { return null; }
})();
function setPendingJoin(code: string | null): void {
  pendingJoin = code;
  try {
    if (code) sessionStorage.setItem(PENDING_JOIN, code);
    else sessionStorage.removeItem(PENDING_JOIN);
  } catch { /* the tab keeps it in memory */ }
}
let joinWithoutAsking = false;
/** A refusal from the round trip, said once on the landing (P7). */
let landingProblem: string | undefined = takeSignOutKept();
/** "Use another account": the landing opens on the password form. */
let openForm = false;
/** Signed in by a return just now: the room it lands in names the account (the gate's G2). */
let justSignedIn = false;
let leaveRoom: (() => void) | null = null;

function captureJoin(): void {
  const code = /^#\/?join/.test(location.hash) || /ow_j_/.test(location.hash) ? joinCodeIn(location.hash) : null;
  if (code) {
    setPendingJoin(code);
    joinWithoutAsking = false;
    history.replaceState(history.state, '', '#/');
  }
}

function signOutHere(ev?: Event): void {
  const button = ev?.currentTarget instanceof HTMLButtonElement ? ev.currentTarget : undefined;
  void signOutAndReload(button);
}

/** The exchange's answer: the token kept, then the address set once with no entry to come back to (P11). */
async function finishSignIn(pending: Promise<SignInOutcome>): Promise<void> {
  clear(root, h('div', { class: 'center' }, h('p', { class: 'sys' }, 'Signing in…')));
  const landing = applySignInOutcome(await pending, takeResume());
  if (landing.join) {
    setPendingJoin(landing.join);
    joinWithoutAsking = false;
  }
  landingProblem = landing.problem;
  justSignedIn = !!landing.signedIn;
  history.replaceState(null, '', `/${landing.hash}`);
}

const STALE_INVITE = 'That invite link did not open: it may be used or out of date. Your worlds are below; ask the host for a new link if this one is missing.';
const SIGNIN_ENDED = 'Your sign-in ended on OnlyWorlds, so this browser is signed out. Sign in again to go on.';

/** A read found this browser's sign-in refused and signed out: the landing says why and offers the sign-in, where you were kept. */
function signInEnded(): void {
  landingProblem = SIGNIN_ENDED;
  void route();
}
/** Each route() is a generation: one that a newer route() overtook during an await draws nothing more (the code gate's C1). */
let generation = 0;

async function route(): Promise<void> {
  const mine = ++generation;
  const overtaken = () => mine !== generation;
  leaveRoom?.();
  leaveRoom = null;
  if (signingIn) {
    const pending = signingIn;
    signingIn = null;
    await finishSignIn(pending);
  }
  captureJoin();
  if (!session.signedIn) {
    const shown = pendingJoin;
    const preview = shown ? await previewOf(shown) : null;
    if (overtaken()) return;
    // A stale invite is said once and not kept: not for the tab, not through the round trip (the gate's G11, the code gate's C2).
    const stale = !!shown && !preview;
    if (stale) setPendingJoin(null);
    const problem = landingProblem;
    landingProblem = undefined;
    const form = openForm;
    openForm = false;
    // Where the person was going: a room, or a work item in it, carried whole through the round trip.
    const room = resumeHashOf(location.hash);
    signInView(root, preview, () => {
      // The person typed the account: the invite they were shown joins at once, never another (C1).
      joinWithoutAsking = !!shown && pendingJoin === shown;
      void route();
    }, stale, {
      resume: { ...(preview && shown ? { join: shown } : {}), ...(room ? { hash: room } : {}) },
      problem,
      openForm: form,
    });
    return;
  }
  if (pendingJoin && !joinWithoutAsking) {
    const shown = pendingJoin;
    const preview = await previewOf(shown);
    if (overtaken()) return;
    if (!preview) {
      setPendingJoin(null);
      notice(STALE_INVITE, true);
    } else {
      confirmJoinView(root, preview, () => {
        // Join spends the invite on screen, never one that arrived since (C1).
        joinWithoutAsking = pendingJoin === shown;
        void route();
      }, () => {
        // Another account: this browser's parlor signs out, the invite waits for the password form.
        clear(root, h('div', { class: 'center' }, h('p', { class: 'sys' }, 'Signing out…')));
        void signOutSaying().then(line => {
          landingProblem = line;
          openForm = true;
          void route();
        });
      }, () => {
        // Not now: the invite is let go, the tab is free (C3).
        setPendingJoin(null);
        void route();
      });
      return;
    }
  }
  joinWithoutAsking = false;
  if (pendingJoin) {
    const code = pendingJoin;
    setPendingJoin(null);
    try {
      const joined = await session.join(code);
      if (overtaken()) return;
      location.hash = `#/w/${joined.worldId}`;
      return;
    } catch (err) {
      if (overtaken()) return;
      if (err instanceof SignedOutElsewhere) {
        // Not spent: kept for the tab's reload, which asks again as whoever is signed in then.
        setPendingJoin(code);
        elsewhereView(root, 'The invite was not used. ');
        return;
      }
      notice(STALE_INVITE, true);
    }
  }
  const at = readAddress(location.hash);
  if (at) {
    await openRoom(at.world, overtaken, at.work);
    return;
  }
  justSignedIn = false;
  worldsView(root, w => { location.hash = `#/w/${w.id}`; }, id => { location.hash = `#/w/${id}`; }, signInEnded);
}

/**
 * `overtaken`: a newer route() took the page during an await, so this one draws nothing more (Firefox's late room over a newer screen).
 * `work`: the work item the address names; the room opens at it (its Work tab, its card, its Answer).
 */
async function openRoom(worldId: string, overtaken: () => boolean, work: string | null = null): Promise<void> {
  clear(root, h('div', { class: 'center' }, h('p', { class: 'sys' }, 'Opening the room…')));
  let world: AccountWorld | undefined;
  try {
    world = (await session.worlds()).find(w => w.id === worldId);
  } catch (err) {
    if (overtaken()) return;
    if (!session.signedIn) return signInEnded();
    clear(root, h('div', { class: 'center' }, h('p', { class: 'problem' }, problemLine(err, 'reading your worlds', 'read'))));
    return;
  }
  if (overtaken()) return;
  if (!world) {
    notice('That world is not one of yours. Join it with an invite link first.', true);
    location.hash = '#/';
    return;
  }
  try {
    const room = await Room.open(world);
    if (overtaken()) {
      room.close();
      return;
    }
    const signedInAs = justSignedIn ? { name: session.login, signOut: signOutHere } : undefined;
    justSignedIn = false;
    leaveRoom = roomView(root, room, () => { location.hash = '#/'; }, signedInAs, work);
  } catch (err) {
    const e = err as { status?: number };
    // A wrong kept PIN is refused at the open's whoami too. keel checks the key before the PIN, so a refusal
    // that names the PIN proves the key works: the PIN is dropped (the room asks for it again) and the key kept.
    const pinWrong = pinWasRefused(err);
    if (pinWrong) session.dropRefusedPin(worldId);
    else if (e.status === 401) session.forgetKey(worldId);
    if (overtaken()) return;
    if (err instanceof SignedOutElsewhere) {
      elsewhereView(root, '');
      return;
    }
    clear(root, h('div', { class: 'center' }, h('div', { class: 'land' },
      h('p', { class: 'problem' }, pinWrong
        ? 'Your PIN did not match, so this browser no longer keeps it. Open the room again and type it there.'
        : problemLine(err, 'opening the room', 'read')),
      h('div', { class: 'btns' }, h('button', { class: 'btn std', type: 'button', onclick: () => { location.hash = '#/'; } }, 'Your worlds')))));
  }
}

window.addEventListener('hashchange', () => { void route(); });
// A page brought back by Back (from onlyworlds.com, or past a sign-in) loads again: its session was
// read once, before the sign-in (the sign-in gate's G5).
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
watchPresses();
void route();
