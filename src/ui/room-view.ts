/**
 * The room page: the room alone in the main column (the team chat, or one seat's room), and a panel beside it as tabs
 * (Crew, Work, Designs, Changes, Board, and Specs while a workshop runs or in a workshop world); on a phone, one at a
 * time. The composer, the forms and the tabs are built once and never redrawn, so a feed tick never eats what someone
 * is typing or pressing. The room's head, the crew list, an open element's card and the panel's lists are rebuilt
 * only when what they show moved, their open state kept apart, so a tick never eats a fold, an open card or focus.
 */

import { PHASES, KINDS, BOARD_COLOURS, OWNER, storyStart, saidIn, consequenceLine, maySetDone, answeredWord, readLines, WORK_STATE_WORD, workStateKey, workStateLine, workOffers, isWorkItemPair, isReport, lineName, type Switches, type Kind, type BoardColour, type Line, type ReportPart, type KeeperPart, type AnchorLink, type DesignPart, type El, designLink } from '../parlor/shapes';
import { roomSeat, seatRoom, thread, threadsByRoot, heldWork, workLineOf, shownWorkLine, designFolds, bySize, firstLine, seatsByKey, isHiddenPart, hiddenAnswerNote, type Crew, type CrewSeat, type Threaded, type WorkLine } from '../parlor/crew';
import { kindWord, type CardGroup, type CardModel } from '../parlor/element-card';
import { closeMovesFocus, escapeClosesCard, focusAfterRedraw, foldStays, linkNote, linkPresses, markLines, moreQuestions, questionHref, questionWords, GROUP_TRIMMED, MARK_WORDS, QUESTIONS_SHOWN, SHOW_ALL, SHOW_LESS, cardWords } from './card-rules';
import { newestNote } from '../parlor/team';
import { seatBody, kindBody, chatBody, tabIcon, chevron, linkGraph, kindGroup, fitPicture } from './bodies';
import { isAfter } from '../parlor/when';
import { CompletionFailed, DoneFailed, DoneNoReport, ItemMoved, KeeperOnly, ReportMoved, problemLine, type Room } from '../parlor/room';
import { doorLine } from '../parlor/roster';
import { releasedHash, releasesAddress, workArrival, WORK_NOT_HERE, WORK_READ_ONLY, type WorkArrival } from '../parlor/address';
import { h, clear, notice as pageNotice, hhmm } from './dom';
import { session } from '../parlor/session';
import { elsewhereView } from './doors';
import { WAYMARK_SETTLED, elementView, focusWaymark, markSet, waymarkFocusIn, waymarkPlan, waymarkSlot, waymarkOpenIn } from './waymark';
import { afterPress } from './press';
import { firstWords, markdown, type MdDoor } from './md';
import { OwNetworkError, fieldLabel, fileKindOf, isOpenWork, readOwHref, type OwWorldFileRow } from '@onlyworlds/sdk';
import { ACCEPT as FILES_ACCEPT, MAX_PICKS, adderOf, pickRefusal, progressWords, sizeWords, type Pending } from '../parlor/files';

/** A press refused before anything was sent, in the person's words. */
class Refused extends Error {}

export interface SignedInAs {
  /** The account's name; empty when keel named none. */
  name: string;
  signOut: () => void;
}

/**
 * `signedInAs`: the room was reached by a sign-in just now, so it names the account (the sign-in gate's G2).
 * `arriveAt`: the work item a work item's address names (`#/w/<world>/work/<id>`): the room opens at it.
 */
/**
 * A line typed before the PIN was kept, or before a write found the sign-in moved, carried across the reload (this tab
 * only). Kept under the world and the seat that typed it (`room.meBy`): it comes back only to that seat's room, never
 * into another account's box one Enter from going out under its name.
 */
const DRAFT = 'parlor.draft.';
function keepDraft(worldId: string, who: string, typed: string): void {
  try { if (typed.trim()) sessionStorage.setItem(`${DRAFT}${worldId}.${who}`, typed); } catch { /* no storage: the line stays unsent */ }
}
function takeDraft(worldId: string, who: string): string | null {
  try {
    const t = sessionStorage.getItem(`${DRAFT}${worldId}.${who}`);
    sessionStorage.removeItem(`${DRAFT}${worldId}.${who}`);
    return t;
  } catch {
    return null;
  }
}

export function roomView(root: HTMLElement, room: Room, onLeave: () => void, signedInAs?: SignedInAs, arriveAt: string | null = null): () => void {
  const top = h('header', { class: 'top' });
  const whoLine = signedInAs
    ? h('p', { class: 'sys', 'data-part': 'signed-in-as' },
      signedInAs.name ? `Signed in as ${signedInAs.name}. ` : 'Signed in with the account on onlyworlds.com in this browser. ',
      h('button', { class: 'btn quiet', type: 'button', onclick: signedInAs.signOut }, 'Not you? Sign out'))
    : null;
  const lines = h('div', { class: 'lines', 'aria-live': 'polite' });
  const roomHead = h('div');
  const nameCard = nameForm();
  const pinCard = pinForm();
  const host = h('div');
  const work = h('div');
  let picks: string[] = [];
  let picksFor: string | null = null;
  let specOpen = false;
  let boardOpen = false;
  // The panel opens on the crew; a tab that goes (Specs when a workshop ends, Designs when none is left) falls back to it.
  type PanelTab = 'crew' | 'work' | 'changes' | 'specs' | 'board' | 'designs';
  let workTab: PanelTab = 'crew';
  // What the room shows: the team chat, or one seat's room by its roster key.
  let space = 'team';
  // Run a workshop pressed in this browser: the host panel shows until End the workshop (a team world only).
  let hostOpen = false;
  // The crew's folds (Beasts, People, a person's AIs), kept per world in this browser: a convenience, nothing breaks without it.
  const foldKey = `parlor.folds.${room.world.id}`;
  const shut = new Set<string>();
  try { for (const k of JSON.parse(localStorage.getItem(foldKey) ?? '[]') as unknown[]) if (typeof k === 'string') shut.add(k); } catch { /* none kept */ }
  const keepFolds = (): void => { try { localStorage.setItem(foldKey, JSON.stringify([...shut])); } catch { /* private window */ } };
  // The designs unfolded in Designs, for this visit.
  const openDesigns = new Set<string>();
  // The element whose card is open over the room, and the link groups its card lists open (by the group's key).
  let cardId: string | null = null;
  // The card opened by Rules: the charter, read whole, through its own door (a reading aid is no card of the room's).
  let cardRules = false;
  // The card's words unfolded (Show all): kept across a redraw, let go on a step.
  let cardMore = false;
  // The `data-focus` of what opened the card, and whether it sat in the panel: a close gives focus back there.
  let cardOpener: string | null = null;
  let cardOpenerInPanel = false;
  // A close that took focus from the card or its opener: focus is given back once the draw is done.
  let focusOwed = false;
  const cardFields = new Set<string>();
  // The crew as this draw read it, once per draw.
  let crewNow: Crew = { beasts: [], people: [] };
  let seatsNow = new Map<string, CrewSeat>();
  // What changed since this browser last opened the room (a per-viewer convenience; nothing breaks without it).
  const seenKey = `parlor.seen.${room.world.id}`;
  let seenBefore = '';
  try { seenBefore = localStorage.getItem(seenKey) ?? ''; localStorage.setItem(seenKey, new Date().toISOString()); } catch { /* private window */ }
  let workOpen = false;
  // What the composer answers, as the one link field the line writes (a design part by objects or constructs).
  // `line`: a Reply to a line in the room (its parent_narrative), the one answer a seat's room takes.
  let replyTo: { id: string; title: string; link: AnchorLink; line?: boolean } | null = null;
  const isDesignReply = (r: typeof replyTo): boolean => r?.link === 'objects' || r?.link === 'constructs';
  const DESIGN_GONE = 'That design is no longer open here: your text is kept.';
  /**
   * A design reply read again from the room (the contract gate's M2): its title the part's name now; when the id is no
   * longer a design part this reader sees, the reply clears and says so. True when the reply still stands.
   */
  function rereadDesignReply(parts: ReadonlyArray<DesignPart> = room.designs()): boolean {
    if (!replyTo || !isDesignReply(replyTo)) return true;
    const part = parts.find(p => p.id === replyTo!.id);
    // While a line is on its way the reply stays: a retry of a lost answer must send the same body under the same key
    // (gate 2's N1); the next draw after the send reads it again.
    if (!part && sending) return true;
    if (!part) { replyTo = null; drawReply(); notice(DESIGN_GONE, true); return false; }
    // The title set in place, so the reply a send captured is still this one when its line lands (the gate's S2).
    if (part.title !== replyTo.title) { replyTo.title = part.title; drawReply(); }
    return true;
  }
  /** The design parts as this draw read them, once per draw (the gate's S1); a press reads its own. */
  let partsNow: DesignPart[] = [];
  let stickToEnd = true;
  // The report whose whole story is open over the room (`<id>:<state>`), as its own card with its own scroll, so the
  // room's lines never move apart: kept across redraws, forgotten with the room.
  let reportOpen: string | null = null;
  // A work item's address: the room lands on the Work tab with that item's card in view, and its Answer open where this
  // seat may answer it, once the room's read is whole. The address stays in the bar while that card is the one in view,
  // so a reload reopens it; the room's own address comes back when the person moves (another tab, another room, the
  // answer let go, sent or swapped for another).
  let addressed: string | null = arriveAt;
  let landed = false;
  let answeredHere = false;
  // Set when the room is left: a late callback of this room (a send that lands after the tab moved on) changes nothing.
  let gone = false;
  // Once the room has given way to Reload (the sign-in moved), a press's late refusal says nothing over that page. After an
  // ordinary leave it still speaks: a line that failed after the person left is told, its only sign.
  let movedAway = false;
  const notice = (text: string, bad = false): void => { if (!movedAway) pageNotice(text, bad); };
  function leaveAddress(): void {
    if (gone || !addressed) return;
    const was = addressed;
    addressed = null;
    answeredHere = false;
    // Replaced, never pushed, and replaceState fires no hashchange, so the room is not opened again (main.ts). Only while
    // the bar still names this room's item: a newer arrival in the same tab keeps its own address.
    const next = releasedHash(location.hash, room.world.id, was, gone);
    if (next) history.replaceState(history.state, '', next);
    // The card loses its mark on the next draw, after whatever press moved the person has drawn.
    queueMicrotask(redraw);
  }

  // -------------------------------------------------- the composer (built once)
  const text = h('textarea', { rows: 1, 'aria-label': 'Write a line', placeholder: 'Write a line' });
  // A line typed before the PIN was kept comes back into a room that writes, said once; a room that reads
  // only leaves it waiting in this tab for an open that writes.
  if (room.canWrite) {
    const back = takeDraft(room.world.id, room.meBy);
    if (back) {
      text.value = back;
      notice('Your line is back in the box. Its files did not come along, and it goes to the room on screen: check where it goes before you send.');
    }
  }
  // A write refused because this tab's sign-in moved (signed out in another tab, or another account there): the room
  // sends nothing more, so it gives way to the reload that shows who is signed in now, its typed line kept for it.
  room.onMoved = (cause) => {
    if (gone) return;
    movedAway = true;
    const typed = text.value.trim() !== '';
    keepDraft(room.world.id, room.meBy, text.value);
    const kept = !typed ? ''
      : reporting ? ' Your report\'s words are kept for your own seat as a plain line; its other parts and files are not.'
      : ' Your line is kept for your own seat, without its files.';
    // A return to the tab pressed nothing: only a refused write says nothing was changed.
    const lead = (cause === 'write' ? 'Nothing was changed.' + kept : kept.trim());
    // The page gives way even if a part of leaving fails: never a room left on screen that refuses every press.
    try { leave(); } finally { elsewhereView(root, lead ? `${lead} ` : ''); }
  };
  const sendBtn = h('button', { class: 'btn std', type: 'submit' }, 'Send');
  // Files picked for the next line: shown as chips until Send, then they go with the line.
  let picked: File[] = [];
  const fileInput = h('input', { type: 'file', multiple: true, accept: FILES_ACCEPT, hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
  const attachBtn = h('button', { class: 'btn quiet', type: 'button', 'data-part': 'attach', onclick: () => fileInput.click() }, 'Attach');
  const chips = h('div', { class: 'send-files', hidden: true });
  // Handing in a report (schema-dist profiles/report.md, step 1): the same composer, its Send a Hand in.
  let reporting = false;
  const reportBtn = h('button', { class: 'btn quiet', type: 'button', 'data-part': 'report', 'aria-pressed': 'false', onclick: () => {
    reporting = !reporting;
    // A report hangs under a report (a thread), never under a plain line: a Reply to a plain line is let go, saying so.
    if (reporting && replyTo?.line && !replyIsReport(replyTo.id)) {
      replyTo = null;
      notice('A report does not hang under a plain line: the reply was let go, your text is kept.');
    }
    // A seat's room takes plain lines: a report goes to the team chat, and the composer moves there, saying so.
    if (reporting && space !== 'team') toTeamChat('A report goes to the team chat: the composer moved there.');
    drawReportMode();
    drawReply();
    text.focus();
  } }, 'Report');
  const MEMBER_NOTE = 'Handing in a report: your text is kept whole as you wrote it, and a host completes it. Enter starts a new line; press Hand in to send.';
  const KEEPER_NOTE = 'You keep this world, so your report is completed as you hand it in: write In short and What changed here, and what you did in the box below. Enter starts a new line; press Hand in to send.';
  const reportNote = h('p', { class: 'sys', 'data-part': 'report-note', hidden: true }, MEMBER_NOTE);
  // On a work item: whether the report answers it (the profile's x_report_answers), or only touches it.
  const finishBox = h('input', { type: 'checkbox', id: 'report-finishes', 'data-part': 'report-finishes' });
  finishBox.checked = false;
  const finishLabel = h('label', { class: 'finishes', for: 'report-finishes' }, finishBox, ' This report is the work the item asked for');
  // The keeper's part (the report profile, "The keeper's own session"): built once, outside the form, so neither a
  // redraw nor an Enter in it (a phone's Go) sends anything. Shown only to a keeper with Report on.
  const kShort = h('textarea', { id: 'report-short', class: 'field', rows: 2, 'data-part': 'report-short' });
  const kChanges = h('textarea', { id: 'report-changes-in', class: 'field', rows: 3, 'data-part': 'report-changes-in',
    placeholder: 'One line per change. Leave it empty when nothing changed.' });
  const kFind = h('input', { id: 'report-touch', type: 'search', autocomplete: 'off', placeholder: 'Type a name from the world' });
  const kFound = h('ul', { class: 'found' });
  const kPicked = h('div', { class: 'picked' });
  let kPicks: { type: string; id: string; name: string }[] = [];
  const kTypeWord = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  function drawKPicked(): void {
    clear(kPicked, kPicks.map(p => h('span', { class: 'chip el' }, `${p.name} · ${kTypeWord(p.type)} `,
      h('button', { class: 'act', type: 'button', 'aria-label': `Remove ${p.name}`, onclick: () => { kPicks = kPicks.filter(x => x.id !== p.id); drawKPicked(); } }, '×'))));
  }
  function drawKFound(): void {
    const hits = room.reportPickable(kFind.value, new Set(kPicks.map(p => p.id)));
    clear(kFound, hits.map(x => h('li', null, h('button', { type: 'button', onclick: () => {
      kPicks = [...kPicks, x];
      kFind.value = '';
      drawKFound();
      drawKPicked();
      kFind.focus();
    } }, `${x.name} · ${kTypeWord(x.type)}`))));
  }
  kFind.addEventListener('input', drawKFound);
  for (const field of [kShort, kChanges, kFind]) {
    field.addEventListener('keydown', (ev: Event) => {
      const e = ev as KeyboardEvent;
      // Ctrl or Cmd with Enter hands it in, as in the story's box; a bare Enter in the search box picks nothing and sends nothing.
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send.requestSubmit(); }
      else if (e.key === 'Enter' && field === kFind) e.preventDefault();
    });
  }
  const keeperPart = h('div', { class: 'keeper-part', 'data-part': 'keeper-part', hidden: true },
    h('label', { for: 'report-short' }, 'In short'), kShort,
    h('label', { for: 'report-changes-in' }, 'What changed'), kChanges,
    h('label', { for: 'report-touch' }, 'What it touched (optional)'), kFind, kFound, kPicked,
    h('p', { class: 'sys' }, 'A map, a pin, a marker or a story has no link here: name it by its address in What changed, or in In short when you only read it.'));
  const keeperTyped = (): boolean => !!(kShort.value.trim() || kChanges.value.trim() || kPicks.length);
  // The work items this composer set done whose report is not made yet (a create that failed after the done): a
  // changed draft still says it set them done, since it did.
  const doneByMe = new Set<string>();
  /** Whether a keeper's report on this work item sets it done: open or taken and not proposed, or done by this composer. */
  function setsDoneOn(id: string | null): { id: string; title: string; el: unknown } | null {
    const item = id ? room.work().find(w => w.id === id) ?? null : null;
    return item && (maySetDone(item.el) || (doneByMe.has(item.id) && item.state === 'done')) ? item : null;
  }
  function drawFinishLabel(): void {
    const sets = room.isKeeper && replyTo?.link === 'relations' && !!setsDoneOn(replyTo.id);
    const box = sets ? ' This report is the work the item asked for: the item is set done' : ' This report is the work the item asked for';
    if (finishLabel.lastChild?.textContent !== box) finishLabel.replaceChildren(finishBox, box);
  }
  function drawReportMode(): void {
    const mine = !!room.myCharacter();
    // A Character gone mid-draft turns the whole composer back, the reply bar's Report on and its box with it.
    if (!mine && reporting) { reporting = false; drawReply(); }
    reportBtn.disabled = !mine;
    reportBtn.title = mine ? '' : 'Save your name first: a report is handed in as your own Character.';
    reportBtn.setAttribute('aria-pressed', String(reporting));
    reportNote.hidden = !reporting;
    const keeper = room.isKeeper;
    const note = keeper ? KEEPER_NOTE : MEMBER_NOTE;
    if (reportNote.textContent !== note) reportNote.textContent = note;
    keeperPart.hidden = !(reporting && keeper);
    drawFinishLabel();
    const label = reporting ? 'Hand in' : 'Send';
    if (sendBtn.textContent !== label) sendBtn.textContent = label;
    const seatName = space === 'team' ? null : seatsNow.get(space)?.name ?? null;
    const hint = reporting ? 'Write your report' : seatName ? `Write to ${seatName} (everyone can read it)` : 'Write a line';
    if (text.placeholder !== hint) { text.placeholder = hint; text.setAttribute('aria-label', hint); }
    const rows = reporting ? 4 : 1;
    if (text.rows !== rows) { text.rows = rows; text.style.height = 'auto'; }
  }
  function pick(files: Iterable<File>): void {
    const refused: string[] = [];
    for (const f of files) {
      const why = pickRefusal(f);
      if (why) { refused.push(why); continue; }
      if (picked.length >= MAX_PICKS) { refused.push(`At most ${MAX_PICKS} files on one line.`); break; }
      picked.push(f);
    }
    if (refused.length) notice(refused.join(' '), true);
    drawChips();
  }
  function drawChips(): void {
    chips.hidden = picked.length === 0;
    clear(chips, picked.map((f, i) => h('span', { class: 'chip file-chip' }, `${f.name} · ${sizeWords(f.size)} `,
      h('button', { class: 'act', type: 'button', 'aria-label': `Drop ${f.name}`, onclick: () => { picked.splice(i, 1); drawChips(); } }, '×'))),
      picked.some(f => fileKindOf(f.name) === 'jpg')
        ? h('p', { class: 'sys' }, 'A photo from a phone can carry where it was taken: everyone in this room gets the file as it is.')
        : null);
  }
  fileInput.addEventListener('change', () => { pick(Array.from(fileInput.files ?? [])); fileInput.value = ''; });
  // A pasted picture (a screenshot) is picked like an attached one.
  text.addEventListener('paste', e => {
    if (e.clipboardData?.types.includes('text/plain')) return;
    const files = Array.from(e.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    const at = new Date();
    const stamp = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}-${String(at.getHours()).padStart(2, '0')}${String(at.getMinutes()).padStart(2, '0')}${String(at.getSeconds()).padStart(2, '0')}`;
    pick(files.map((f, i) => {
      const ext = f.type === 'image/jpeg' ? 'jpg' : f.type.slice(6);
      return new File([f], `pasted-${stamp}${files.length > 1 ? `-${i + 1}` : ''}.${ext}`, { type: f.type });
    }));
  });
  // A picture full size, in the page (no new tab: a popup blocker, a phone's browser and the page's own
  // policy all let an in-page view through). Escape or a click closes it.
  const viewerImg = h('img', { class: 'viewer-img', alt: '' });
  const viewer = h('dialog', { class: 'viewer', 'aria-label': 'Picture' }, viewerImg,
    h('button', { class: 'btn quiet', type: 'button', onclick: () => viewer.close() }, 'Close'));
  viewer.addEventListener('click', e => { if (e.target === viewer || e.target === viewerImg) viewer.close(); });
  viewer.addEventListener('close', () => { viewerImg.removeAttribute('src'); });

  // A file still on its way is lost if the page goes: the browser asks first.
  const onLeavePage = (e: BeforeUnloadEvent): void => { if (room.files.sending) e.preventDefault(); };
  window.addEventListener('beforeunload', onLeavePage);

  // One Send at a time: Enter twice (requestSubmit ignores a disabled button) makes one line, never two (I2).
  let sending = false;
  // One body and one key per draft (everything the press read: its text, what it answers, the box, whether it is a
  // keeper's and the keeper's part): a retry of the same draft sends the same body under the same key, its day and
  // name included, so keel replays its first answer and a report is never handed in twice. A changed draft is a new
  // report, a new body and a new key.
  let draft: { sig: string; key: string; body: Record<string, unknown>; setsDone: string | null } | null = null;
  // Set once a seat that no longer keeps the world was told its keeper part would not go: the next press sends without it.
  let dropKeeperPart = false;
  const send = h('form', {
    class: 'send',
    onsubmit: async (e: Event) => {
      e.preventDefault();
      if (sending) return;
      const typed = text.value;
      const t = typed.trim();
      const files = picked;
      // What this press sends is read now: a toggle, a box or a reply changed during the send changes nothing it sends.
      const asReport = reporting;
      const answers = finishBox.checked;
      const kTyped = { short: kShort.value, changes: kChanges.value, picks: kPicks };
      if (asReport && !t) { notice('A report needs your text. Files alone go on a line.', true); return; }
      if (!t && !files.length) return;
      // A design that went since Answer was pressed sends nothing (the contract gate's M2).
      if (!rereadDesignReply()) return;
      // In a seat's room the line is addressed to the seat's Character; a seat whose room went sends nothing.
      const inSeat = space !== 'team';
      const to = inSeat && room.teamWorld ? seatsNow.get(space)?.character ?? null : null;
      if (inSeat && (!to || asReport)) {
        toTeamChat(asReport ? 'A report goes to the team chat: the composer moved there.' : 'That room is no longer there: your text is kept. You are in the team chat.');
        return;
      }
      // A report never hangs under a plain line (only under a report, the thread): such a reply is let go first.
      if (asReport && replyTo?.line && !replyIsReport(replyTo.id)) {
        replyTo = null;
        drawReply();
        notice('A report does not hang under a plain line: the reply was let go, your text is kept. Hand in again.', true);
        return;
      }
      const answering = replyTo;
      sending = true;
      sendBtn.disabled = true;
      // The chips go at once: what they held now belongs to this line, and the next line starts empty.
      picked = [];
      drawChips();
      // Where a failure came from: before anything was sent (the role's read, a refusal), or the write itself.
      let sent = false;
      try {
        if (asReport) {
          // Who I am here decides what the report is: read from the server at the press.
          await room.readRole();
          const keeper = room.isKeeper;
          if (keeper) dropKeeperPart = false;
          drawReportMode();
          if (!keeper && keeperTyped() && !dropKeeperPart) { dropKeeperPart = true; throw new Refused('You no longer keep this world, so a report from you goes in as handed in: your short part and what changed would not be sent. Hand in again to send it that way.'); }
          if (keeper && !kTyped.short.trim()) throw new Refused('A report you complete needs its short part: write it under In short.');
          const item = keeper && answers && answering?.link === 'relations' ? setsDoneOn(answering.id) : null;
          const setsDone = item?.id ?? null;
          // A report on a design names the part in its own field and hangs on no sitting (the report profile's fourth
          // anchor, ruled 2026-11-18): in `on`, so a changed design is a new draft, a new body and a new key.
          const on = {
            parent: answering?.link === 'parent_narrative' ? answering.id : null,
            item: answering?.link === 'relations' ? answering.id : null,
            part: answering && isDesignReply(answering) ? { link: answering.link, id: answering.id } : null,
            answers,
          };
          // Not the item's state: once a first press set it done, the retry must still send that press's body and key.
          const sig = JSON.stringify([t, on, keeper, keeper ? [kTyped.short, kTyped.changes, kTyped.picks.map(p => p.id)] : null]);
          if (!draft || draft.sig !== sig) {
            const keeperPart: KeeperPart | null = keeper
              ? { description: kTyped.short.trim(), changes: kTyped.changes, touched: kTyped.picks, done: item ? { id: item.id, title: item.title } : null }
              : null;
            const body = room.reportBody(t, on, keeperPart);
            if (!body) throw new Refused('Save your name first: a report is handed in as your own Character.');
            draft = { sig, key: crypto.randomUUID(), body, setsDone };
          }
          sent = true;
          await room.handIn(draft.body, draft.key, files, draft.setsDone, !!draft.setsDone && doneByMe.has(draft.setsDone));
        } else {
          sent = true;
          await room.post(t, answering ? { link: answering.link, id: answering.id } : null, files, to);
        }
        if (text.value === typed) { text.value = ''; text.style.height = 'auto'; }
        if (replyTo === answering) { replyTo = null; drawReply(); }
        if (asReport) {
          if (draft?.setsDone) doneByMe.delete(draft.setsDone);
          draft = null;
          dropKeeperPart = false;
          if (kShort.value === kTyped.short) kShort.value = '';
          if (kChanges.value === kTyped.changes) kChanges.value = '';
          if (kPicks === kTyped.picks) { kPicks = []; drawKPicked(); }
          kFind.value = '';
          clear(kFound);
        }
        if (asReport && reporting) { reporting = false; finishBox.checked = false; drawReportMode(); drawReply(); }
        stickToEnd = true;
      } catch (err) {
        // Nothing was made: the files come back to the composer, and the toggle and the box stay as they were.
        picked = [...files, ...picked].slice(0, MAX_PICKS);
        drawChips();
        // A body built for a state that moved is built again on the next press.
        if (err instanceof KeeperOnly) { dropKeeperPart = true; draft = null; }
        if (err instanceof ItemMoved) draft = null;
        if (err instanceof DoneNoReport) doneByMe.add(err.item.id);
        // A lost answer to the done may still have set it: the next press may say this composer set it.
        if (err instanceof DoneFailed && err.failure instanceof OwNetworkError && draft?.setsDone) doneByMe.add(draft.setsDone);
        const failure = err instanceof DoneNoReport ? err.failure : err;
        // A lost answer may still have made the report: the same draft, pressed again, sends the same body under the
        // same key, so keel answers with the report it made and never makes a second one.
        const lost = asReport && sent && failure instanceof OwNetworkError
          ? 'OnlyWorlds could not be reached while handing in your report. It may already be in: press Hand in again with nothing changed, and it is never made twice.'
          : problemLine(failure, asReport ? 'handing in your report' : 'sending your line');
        notice(err instanceof Refused ? err.message
          : err instanceof KeeperOnly ? 'You no longer keep this world, so this report was not sent. Hand in again to send it as handed in.'
          : err instanceof ItemMoved ? 'The work item changed since you opened it, or it is gone. Nothing was handed in; hand in again, and the report says only what is true now.'
          : err instanceof DoneNoReport ? `The work item ${err.item.title.trim() || 'Untitled'} is set done, and your report is not in yet. ${lost}`
          : err instanceof DoneFailed ? `The work item could not be set done, so nothing was handed in. ${problemLine(err.failure, 'setting the work item done')} To hand the report in without setting the item done, untick the box.`
          : lost, true);
      } finally {
        sending = false;
        sendBtn.disabled = false;
        text.focus();
      }
    },
  }, text, attachBtn, reportBtn, sendBtn, fileInput);
  text.addEventListener('keydown', e => {
    // A report is long text: Enter starts a new line there, and Ctrl or Cmd with Enter hands it in.
    if (e.key === 'Enter' && !e.shiftKey && (!reporting || e.ctrlKey || e.metaKey)) { e.preventDefault(); send.requestSubmit(); }
  });
  text.addEventListener('input', () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight}px`; });
  lines.addEventListener('scroll', () => { stickToEnd = lines.scrollTop + lines.clientHeight >= lines.scrollHeight - 24; });

  // Answering a board entry: the composer says so until the line is sent or the answer dropped.
  // It is drawn plainly where the composer is, and shown at once: a press far off in the panel is answered here.
  const replyBar = h('div', { class: 'reply', 'data-part': 'reply-bar', hidden: true });
  // The box answers one work item: answering another (or none) starts it unticked again.
  let finishFor: string | null = null;
  function drawReply(): void {
    // An answer to anything but the address's item, or the answer the address opened let go or sent: the person moved on.
    if (releasesAddress(addressed, replyTo, answeredHere)) leaveAddress();
    const answeringId = replyTo?.id ?? null;
    const fresh = answeringId !== finishFor;
    if (fresh) { finishBox.checked = false; finishFor = answeringId; }
    replyBar.hidden = !replyTo;
    // The Designs list says which part the composer answers: its Answer reads Answering while it does.
    drawDesigns();
    if (!replyTo) { clear(replyBar); return; }
    drawFinishLabel();
    // A new answer lights the bar for a moment, so the press reads where it lands.
    if (fresh) { replyBar.classList.remove('flash'); void replyBar.offsetWidth; replyBar.classList.add('flash'); }
    clear(replyBar, h('span', null, `${reporting ? 'Report on' : replyTo.line ? 'Replying to' : 'Answering'}: `, h('strong', null, replyTo.title)),
      reporting && replyTo.link === 'relations' ? finishLabel : null,
      h('button', { class: 'btn quiet', type: 'button', onclick: () => { replyTo = null; drawReply(); } }, 'Not now'));
  }

  // -------------------------------------------------- completing a report (the report profile's step 2; built once)
  // Its own card, fields and button, apart from the composer: nothing typed here is the composer's, and Enter here
  // sends nothing. The change_seq of the report as the keeper opened it is kept, so a member's edit since refuses.
  let completing: { id: string; title: string; seq: number | null } | null = null;
  // The report the fields were last filled for: Not now, then Complete on the same report, keeps what was typed.
  let lastOpened: string | null = null;
  // Whether the card shows the set-done box: a box not shown sets nothing.
  let cSetShown = false;
  // Reports whose last press may have landed with its answer lost; and the one already said to be completed.
  const mayHaveLanded = new Set<string>();
  let saidCompleted: string | null = null;
  let completeBusy = false;
  // Per report: the work items this card set done whose completion did not land yet (the next press says them).
  const completeDone = new Map<string, Set<string>>();
  const cTitle = h('h3');
  const cStory = h('div', { class: 'txt complete-story', 'data-part': 'complete-story' });
  const cShort = h('textarea', { id: 'complete-short', class: 'field', rows: 2, 'data-part': 'complete-short' });
  const cChanges = h('textarea', { id: 'complete-changes', class: 'field', rows: 3, 'data-part': 'complete-changes',
    placeholder: 'One line per change. Leave it empty when nothing changed.' });
  const cFind = h('input', { id: 'complete-touch', type: 'search', autocomplete: 'off', placeholder: 'Type a name from the world' });
  const cFound = h('ul', { class: 'found' });
  const cPicked = h('div', { class: 'picked' });
  let cPicks: { type: string; id: string; name: string }[] = [];
  const cItems = h('div', { class: 'm', 'data-part': 'complete-items' });
  const cSetDone = h('input', { type: 'checkbox', id: 'complete-setdone', 'data-part': 'complete-setdone' });
  const cSetDoneLabel = h('label', { class: 'finishes', for: 'complete-setdone' }, cSetDone, ' The work is there: set them done');
  const cBtn = h('button', { class: 'btn entry', type: 'button', 'data-part': 'complete-go' }, 'Complete');
  function drawCPicked(): void {
    clear(cPicked, cPicks.map(p => h('span', { class: 'chip el' }, `${p.name} · ${kTypeWord(p.type)} `,
      h('button', { class: 'act', type: 'button', 'aria-label': `Remove ${p.name}`, onclick: () => { cPicks = cPicks.filter(x => x.id !== p.id); drawCPicked(); } }, '×'))));
  }
  cFind.addEventListener('input', () => {
    const hits = room.reportPickable(cFind.value, new Set(cPicks.map(p => p.id)));
    clear(cFound, hits.map(x => h('li', null, h('button', { type: 'button', onclick: () => {
      cPicks = [...cPicks, x];
      cFind.value = '';
      clear(cFound);
      drawCPicked();
      cFind.focus();
    } }, `${x.name} · ${kTypeWord(x.type)}`))));
  });
  for (const field of [cShort, cChanges, cFind]) {
    field.addEventListener('keydown', (ev: Event) => {
      const e = ev as KeyboardEvent;
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void completeNow(); }
      else if (e.key === 'Enter' && field === cFind) e.preventDefault();
    });
  }
  const completeCard = h('div', { class: 'card complete', 'data-part': 'complete', hidden: true },
    cTitle,
    h('p', { class: 'sys' }, 'Completing a report: make the changes it calls for first, then write In short and What changed. The reporter\'s text stays as handed in.'),
    h('details', null, h('summary', null, 'The report as handed in'), cStory),
    h('label', { for: 'complete-short' }, 'In short'), cShort,
    h('label', { for: 'complete-changes' }, 'What changed'), cChanges,
    h('label', { for: 'complete-touch' }, 'What it touched (optional)'), cFind, cFound, cPicked,
    cItems,
    h('div', { class: 'btns' }, cBtn, h('button', { class: 'btn quiet', type: 'button', onclick: () => closeComplete() }, 'Not now')));
  cBtn.addEventListener('click', () => { void completeNow(); });
  function closeComplete(): void {
    completing = null;
    completeCard.hidden = true;
  }
  /** Open the card on a handed-in report; a report already open keeps what was typed for it. */
  function openComplete(l: Line, r: ReportPart): void {
    // A press under way keeps the card on its report: what it typed stays until the press settles.
    if (completeBusy) return;
    if (lastOpened !== l.id) {
      lastOpened = l.id;
      cShort.value = r.description;
      cChanges.value = r.consequences.join('\n');
      cPicks = [];
      drawCPicked();
      cFind.value = '';
      clear(cFound);
      cSetDone.checked = true;
    }
    completing = { id: l.id, title: r.title || 'Untitled', seq: typeof l.el.change_seq === 'number' ? l.el.change_seq : null };
    cTitle.textContent = `Completing: ${completing.title}`;
    cStory.textContent = l.text;
    completeCard.hidden = false;
    drawComplete();
    completeCard.scrollIntoView({ block: 'nearest' });
    cShort.focus();
  }
  /** On each draw: the work items the report answers, and the card closed when the report is no longer handed in. */
  function drawComplete(): void {
    if (!completing) return;
    const id = completing.id;
    const l = readLines(room.els.values()).find(x => x.id === id);
    if (!room.isKeeper || !l?.report || l.report.state !== 'handed in' || l.report.proposed) {
      if (!completeBusy) {
        closeComplete();
        if (l?.report?.state === 'completed' && saidCompleted !== id) { saidCompleted = id; notice('That report is completed now.'); }
      }
      return;
    }
    // Every work item it answers, by its pair, room mark or not (the profile's reader reads one either way).
    const items = l.report.answers.map(x => room.els.get(x)).filter((el): el is NonNullable<typeof el> => !!el && isWorkItemPair(el));
    // Each item's state by the SDK's reader (the packet profile's rule 5): only open work, not proposed, is set done.
    const said = answeredWord;
    const settable = items.filter(el => maySetDone(el));
    const words = items.map(el => `${(el.name ?? '').toString().trim() || 'Untitled'} (${said(el)})`);
    cSetShown = settable.length > 0;
    const setWords = settable.length === 1 ? ' The work is there: set it done' : ' The work is there: set them done';
    if (cSetDoneLabel.lastChild?.textContent !== setWords) cSetDoneLabel.replaceChildren(cSetDone, setWords);
    clear(cItems, items.length ? [h('span', null, `It answers: ${words.join(', ')}.`), cSetShown ? cSetDoneLabel : null] : []);
  }
  async function completeNow(): Promise<void> {
    if (!completing || completeBusy) return;
    const target = completing;
    const typed = { short: cShort.value, changes: cChanges.value, picks: cPicks };
    completeBusy = true;
    cBtn.disabled = true;
    try {
      await room.readRole();
      if (!room.isKeeper) throw new Refused('You no longer keep this world, so you cannot complete a report.');
      if (!typed.short.trim()) throw new Refused('A completed report needs its short part: write it under In short.');
      const mine = completeDone.get(target.id) ?? new Set<string>();
      await room.complete(target.id, target.seq, { description: typed.short, changes: typed.changes, touched: typed.picks }, cSetShown && cSetDone.checked, mine, mayHaveLanded.has(target.id));
      completeDone.delete(target.id);
      mayHaveLanded.delete(target.id);
      saidCompleted = target.id;
      if (completing?.id === target.id) {
        if (cShort.value === typed.short) cShort.value = '';
        if (cChanges.value === typed.changes) cChanges.value = '';
        if (cPicks === typed.picks) { cPicks = []; drawCPicked(); }
        closeComplete();
      }
    } catch (err) {
      // Only the report's own PATCH with its answer lost may have landed; only a moved report forgets that.
      if (err instanceof CompletionFailed && err.atPatch && err.failure instanceof OwNetworkError) mayHaveLanded.add(target.id);
      else if (err instanceof ReportMoved && (err.why === 'changed' || err.why === 'gone')) mayHaveLanded.delete(target.id);
      if (err instanceof CompletionFailed && err.done.length) {
        const set = completeDone.get(target.id) ?? new Set<string>();
        for (const d of err.done) set.add(d.id);
        completeDone.set(target.id, set);
      }
      const failure = err instanceof CompletionFailed ? err.failure : err;
      const doneWords = err instanceof CompletionFailed && err.done.length
        ? `Set done: ${err.done.map(d => d.title.trim() || 'Untitled').join(', ')}. The report is not completed yet: press Complete again. ` : '';
      notice(err instanceof Refused ? err.message
        : err instanceof KeeperOnly ? 'You no longer keep this world, so you cannot complete a report.'
        : err instanceof ReportMoved ? {
          gone: 'That report is gone.',
          completed: 'That report is completed now.',
          changed: 'The report changed since you opened it. Read it again, then complete it: what you typed is kept.',
          hidden: 'That report is hidden. Unhide it first to complete it.',
        }[err.why]
        : `${doneWords}${problemLine(failure, 'completing the report')}`, true);
      if (err instanceof ReportMoved && err.why === 'changed' && completing?.id === target.id) {
        // Read again: the card takes the report as the server holds it now (the feed may be behind), keeping what
        // was typed; the next press completes that version.
        const f = err.fresh;
        if (f) { completing = { ...target, seq: typeof f.change_seq === 'number' ? f.change_seq : null }; cStory.textContent = typeof f.story === 'string' ? f.story : ''; }
      }
    } finally {
      completeBusy = false;
      cBtn.disabled = false;
      drawComplete();
    }
  }

  // -------------------------------------------------- my spec (built once)
  const specTitle = h('input', { id: 'spec-title', type: 'text', maxlength: 200 });
  const specText = h('textarea', { id: 'spec-text', class: 'field', rows: 6 });
  const kindRadios = KINDS.map(k => h('input', { type: 'radio', name: 'spec-kind', value: k, id: `kind-${k}`, required: true }));
  const kindPicked = (): Kind | null => (kindRadios.find(r => r.checked)?.value as Kind | undefined) ?? null;
  const specForm = h('form', {
    class: 'card',
    hidden: true,
    onsubmit: async (e: Event) => {
      e.preventDefault();
      const kind = kindPicked();
      if (!specTitle.value.trim() || (!kind && !mySpec())) return;
      try {
        await room.saveSpec(specTitle.value, specText.value, kind);
        specOpen = false;
        redraw();
      } catch (err) {
        notice(problemLine(err, 'saving your spec'), true);
      }
    },
  },
    h('label', { for: 'spec-title' }, 'What would you build? A tool, a feature, a modelling question or a world'), specTitle,
    h('fieldset', { class: 'picks' }, h('legend', null, 'It is'),
      KINDS.map((k, i) => h('label', { class: 'pick', for: `kind-${k}` }, kindRadios[i], k === 'Modelling' ? 'A modelling question' : `A ${k.toLowerCase()}`))),
    h('label', { for: 'spec-text' }, 'Say more'), specText,
    h('div', { class: 'btns' }, h('button', { class: 'btn entry', type: 'submit' }, 'Save your spec'),
      h('button', { class: 'btn quiet', type: 'button', onclick: () => { specOpen = false; draw(); } }, 'Cancel')),
  );
  const mySpec = () => room.specs().find(s => s.by === room.meBy) ?? null;

  // -------------------------------------------------- a board entry (built once)
  const COLOUR_WORD: Record<BoardColour, string> = { red: 'Red', orange: 'Orange', green: 'Green' };
  const COLOUR_HINT: Record<BoardColour, string> = { red: 'paused until they decide', orange: 'their input would help now', green: 'look whenever' };
  const boardTitle = h('input', { id: 'board-title', type: 'text', maxlength: 200 });
  const boardWho = h('select', { id: 'board-who' });
  const colourRadios = BOARD_COLOURS.map(c => h('input', { type: 'radio', name: 'board-colour', value: c, id: `colour-${c}`, required: true }));
  const boardText = h('textarea', { id: 'board-text', class: 'field', rows: 4 });
  const boardForm = h('form', {
    class: 'card',
    hidden: true,
    onsubmit: async (e: Event) => {
      e.preventDefault();
      const colour = colourRadios.find(r => r.checked)?.value as BoardColour | undefined;
      if (!boardTitle.value.trim() || !colour) return;
      try {
        await room.raise(boardTitle.value, boardText.value, colour, boardWho.value || null);
        boardOpen = false;
        redraw();
      } catch (err) {
        notice(problemLine(err, 'raising the entry'), true);
      }
    },
  },
    h('label', { for: 'board-title' }, 'What waits?'), boardTitle,
    h('label', { for: 'board-who' }, 'It waits on'), boardWho,
    h('fieldset', { class: 'picks' }, h('legend', null, 'How soon'),
      BOARD_COLOURS.map((c, i) => h('label', { class: 'pick', for: `colour-${c}` }, colourRadios[i], `${COLOUR_WORD[c]} · ${COLOUR_HINT[c]}`))),
    h('label', { for: 'board-text' }, 'What it needs to be decided'), boardText,
    h('div', { class: 'btns' }, h('button', { class: 'btn entry', type: 'submit' }, 'Put it on the board'),
      h('button', { class: 'btn quiet', type: 'button', onclick: () => { boardOpen = false; draw(); } }, 'Cancel')),
  );
  function openBoardForm(): void {
    boardOpen = true;
    boardTitle.value = '';
    boardText.value = '';
    for (const r of colourRadios) r.checked = false;
    clear(boardWho, h('option', { value: '' }, 'Anyone'), room.waitables().map(w => h('option', { value: w.character }, w.name)));
    draw();
    boardTitle.focus();
  }

  // -------------------------------------------------- a work item (built once)
  const workTitle = h('input', { id: 'work-title', type: 'text', maxlength: 200 });
  const workFor = h('select', { id: 'work-for' });
  const workText = h('textarea', { id: 'work-text', class: 'field', rows: 3 });
  const workFind = h('input', { id: 'work-find', type: 'search', autocomplete: 'off', placeholder: 'Type a name from the world' });
  const workFound = h('ul', { class: 'found' });
  const workPicked = h('div', { class: 'picked' });
  let picksAbout: { type: string; id: string; name: string }[] = [];
  /** A type in the world's own word when it has one (an element's supertype first), as the element's card says it. */
  const typeWord = (t: string, el?: El) => kindWord(room.names, t, el?.supertype);
  function drawPicked(): void {
    clear(workPicked, picksAbout.map(p => h('span', { class: 'chip el' }, `${p.name} · ${typeWord(p.type)} `,
      h('button', { class: 'act', type: 'button', 'aria-label': `Remove ${p.name}`, onclick: () => {
        picksAbout = picksAbout.filter(x => x.id !== p.id);
        drawPicked();
      } }, '×'))));
  }
  function drawFound(): void {
    const hits = room.pickable(workFind.value, new Set(picksAbout.map(p => p.id)));
    clear(workFound, hits.map(x => h('li', null, h('button', { type: 'button', onclick: () => {
      picksAbout = [...picksAbout, x];
      workFind.value = '';
      drawFound();
      drawPicked();
      workFind.focus();
    } }, `${x.name} · ${typeWord(x.type)}`))));
  }
  workFind.addEventListener('input', drawFound);
  const workForm = h('form', {
    class: 'card',
    hidden: true,
    onsubmit: async (e: Event) => {
      e.preventDefault();
      if (!workTitle.value.trim()) return;
      try {
        await room.makeWork(workTitle.value, workText.value, workFor.value || null, picksAbout);
        workOpen = false;
        redraw();
      } catch (err) {
        // A picked element deleted meanwhile is refused by keel: the form keeps what was typed.
        notice(problemLine(err, 'adding the work item'), true);
      }
    },
  },
    h('label', { for: 'work-title' }, 'What needs doing?'), workTitle,
    h('label', { for: 'work-for' }, 'For'), workFor,
    h('label', { for: 'work-text' }, 'Why'), workText,
    h('label', { for: 'work-find' }, 'What it is about'), workFind, workFound, workPicked,
    h('div', { class: 'btns' }, h('button', { class: 'btn entry', type: 'submit' }, 'Add the work item'),
      h('button', { class: 'btn quiet', type: 'button', onclick: () => { workOpen = false; draw(); } }, 'Cancel')),
  );
  function openWorkForm(): void {
    workOpen = true;
    workTitle.value = '';
    workText.value = '';
    workFind.value = '';
    picksAbout = [];
    drawFound();
    drawPicked();
    clear(workFor, h('option', { value: '' }, 'Anyone'), room.writers().map(w => h('option', { value: w.character }, w.name)));
    draw();
    workTitle.focus();
  }

  // -------------------------------------------------- the panel's tabs (built once)
  type Tab = PanelTab;
  const TAB_WORDS: Record<Tab, string> = { crew: 'Crew', work: 'Work', designs: 'Designs', changes: 'Changes', board: 'Board', specs: 'Specs' };
  // Each tab an icon and a short word; the word may drop at a narrow width, the tab's name stays for a screen reader.
  const tabBtn = (t: Tab) => h('button', { type: 'button', role: 'tab', 'aria-selected': 'false', 'aria-label': TAB_WORDS[t], 'data-tab': t, onclick: () => {
    workTab = t;
    if (t !== 'work') leaveAddress();
    draw();
  } },
    tabIcon(t), h('span', { class: 'tab-word', 'aria-hidden': 'true' }, TAB_WORDS[t]));
  const tabCrew = tabBtn('crew');
  const tabWorkItems = tabBtn('work');
  const tabDesigns = tabBtn('designs');
  const tabChanges = tabBtn('changes');
  const tabBoard = tabBtn('board');
  const tabSpecs = tabBtn('specs');
  const allTabs: Array<[Tab, HTMLButtonElement]> = [['crew', tabCrew], ['work', tabWorkItems], ['designs', tabDesigns], ['changes', tabChanges], ['board', tabBoard], ['specs', tabSpecs]];
  const workTabs = h('div', { class: 'wtabs', role: 'tablist', 'aria-label': 'Panel' }, allTabs.map(([, b]) => b));
  const board = h('div');
  const workList = h('div');
  const changeList = h('div');
  const designList = h('div', { hidden: true });
  const crewList = h('div', { class: 'crew', 'data-part': 'crew' });
  const workMarks = markSet(workList);
  const changeMarks = markSet(changeList);
  const designMarks = markSet(designList);

  // -------------------------------------------------- an element's card (one, over the room's right side)
  const elCard = h('aside', { class: 'elcard', 'data-part': 'element-card', hidden: true, 'aria-label': 'Element' });
  // A report's whole story, opened over the room's lines as its own card (drawReportCard). The lines and the card
  // share one stage, so the card covers the lines only and ends above the composer: what is typed stays in view.
  const reportCard = h('aside', { class: 'repcard', 'data-part': 'report-open', hidden: true, 'aria-label': 'Report' });
  const stage = h('div', { class: 'stage' }, lines, reportCard);
  // The room's notes under its head: a workshop world's sitting, what a reader without a PIN or a watcher may do.
  const roomNotes = h('div', { class: 'room-notes' });
  // The host panel folds by hiding, never by clearing: what it holds is drawn once per change, whether shown or not.
  const hostWrap = h('div', { class: 'host-wrap', 'data-part': 'host-panel', hidden: true }, host);

  // -------------------------------------------------- the layout
  const roomPane = h('section', { class: 'pane room-col', 'aria-label': 'Room' }, whoLine, hostWrap, roomHead, roomNotes, pinCard, nameCard, stage, elCard, room.canWrite ? completeCard : null, room.canWrite ? replyBar : null, room.canWrite ? reportNote : null, room.canWrite ? keeperPart : null, room.canWrite ? chips : null, room.canWrite ? send : null, viewer);
  const workPane = h('section', { class: 'pane side off', 'aria-label': 'Panel' }, workTabs, crewList, workList, workForm, changeList, work, specForm, board, boardForm, designList);
  const tabRoom = h('button', { type: 'button', 'aria-selected': 'true', onclick: () => phoneTab('room') }, 'Room');
  const tabWork = h('button', { type: 'button', 'aria-selected': 'false', onclick: () => phoneTab('work') }, 'Crew and work');
  function phoneTab(which: 'room' | 'work') {
    roomPane.classList.toggle('off', which !== 'room');
    workPane.classList.toggle('off', which !== 'work');
    tabRoom.setAttribute('aria-selected', String(which === 'room'));
    tabWork.setAttribute('aria-selected', String(which === 'work'));
  }
  workPane.classList.remove('off');
  const mq = window.matchMedia('(max-width: 820px)');
  if (mq.matches) phoneTab('room');
  const onWidth = (): void => {
    if (mq.matches) phoneTab('room');
    else { roomPane.classList.remove('off'); workPane.classList.remove('off'); }
  };
  mq.addEventListener('change', onWidth);
  clear(root, h('div', { class: 'app' }, top, h('nav', { class: 'mtabs' }, tabRoom, tabWork), h('main', { class: 'main' }, roomPane, workPane)));

  // -------------------------------------------------- where focus was, across a keyed rebuild
  /** The `data-focus` of what holds focus under `box`, read before a rebuild. */
  function focusIn(box: Element): string | null {
    const a = document.activeElement;
    // Any element: the card's neighbours are SVG nodes (bodies.ts), not HTML ones.
    return a instanceof Element && box.contains(a) ? a.closest('[data-focus]')?.getAttribute('data-focus') ?? null : null;
  }
  /** Focus goes back to the rebuilt node with the same `data-focus`, the page left where it was scrolled. */
  function refocus(box: Element, key: string | null): void {
    if (!key) return;
    for (const el of box.querySelectorAll<HTMLElement>('[data-focus]')) {
      if (el.getAttribute('data-focus') === key) { el.focus({ preventScroll: true }); return; }
    }
  }

  // -------------------------------------------------- moving between rooms
  /** Open a room: the team chat, or a seat's by its key. A seat's room takes plain lines, so a report or an answer is let go. */
  function openSpace(next: string): void {
    // Seat rooms are a team world's alone (a workshop world keeps its one room), and only a Companion's (roomSeat).
    if (next !== 'team' && (!room.teamWorld || !roomSeat(crewNow, next))) return;
    if (next !== 'team') {
      if (reporting) { reporting = false; finishBox.checked = false; drawReportMode(); }
      if (replyTo && !replyTo.line) { replyTo = null; drawReply(); notice('A seat\'s room takes plain lines: the answer was let go, your text is kept.'); }
    }
    if (space !== next) { cardId = null; stickToEnd = true; dropLineReply(); leaveAddress(); }
    space = next;
    draw();
    if (mq.matches) phoneTab('room');
  }
  /** A Reply to a line belongs to the room it was pressed in: it is let go with the room. */
  function dropLineReply(): void {
    if (replyTo?.line) { replyTo = null; drawReply(); }
  }
  /** Whether a line the composer replies to is a report (a report may hang under one: the thread). */
  function replyIsReport(id: string): boolean {
    const el = room.els.get(id);
    return !!el && isReport(el);
  }
  /** Back to the team chat, saying why (a report or an answer goes there). */
  function toTeamChat(why: string): void {
    if (space === 'team') return;
    space = 'team';
    cardId = null;
    stickToEnd = true;
    dropLineReply();
    notice(why);
    draw();
    if (mq.matches) phoneTab('room');
  }

  // -------------------------------------------------- an element named where it shows
  const elName = (el: El): string => (typeof el.name === 'string' && el.name.trim()) || 'Untitled';
  /**
   * Open an element's card over the room, or close it when it is the one open. `rules`: the charter through the Rules
   * door. Focus stays on the opener (the room's Escape closes the card from there); a step moves it to the new heading.
   */
  function openCard(id: string, rules = false): void {
    if (cardId === id && cardRules === rules) { closeCard(); return; }
    // What opened it, so a close gives focus back there.
    const a = document.activeElement;
    if (a instanceof Element && !elCard.contains(a)) {
      cardOpener = a.closest('[data-focus]')?.getAttribute('data-focus') ?? null;
      cardOpenerInPanel = workPane.contains(a);
    }
    cardId = id;
    cardRules = rules;
    cardMore = false;
    // One card over the room at a time: an open report gives way.
    reportOpen = null;
    cardFields.clear();
    draw();
  }
  /**
   * The elements a text names by address, for this seat: pressed, `open` shows the card. Only one the room holds and this
   * seat has a card for: a name that opens nothing stays text, and says nothing about what is kept from this reader.
   */
  const doorsTo = (open: (id: string) => void): MdDoor => ({
    held: address => {
      const id = readOwHref(address, x => room.els.has(x))?.heldId;
      const el = id ? room.els.get(id) : undefined;
      return id && el && room.cardable(id) ? { id, name: elName(el) } : null;
    },
    open,
  });
  const lineDoors = doorsTo(id => openCard(id));
  const cardDoors = doorsTo(id => stepCard(id));
  /** What the addresses in a text open now, for the key of a drawing that is kept between draws. */
  const doorsIn = (text: string): Array<string | null> => (text.match(/ow:\/\/[^\s)>]+/g) ?? []).map(a => { const to = lineDoors.held(a); return to && `${to.id} ${to.name}`; });
  /** Close the card (× or Escape): drawCard gives focus back when the card or its opener held it, whatever closed it. */
  function closeCard(): void {
    cardId = null;
    draw();
  }
  /** Whether focus sits on what opened the card. */
  const onOpener = (a: Element | null): boolean => !!cardOpener && a instanceof Element && a.closest('[data-focus]')?.getAttribute('data-focus') === cardOpener;
  /**
   * Focus goes back to what opened the card, by its key (a rebuilt opener is found again); else to the panel's selected
   * tab when the opener sat in the panel, else to the room's lines.
   */
  function focusBackFromCard(): void {
    for (const el of root.querySelectorAll<HTMLElement>('[data-focus]')) {
      if (!cardOpener || el.getAttribute('data-focus') !== cardOpener || !el.isConnected || !el.getClientRects().length) continue;
      // An opener that names an element this seat no longer has a card for (it went) is being redrawn as text.
      const of = el.getAttribute('data-el');
      if (of && !room.cardable(of)) break;
      el.focus({ preventScroll: true });
      return;
    }
    // Else the first of these that is drawn (on a phone a pane may be put away, and focus on a node not drawn is lost to
    // the page): the panel's selected tab when the opener sat in the panel, the room's lines, the panel's selected tab,
    // then the phone's own selected tab.
    const panelTab = workTabs.querySelector<HTMLElement>('[aria-selected="true"]');
    lines.setAttribute('tabindex', '-1');
    const phoneTabNow = root.querySelector<HTMLElement>('nav.mtabs [aria-selected="true"]');
    for (const to of [cardOpenerInPanel ? panelTab : null, lines, panelTab, phoneTabNow]) {
      if (to && to.getClientRects().length) { to.focus({ preventScroll: true }); return; }
    }
  }
  /**
   * An open card narrows the lines in a wide window, so they wrap again as it opens and closes: a room read at its end
   * stays there, and the name the card was opened from stays in view.
   */
  function linesMoved(): void {
    if (stickToEnd) lines.scrollTop = lines.scrollHeight;
    if (!cardOpener) return;
    for (const el of lines.querySelectorAll<HTMLElement>('[data-focus]')) {
      if (el.getAttribute('data-focus') !== cardOpener) continue;
      el.scrollIntoView({ block: 'nearest' });
      return;
    }
  }
  /** Step to a neighbour in the open card: the card shows it, its words folded, and focus goes to its name. */
  function stepCard(id: string): void {
    cardId = id;
    cardRules = false;
    cardMore = false;
    cardFields.clear();
    draw();
    elCard.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }
  /**
   * A question on the card goes to its work item: the Work tab with the item's card marked, in view and focused, and the
   * work item's address in the bar (replaced, as the room's own address is; another tab lets it go). On a phone the
   * element's card gives way, so the work item shows.
   */
  function goToWork(id: string): void {
    addressed = id;
    landed = true;
    answeredHere = false;
    history.replaceState(history.state, '', questionHref(room.world.id, id));
    workTab = 'work';
    if (mq.matches) { cardId = null; phoneTab('work'); }
    draw();
    const card = workList.querySelector<HTMLElement>('.witem[data-here]');
    card?.scrollIntoView({ block: 'nearest' });
    card?.focus({ preventScroll: true });
  }
  /** An element as a chip: its body, its name, its first line under the pointer; a press opens its card. */
  function elChip(id: string, where: string, small = false): HTMLElement | null {
    const el = room.els.get(id);
    // Only where this seat has a card for it: never a press that opens nothing.
    if (!el || !room.cardable(id)) return null;
    const type = String(el.type).toLowerCase();
    return tipped(h('button', { class: `chip elc${small ? ' sm' : ''}`, type: 'button', 'data-focus': `chip:${where}:${id}`, 'data-el': id, 'aria-pressed': String(cardId === id),
      onclick: () => openCard(id) }, kindBody(type, small ? 18 : 22), elName(el)), el);
  }
  /** A name that shows its element's first line under the pointer and on focus (and tells a screen reader). */
  function tipped<T extends HTMLElement>(node: T, el: El | undefined): T {
    const tip = firstLine(el);
    if (!tip) return node;
    node.classList.add('tip');
    node.setAttribute('data-tip', tip);
    node.setAttribute('aria-description', tip);
    return node;
  }
  /** "since 14:40" today, else the day. */
  function sinceWords(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toDateString() === new Date().toDateString() ? hhmm(iso) : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  // -------------------------------------------------- what redraws
  // A redraw that is not a press's own (the feed's, a write's late answer, a fan-out settling) waits
  // while a press is in flight: a rebuild under a finger loses the tap (src/ui/press.ts). `gone` is set with the address
  // state above, when the room is left.
  function redraw(): void { afterPress(heldDraw); }
  function heldDraw(): void { if (!gone) draw(); }
  /** Each seat's work line, read once per draw. */
  let lineOf = new Map<string, WorkLine | null>();
  /** The room's work items as this draw read them, once per draw (the card's questions read the same). */
  let workNow: ReturnType<typeof room.work> = [];
  function draw(): void {
    partsNow = room.designs();
    crewNow = room.crew();
    seatsNow = seatsByKey(crewNow);
    // A seat whose room went (it left, or its Character is no longer served) brings the room back to the team chat.
    // A workshop world has no seat rooms.
    if (space !== 'team' && (!room.teamWorld || !roomSeat(crewNow, space))) { space = 'team'; cardId = null; dropLineReply(); }
    const landing = land();
    const work = room.work();
    workNow = work;
    const notes = room.roster ? [...room.els.values()].filter(el => el.type === 'narrative' && el.supertype === 'Note') : [];
    const opens = (id: string): boolean => room.cardable(id);
    lineOf = new Map([...seatsNow.values()].map(s => [s.key, room.roster
      ? shownWorkLine(workLineOf(newestNote(notes as never[], s.key, room.roster) as El | null, heldWork(work, s), room.els, s.key, opens)) : null]));
    drawTop();
    drawReportMode();
    drawComplete();
    const cardWas = !elCard.hidden;
    drawRoom();
    drawCard();
    if (cardWas === elCard.hidden) linesMoved();
    drawHost();
    drawCrew();
    drawWork();
    drawBoard();
    drawWorkItems();
    drawChanges();
    drawDesigns();
    drawTabs();
    rereadDesignReply(partsNow);
    if (focusOwed) { focusOwed = false; focusBackFromCard(); }
    if (landing) settle(landing);
  }

  /**
   * The arrival at a work item's address, once: only after the room's read is whole (a first read that failed waits for
   * one that works), never a "not here" over a list that has not been read. The Work tab is selected; where this seat
   * may answer, the card's own Answer opens (no other way to answer).
   */
  function land(): WorkArrival | null {
    if (landed || !addressed) return null;
    const work = room.work();
    const how = workArrival(addressed, work, room.feed.walked, room.canWrite);
    if (how === 'wait') return null;
    landed = true;
    workTab = 'work';
    const w = work.find(x => x.id === addressed);
    if (how === 'answer' && w) {
      replyTo = { id: w.id, title: w.title || 'Untitled', link: 'relations' };
      answeredHere = true;
      drawReply();
    }
    return how;
  }
  /** After the arrival's draw: the composer takes focus (on a phone, its pane shows), or the card or the line does. */
  function settle(how: WorkArrival): void {
    const card = workList.querySelector<HTMLElement>('.witem[data-here]');
    if (mq.matches) phoneTab(how === 'answer' ? 'room' : 'work');
    if (how === 'answer') text.focus();
    card?.scrollIntoView({ block: 'nearest' });
    if (how === 'read') card?.focus({ preventScroll: true });
    if (how === 'not-here') workList.querySelector<HTMLElement>('[data-part="work-not-here"]')?.focus({ preventScroll: true });
  }

  /** The host panel shows for a host in a workshop world, and in a team world after Run a workshop or while one runs. */
  const hostShown = (): boolean => room.isHost && (!room.teamWorld || hostOpen || room.workshopRuns);
  /** Specs shows in a workshop world, while a workshop runs, and for a host whose panel is open. */
  const specsShown = (): boolean => !room.teamWorld || room.workshopRuns || hostShown();

  function drawTabs(): void {
    // Designs shows only while there is one, Specs only as specsShown says; a selected tab that goes falls back to Crew.
    const parts = partsNow.length;
    const specs = specsShown();
    tabDesigns.hidden = parts === 0;
    tabSpecs.hidden = !specs;
    if ((!parts && workTab === 'designs') || (!specs && workTab === 'specs')) workTab = 'crew';
    for (const [t, b] of allTabs) b.setAttribute('aria-selected', String(workTab === t));
    crewList.hidden = workTab !== 'crew';
    designList.hidden = workTab !== 'designs';
    changeList.hidden = workTab !== 'changes';
    workList.hidden = workTab !== 'work';
    work.hidden = workTab !== 'specs';
    board.hidden = workTab !== 'board';
    workForm.hidden = !(workOpen && workTab === 'work');
    specForm.hidden = !(specOpen && workTab === 'specs');
    boardForm.hidden = !(boardOpen && workTab === 'board');
  }

  // The world's name and its mark are built once: the bar's buttons are only shown, hidden and named on each draw, and
  // the mark is never moved, so an open fan-out and the focus on the mark stay where they are.
  const worldMark = waymarkSlot(waymarkPlan({ id: room.world.id, name: room.world.name }, null), 'world');
  const rulesBtn = h('button', { class: 'btn quiet top-btn', type: 'button', 'data-part': 'rules', 'data-focus': 'rules', hidden: true, onclick: () => { const c = room.rulesCharter(); if (c) openCard(c.id, true); } }, 'Rules');
  const runBtn = h('button', { class: 'btn std top-btn', type: 'button', 'data-part': 'run-workshop', hidden: true, onclick: () => { void runOrEnd(); } }, 'Run a workshop');
  top.append(
    h('div', { class: 'brand-row' }, h('img', { class: 'mark', src: '/icons/owlogo.png', alt: 'OnlyWorlds', width: 22, height: 22 }), h('span', { class: 'brand' }, 'PARLOR'),
      h('span', { class: 'slash', 'aria-hidden': 'true' }, '/'), h('span', { class: 'wname' }, room.world.name), worldMark.el),
    h('span', { class: 'sp' }), rulesBtn, runBtn,
    h('button', { class: 'btn quiet top-btn', type: 'button', onclick: onLeave }, 'Your worlds'));
  async function runOrEnd(): Promise<void> {
    if (!hostShown()) {
      hostOpen = true;
      draw();
      return;
    }
    // End the workshop: the panel folds, and each switch still on is turned off, so members stop seeing it too.
    hostOpen = false;
    draw();
    if (!room.workshopRuns) return;
    try { await room.endWorkshop(); } catch (err) { notice(problemLine(err, 'ending the workshop'), true); }
  }
  function drawTop(): void {
    // The room's role, for whoever reads the page by its parts (a test); the Crew tab says it in words.
    top.setAttribute('data-room-role', room.role);
    // Rules only where the charter's card opens for this seat (never a press that opens nothing).
    const charter = room.rulesCharter();
    rulesBtn.hidden = !charter;
    rulesBtn.setAttribute('aria-pressed', String(!!charter && cardRules && cardId === charter.id));
    runBtn.hidden = !(room.isHost && room.teamWorld);
    const label = hostShown() ? 'End the workshop' : 'Run a workshop';
    if (runBtn.textContent !== label) runBtn.textContent = label;
    hostWrap.hidden = !hostShown();
  }

  // -------------------------------------------------- the room's head (rebuilt only when what it shows moved)
  let headKey = '';
  function drawHead(): void {
    const seat = space === 'team' ? null : seatsNow.get(space) ?? null;
    const wl = seat ? lineOf.get(seat.key) ?? null : null;
    // Who asked is the work item's own `x_packet_from` (askerOf), a Character named as the room names one; never its maker.
    const asker = wl?.askedBy ? room.characterName(wl.askedBy) : null;
    const chipIds = wl ? wl.links.map(id => [id, elName(room.els.get(id)!), firstLine(room.els.get(id))]) : [];
    const s = room.sitting();
    const runs = room.teamWorld && room.workshopRuns && s ? s.phase : null;
    const key = JSON.stringify([space, seat, wl, asker, chipIds, cardId, room.world.name, runs]);
    if (key === headKey) return;
    headKey = key;
    const focused = focusIn(roomHead);
    if (!seat) {
      clear(roomHead, h('div', { class: 'head-words' }, h('h2', { class: 'room-title' }, 'Team chat'),
        h('div', { class: 'sub' }, `everyone in ${room.world.name} · a line to one seat shows in its room too${runs ? ` · a workshop runs, in its ${runs} phase` : ''}`)));
    } else {
      const state = seat.ai ? (wl?.working ? 'working' : 'free now') : seat.role ?? 'member';
      clear(roomHead, seatBody(seat.name, seat.ai, !!wl?.working, 48), h('div', { class: 'head-words' },
        h('h2', { class: 'room-title' }, `${seat.name}’s room`),
        wl?.on ? h('div', { class: 'workline', 'data-part': 'work-line' }, wl.on) : h('div', { class: 'sub' }, `${state} · lines to ${seat.name}, everyone can read them`),
        wl ? h('div', { class: 'meta', 'data-part': 'work-meta' }, [
          wl.working && wl.since ? `since ${sinceWords(wl.since)}` : '',
          wl.noteAt ? `its Note at ${hhmm(wl.noteAt)}` : '',
          asker ? `asked by ${asker}` : '',
        ].filter(Boolean).join(' · ')) : null,
        chipIds.length ? h('div', { class: 'chips', 'data-part': 'work-elements' }, chipIds.map(([id]) => elChip(id, 'head'))) : null));
    }
    roomHead.className = seat ? 'head seat' : 'head';
    refocus(roomHead, focused);
  }

  /** The Character a "to" names, by its seat's name, else the Character's own when the reader is served it; else nothing. */
  function toName(character: string): string | null {
    for (const s of seatsNow.values()) if (s.character === character) return s.name;
    return room.characterShown(character);
  }

  function drawRoom(): void {
    drawHead();
    const all = room.sittings();
    const s = room.sitting();
    const earlier = s ? all.findIndex(x => x.id === s.id) : -1;
    // A workshop world's live room, split where lines were said outside a sitting: each group under its own heading,
    // drawn below with the lines (a group with no line has none). Otherwise the sitting's heading stands here.
    const live = room.liveGroups();
    const grouped = !!live && live.outside.length > 0;
    const sittingHead = s ? `This sitting, from ${hhmm(s.at)}` : '';
    // A workshop world's room is its sitting's, as it always was: the sitting it shows, and the earlier ones to read.
    clear(roomNotes,
      !room.teamWorld && s && !grouped ? h('div', { class: 'ph' }, sittingHead) : null,
      // Keyed on browsing: a sitting browsed and then gone from the room leaves the live room, never "An earlier sitting".
      !room.teamWorld && (earlier > 0 || room.browsing)
        ? h('div', { class: 'sys' }, room.browsing ? 'An earlier sitting. ' : `${earlier} earlier sitting${earlier === 1 ? '' : 's'}. `,
          h('button', { class: 'btn quiet', type: 'button', onclick: () => {
            room.showSitting = room.browsing ? null : all[Math.max(0, earlier - 1)].id;
            stickToEnd = true;
            draw();
          } }, room.browsing ? 'Back to now' : 'Show earlier'))
        : null,
    );
    if (!room.canWrite) {
      roomNotes.append(h('p', { class: 'sys' }, room.sittingUnseen && !room.teamWorld
        ? 'You can read the talk in this room: the lines of the latest sitting someone has written in, and those said outside a sitting. A watcher is not shown the sitting itself, its specs, its votes or its board.'
        : room.role !== 'watcher' && room.me.scope === 'read'
          ? session.readOnlyBecause(room.world.id) === 'no-pin'
            ? 'You can read this room. To write in it, your account needs a PIN: set one on onlyworlds.com under Account settings, then open the room again.'
            : 'You can read this room. Opening it again may let you write: your role here changed, or OnlyWorlds did not give this browser a key to write with this time.'
          : 'You can read this room. To write here, ask the host to make you a contributor: they change your role on onlyworlds.com, under this world\'s Members and keys. Then open the room again.'));
    }
    // No PIN kept: the PIN card above the talk, the name card behind it (its save would be refused). The
    // composer stays where it is: a line sent before the PIN is refused with a sentence that points at the card.
    pinCard.hidden = !room.needsPin();
    nameCard.hidden = !room.needsName() || room.needsPin();
    const seat = space === 'team' ? null : seatsNow.get(space) ?? null;
    const ls = room.lines();
    // Grouped: the live list threaded once, each thread under the heading of its root's group (outside a sitting, or
    // the sitting's own), so a reply stays under its parent. The sitting's heading stands even before its first line.
    const outsideIds = new Set((live?.outside ?? []).map(l => l.id));
    const byRoot = grouped ? threadsByRoot(ls, l => (outsideIds.has(l.id) ? 0 : 1), 2) : null;
    const groups: Array<{ head: string | null; lines: Threaded[]; always?: boolean }> = seat?.character
      ? [{ head: null, lines: seatRoom(ls, seat.character, room.els) }]
      : byRoot
        ? [{ head: 'Said outside a sitting', lines: byRoot[0] }, { head: sittingHead, lines: byRoot[1], always: true }]
        : [{ head: null, lines: thread(ls) }];
    const shownLines: Threaded[] = groups.flatMap(g => g.lines);
    const entries = new Map<string, { title: string }>(room.board().map(e => [e.id, e]));
    const workItems = new Map<string, { title: string }>();
    for (const w of room.work()) { entries.set(w.id, w); workItems.set(w.id, w); }
    const sittingIds = new Set(room.sittings().map(s => s.id));
    // The design parts by id, once per draw: a line that names one is a talk on it.
    const partsBy = new Map(partsNow.map(p => [p.id, p]));
    room.files.unwatchAll();
    const focused = focusIn(lines);
    const row = ({ line: l, depth }: Threaded): HTMLElement => {
      const r = l.report ? reportLine(l, l.report, entries, workItems, sittingIds, partsBy) : messageLine(l, entries, partsBy);
      if (depth > 0) r.classList.add('reply-line');
      r.setAttribute('data-line', l.id);
      return r;
    };
    clear(lines, shownLines.length
      ? groups.filter(g => g.lines.length || g.always).flatMap(g => [...(g.head ? [h('div', { class: 'ph', 'data-part': 'line-group' }, g.head)] : []), ...g.lines.map(row)])
      : h('div', { class: 'sys' }, seat ? `No lines to ${seat.name} yet.` : room.canWrite ? 'No lines yet. Say hello.' : 'No lines yet.'));
    refocus(lines, focused);
    drawReportCard(shownLines.map(t => t.line));
    if (stickToEnd) lines.scrollTop = lines.scrollHeight;
    if (room.feed.lastError) roomNotes.append(h('p', { class: 'problem' }, problemLine(room.feed.lastError, 'following the room', 'read')));
  }

  /** The quiet Reply on a line: the composer answers that line (its parent_narrative), in the room that is open. */
  function replyBtn(l: Line, name: string): HTMLElement | null {
    // A team world's control: a workshop world keeps its room as it was.
    if (!room.canWrite || !room.teamWorld) return null;
    return h('button', { class: 'act reply-act', type: 'button', 'data-act': 'reply', 'data-focus': `reply:${l.id}`, 'aria-label': `Reply to ${name}`, onclick: () => {
      const words = (l.report?.title || l.text).replace(/\s+/g, ' ').trim();
      // A reply to a plain line is a line: a report never hangs under one, so Report turns off, saying so.
      if (reporting && !l.report) {
        reporting = false;
        finishBox.checked = false;
        drawReportMode();
        notice('A reply to a line is a line: Report is off, your text is kept.');
      }
      replyTo = { id: l.id, title: `${name}, ${words ? `"${lineName(words)}"` : 'a line'}`, link: 'parent_narrative', line: true };
      drawReply();
      text.focus();
    } }, 'Reply');
  }

  /** The names a line is addressed to, as "to …"; a Character the reader is not served names no one. */
  function toLine(l: Line): HTMLElement | null {
    const names = l.to.map(toName).filter((x): x is string => !!x);
    return names.length ? h('span', { class: 't to', 'data-part': 'line-to' }, `to ${names.join(', ')}`) : null;
  }

  function messageLine(l: Line, entries: Map<string, { title: string }>, partsBy: ReadonlyMap<string, DesignPart>): HTMLElement {
    // A board entry or a work item leads; else the design parts it names, each by its name now (the gate's S2, N3).
    const designs = room.designsOf(l, partsBy);
    // A work item may be any entry of its relations (the room profile, serial 151): the first the room holds as one.
    const rel = Array.isArray(l.el.relations) ? (l.el.relations as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const about = rel.find(id => entries.has(id));
    const answering = (l.parent ? entries.get(l.parent) : undefined) ?? (about ? entries.get(about) : undefined);
    const ai = room.isAi(l.by, l.el.changed_via);
    const name = room.name(l.by);
    const hidden = room.hidden.has(l.id);
    // keel tells a maker their own line is hidden (#537); a host reads it from the hidden list.
    const hiddenMine = !room.isHost && l.el.hidden === true;
    const door = doorLine(l.el);
    const onParts = !answering && designs.length ? designs.map(d => elChip(d.id, `line:${l.id}`, true)).filter((x): x is HTMLElement => !!x) : [];
    return h('div', { class: `line${ai ? ' ai' : ''}${hidden || hiddenMine ? ' hidden' : ''}` },
      seatBody(name, ai, false, 26),
      h('div', null,
        h('div', { class: 'meta' }, h('span', { class: 'who' }, name), ai ? h('span', { class: 'chip' }, 'AI') : null,
          h('span', { class: 't' }, hhmm(l.at)),
          door ? h('span', { class: 't' }, door) : null,
          toLine(l),
          answering ? h('span', { class: 't' }, `answering ${answering.title}`) : null,
          !answering && designs.length && !onParts.length ? h('span', { class: 't' }, `answering ${designs.map(d => d.title).join(', ')}`) : null,
          hidden ? h('span', { class: 't' }, 'Hidden from the room') : null,
          hiddenMine ? h('span', { class: 't' }, 'Hidden by the host: only you and the hosts see it') : null,
          replyBtn(l, name),
          room.isHost ? h('button', { class: 'act', type: 'button', 'data-focus': `hide:${l.id}`, onclick: () => hide(l.id, !hidden) }, hidden ? 'Unhide' : 'Hide this line') : null),
        l.text ? markdown(l.text, 'txt', {}, `line:${l.id}`, lineDoors) : null,
        onParts.length ? h('div', { class: 'on', 'data-part': 'line-on' }, h('span', { class: 't' }, 'answering'), onParts) : null,
        fileBlock(l.id, l.by)));
  }

  // -------------------------------------------------- the open element's card (rebuilt only when it moved)
  // Its words are the card's model (src/parlor/element-card.ts), drawn to the card's view rules (src/ui/card-rules.ts):
  // the heading, the marks, the words with their fold, the links both ways, the open questions, the mark, then ×.
  let cardKey = '';
  /** The element whose card was drawn last: the words' fold stays open across a redraw of it, never across a step. */
  let cardShown: string | null = null;
  /** The card's own door: its mark, which the card owns and disposes, and which holds a redraw while its fan-out is open. */
  let cardDoor: { el: HTMLElement; dispose(): void; held(): boolean } | null = null;
  /** View, one for every element's mark in the room; an element's mark is planned here and nowhere else. */
  const view = elementView(room);
  const elementPlan = (el: object, unnamed: string) =>
    waymarkPlan({ id: room.world.id, name: room.world.name, x_names: room.names }, el as Record<string, unknown>, unnamed, view);
  function doorOf(el: El, unnamed: string): { el: HTMLElement; dispose(): void; held(): boolean } {
    const slot = waymarkSlot(elementPlan(el, unnamed), `card:${el.id}`);
    return { el: slot.el, dispose: () => slot.dispose(), held: () => waymarkOpenIn(slot.el) };
  }
  /** The link picture's short label: a field's name out, "from" a field in, "Under it" for the Objects under it. */
  const pictureLabel = (g: CardGroup): string => (g.dir === 'out' || g.field === 'parent_object' ? g.label : `from ${fieldLabel(g.field)}`);
  function drawCard(): void {
    const model: CardModel | null = cardId ? room.card(cardId, { work: workNow, parts: partsNow, rules: cardRules }) : null;
    const el = model ? room.els.get(model.id) : undefined;
    if (!model || !el) {
      // Closed (×, Escape, the room left), or the element left the reader's view: focus moves only when it was in the
      // card or on its opener; a card that closes on a feed tick leaves the composer's focus alone.
      const a = document.activeElement;
      const had = closeMovesFocus(elCard.contains(a), onOpener(a));
      cardId = null;
      cardRules = false;
      cardShown = null;
      if (!elCard.hidden || cardKey) { elCard.hidden = true; cardKey = ''; cardDoor?.dispose(); cardDoor = null; clear(elCard); }
      // Given at the end of the draw, after the lists the opener sits in are drawn again (it may be gone from them).
      if (had) focusOwed = true;
      return;
    }
    cardMore = foldStays(cardMore, cardShown, model.id);
    const whole = cardRules;
    const presses = (id: string): boolean => linkPresses(id, x => room.cardable(x));
    const links = model.groups.flatMap(g => g.links.map(l => ({ g, l, presses: presses(l.id) })));
    const text = cardWords(el);
    const key = JSON.stringify([model, text, [...cardFields], cardMore, whole, links.map(x => x.presses), doorsIn(text)]);
    if (key === cardKey) return;
    // An open fan-out of the card's mark holds the rebuild; it runs once the fan-out settles (WAYMARK_SETTLED).
    if (cardDoor && cardDoor.held()) return;
    cardKey = key;
    cardShown = model.id;
    const a = document.activeElement;
    const inCard = elCard.contains(a);
    const focused = focusIn(elCard);
    const onMark = waymarkFocusIn(elCard);
    cardDoor?.dispose();
    cardDoor = doorOf(el, model.title);
    const step = (id: string) => stepCard(id);
    // Past five links, one line per group with a count; a press lists that group's elements.
    const many = links.length > 5;
    const marks = markLines(model.marks);
    const q = model.questions;
    const said = questionWords(q);
    // The words drawn as Markdown, folded to the first of them; the house rules are read whole.
    const words = text ? markdown(text, `card-text${whole ? ' whole' : ''}`, { 'data-part': 'card-text' }, `card:${model.id}`, cardDoors) : null;
    const wordsMore = !!words && !whole && firstWords(words, !cardMore);
    const more = moreQuestions(q.items.length);
    const nb = (x: { g: CardGroup; l: CardGroup['links'][number]; presses: boolean }) => {
      const note = linkNote(x.l.marks);
      const inner = [kindBody(x.l.type, 18), h('bdi', null, x.l.title), note ? h('span', { class: 'nb-note' }, note) : null];
      return x.presses
        ? h('button', { class: 'nb-line', type: 'button', 'data-focus': `card:n:${x.g.key}:${x.l.id}`, onclick: () => step(x.l.id) }, inner)
        : h('span', { class: 'nb-line plain' }, inner);
    };
    clear(elCard,
      h('div', { class: 'ttl' }, kindBody(model.type, 30),
        h('div', { class: 'ttl-words' }, h('h2', { tabindex: '-1', 'data-focus': 'card:h' }, h('bdi', null, model.title)),
          h('div', { class: 'kind' }, h('span', { class: `kind-word k-${kindGroup(model.type)}` }, model.kind), model.state ? [' · ', h('bdi', null, model.state)] : null))),
      marks.length ? h('div', { class: 'card-marks', 'data-part': 'card-marks' }, marks.map(m => h('p', null, m))) : null,
      words,
      wordsMore ? h('button', { class: 'act card-fold', type: 'button', 'aria-expanded': String(cardMore), 'data-focus': 'card:fold', onclick: () => { cardMore = !cardMore; draw(); } },
        cardMore ? SHOW_LESS : SHOW_ALL) : null,
      links.length && !many ? linkGraph(model.type, links.map(x => ({
        key: `${x.g.key}:${x.l.id}`, id: x.l.id, type: x.l.type, name: x.l.title, label: pictureLabel(x.g), full: x.g.label,
        incoming: x.g.dir === 'in', note: linkNote(x.l.marks), presses: x.presses,
      })), step) : null,
      many ? h('ul', { class: 'card-fields', 'data-part': 'card-fields' }, model.groups.map(g => {
        const open = cardFields.has(g.key);
        return h('li', null,
          h('button', { class: 'field-line', type: 'button', 'aria-expanded': String(open), 'data-focus': `card:f:${g.key}`, onclick: () => {
            if (open) cardFields.delete(g.key); else cardFields.add(g.key);
            draw();
          } }, chevron(open), `${g.label} · ${g.links.length}`, g.trimmed ? h('span', { class: 'nb-note' }, GROUP_TRIMMED) : null),
          open ? h('ul', { class: 'field-list' }, links.filter(x => x.g === g).map(x => h('li', null, nb(x)))) : null);
      })) : null,
      q.items.length ? h('div', { class: 'card-qs', 'data-part': 'card-questions' },
        h('ul', null, q.items.slice(0, QUESTIONS_SHOWN).map(x => h('li', null,
          h('a', { class: 'q', href: questionHref(room.world.id, x.id), 'data-focus': `card:q:${x.id}`, 'data-work': x.id, onclick: (e: MouseEvent) => {
            // A plain press goes to the work item in this room; a press that opens a new tab or window keeps the link's own way.
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            goToWork(x.id);
          } }, h('bdi', null, x.title)),
          x.hidden ? h('span', { class: 'nb-note' }, MARK_WORDS.hidden) : null))),
        more ? h('p', { class: 'sys' }, more) : null) : null,
      said.note ? h('p', { class: 'sys', 'data-part': 'card-questions-note' }, said.note) : null,
      h('div', { class: 'foot' }, h('span', { 'data-part': 'card-questions-count' }, said.foot), h('span', { class: 'sp' }),
        h('span', { class: 'open-in' }, 'Open it', cardDoor.el)),
      h('button', { class: 'x', type: 'button', 'aria-label': 'Close', 'data-focus': 'card:x', onclick: () => closeCard() }, '×'));
    elCard.hidden = false;
    const picture = elCard.querySelector<SVGSVGElement>('svg.graph');
    if (picture) fitPicture(picture);
    // Focus back by key, else on the heading (a control that went), never to the page; the mark by its own key.
    if (onMark) { focusWaymark(elCard, onMark); return; }
    const keys = new Set([...elCard.querySelectorAll('[data-focus]')].map(n => n.getAttribute('data-focus') ?? ''));
    const to = focusAfterRedraw(focused, keys, inCard);
    if (to === 'heading') elCard.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    else refocus(elCard, to);
  }
  // Escape closes the open card from anywhere but a field outside it (the room's document listener, so a card opened by
  // a press closes from its opener too). A picture's viewer and an open fan-out of the card's mark close first; a key
  // that composes text, or one something else already took, is left alone. The key is taken (preventDefault).
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || viewer.open || e.defaultPrevented || e.isComposing) return;
    const t = e.target instanceof HTMLElement ? e.target : document.activeElement;
    const editable = t instanceof HTMLElement && (t.isContentEditable || t.matches('input, textarea, select'));
    // An open report folds the same way.
    if (!cardId && reportOpen) {
      if (editable && !reportCard.contains(t)) return;
      closeReport();
      return;
    }
    if (!escapeClosesCard(e, { inCard: elCard.contains(t), editable }, { cardOpen: !!cardId, viewerOpen: viewer.open, fanOutOpen: !!cardDoor && cardDoor.held() })) return;
    e.preventDefault();
    closeCard();
  };
  document.addEventListener('keydown', onKey);

  // -------------------------------------------------- the crew (rebuilt only when what it shows moved)
  let crewKey = '';
  function toggleFold(k: string): void {
    if (shut.has(k)) shut.delete(k); else shut.add(k);
    keepFolds();
    draw();
  }
  function crewRow(s: CrewSeat, personName: string | null): HTMLElement {
    const wl = lineOf.get(s.key) ?? null;
    // Only a Companion's row opens a room (its own); a person and any other AI keep their rows, not pressable.
    // A workshop world has no seat rooms: its rows only say who is here.
    const target = room.teamWorld && roomSeat(crewNow, s.key) ? s.key : null;
    const beast = crewNow.beasts.some(b => b.key === s.key);
    const busy = !!wl?.working;
    const status = s.plays ? `plays ${personName ?? 'its person'}` : beast && !s.character && room.teamWorld ? 'no room you can see' : wl?.on ? '' : s.ai ? 'free' : `${s.role ?? 'member'}${s.you ? ', you' : ''}`;
    const inner = [
      seatBody(s.name, s.ai, busy, wl?.on ? 38 : 26),
      h('span', { class: 'mid' }, h('span', { class: 'nm' }, s.name), status ? h('span', { class: 'st' }, status) : null,
        busy ? h('span', { class: 'sr' }, ', working') : null,
        wl?.on ? h('span', { class: 'wk' }, wl.on) : null),
      wl?.links.length ? h('span', { class: 'dots' }, wl.links.slice(0, 3).map(id => kindBody(String(room.els.get(id)?.type ?? '').toLowerCase(), 18))) : null,
      busy && wl?.since ? h('span', { class: 'eta' }, `since ${sinceWords(wl.since)}`) : null,
      target ? h('span', { class: 'go', 'aria-hidden': 'true' }, '›') : null,
    ];
    const cls = `row${wl?.on ? '' : ' free'}`;
    return target
      ? h('button', { class: cls, type: 'button', 'data-seat': s.key, 'data-focus': `crew:${s.key}`, 'aria-current': String(space === target), onclick: () => openSpace(target) }, inner)
      : h('div', { class: `${cls} none`, 'data-seat': s.key }, inner);
  }
  function drawCrew(): void {
    // The team-world check is in the key: a Charter marked from inside the room makes the rows pressable at once (gate 2's D1).
    const view = [space, [...shut], !!room.roster, room.world.name, room.teamWorld,
      [...seatsNow.values()].map(s => [s, lineOf.get(s.key) ?? null, (lineOf.get(s.key)?.links ?? []).map(id => room.els.get(id)?.type)]),
      crewNow.people.map(p => [p.seat.key, p.ais.map(a => a.key)]), crewNow.beasts.map(b => b.key)];
    const key = JSON.stringify(view);
    if (key === crewKey) return;
    crewKey = key;
    const focused = focusIn(crewList);
    const sec = (k: string, label: string) => h('button', { class: 'sec', type: 'button', 'aria-expanded': String(!shut.has(k)), 'data-focus': `fold:${k}`, onclick: () => toggleFold(k) }, chevron(!shut.has(k)), label);
    const chatRow = h('button', { class: 'row chat-row', type: 'button', 'data-seat': 'team', 'data-focus': 'crew:team', 'aria-current': String(space === 'team'), onclick: () => openSpace('team') },
      chatBody(38), h('span', { class: 'mid' }, h('span', { class: 'nm' }, 'Team chat'), h('span', { class: 'wk' }, `everyone in ${room.world.name}`)), h('span', { class: 'go', 'aria-hidden': 'true' }, '›'));
    const person = (p: Crew['people'][number]): Array<HTMLElement | null> => {
      const k = `p:${p.seat.key}`;
      const isShut = shut.has(k);
      const n = p.ais.length;
      const fold = n ? h('button', { class: 'fold', type: 'button', 'aria-expanded': String(!isShut), 'data-focus': `fold:${k}`, 'aria-label': `${isShut ? 'Show' : 'Hide'} ${p.seat.name}’s AIs`, onclick: () => toggleFold(k) },
        `${n} ${n > 1 ? 'AIs' : 'AI'}`, chevron(!isShut)) : null;
      return [h('div', { class: 'wrap' }, crewRow(p.seat, null), fold),
        n && !isShut ? h('div', { class: 'kid' }, p.ais.map(a => crewRow(a, p.seat.name))) : null];
    };
    clear(crewList,
      chatRow,
      // A guest is refused the roster: no one else to list.
      !room.roster ? h('p', { class: 'sys', 'data-part': 'crew-refused' }, 'A guest is not shown who else is here: the team chat is open to read.') : null,
      room.roster ? sec('beasts', 'Beasts') : null,
      room.roster && !shut.has('beasts') ? (crewNow.beasts.length ? crewNow.beasts.map(b => crewRow(b, null)) : h('p', { class: 'sys none-yet' }, 'No AI of its own here yet.')) : null,
      room.roster ? sec('people', 'People and their AIs') : null,
      room.roster && !shut.has('people') ? crewNow.people.flatMap(person) : null,
      // The owner lets people in on onlyworlds.com; the room says where, and which role writes here.
      room.world.role === 'owner'
        ? h('p', { class: 'sys let-in', 'data-part': 'let-in' },
          h('a', { href: `https://www.onlyworlds.com/account/worlds/${encodeURIComponent(room.world.id)}/share`, target: '_blank', rel: 'noopener' }, 'Invite someone'),
          ' on onlyworlds.com, under this world\'s Share. Choose contributor for someone who should write here: a guest can only read.')
        : null,
    );
    refocus(crewList, focused);
  }

  /**
   * A report in the room (the report profile's rule 3): handed in, its story's first lines and that the keeper
   * has not completed it; completed, the keeper's description open, What changed beside it, the story folded.
   * Everything it shows is text. A fold's open state is the room's, so a redraw keeps it.
   */
  function reportLine(l: Line, r: ReportPart, entries: Map<string, { title: string }>, workItems: Map<string, { title: string }>, sittingIds: ReadonlySet<string>, partsBy: ReadonlyMap<string, DesignPart>): HTMLElement {
    const ai = room.isAi(l.by, l.el.changed_via);
    const name = room.name(l.by);
    const hidden = room.hidden.has(l.id);
    const hiddenMine = !room.isHost && l.el.hidden === true;
    const answered = r.answers.filter(id => workItems.has(id));
    const onParts = room.designsOf(l, partsBy);
    // The anchor a report hangs on: its board entry, or the first of its relations the room holds (step 2 may add others first).
    const rel = Array.isArray(l.el.relations) ? (l.el.relations as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const anchorId = l.parent ?? rel.find(id => entries.has(id)) ?? null;
    const anchor = anchorId && !answered.includes(anchorId) ? entries.get(anchorId) : undefined;
    // Free talk's anchor (the report profile's third): the room's sitting it links in `events`, by that sitting's name.
    // Only a board entry or a work item the room holds stands in its place; a parent that is a report (a thread) does not.
    const evs = Array.isArray(l.el.events) ? (l.el.events as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    const sitId = anchorId && entries.has(anchorId) ? null : evs.find(id => sittingIds.has(id)) ?? null;
    const sitName = sitId ? String(room.els.get(sitId)?.name ?? '').replace(/\s+/g, ' ').trim() || 'Untitled' : null;
    // Keyed by the state too: Show all on a handed-in report is not the completed one's fold of what was handed in.
    const foldKey = `${l.id}:${r.state}`;
    const open = reportOpen === foldKey;
    // The whole story opens over the room as its own card (drawReportCard), never into the line.
    const fold = (label: string) => h('button', { class: 'act', type: 'button', 'data-act': 'report-fold', 'data-focus': `report-fold:${foldKey}`, 'aria-expanded': String(open), onclick: () => {
      if (reportOpen === foldKey) closeReport(); else openReport(foldKey);
    } }, open ? 'Fold' : label);
    const start = storyStart(l.text);
    const story = r.state === 'completed'
      ? [h('div', null, fold('The report as written'))]
      : [markdown(start.cut ? start.text : l.text, 'txt', { 'data-part': 'report-story' }, `story:${l.id}`, lineDoors), start.cut ? h('div', null, fold('Show all')) : null];
    return h('div', { class: `line report${ai ? ' ai' : ''}${hidden || hiddenMine ? ' hidden' : ''}`, 'data-report': r.state },
      seatBody(name, ai, false, 26),
      h('div', null,
        h('div', { class: 'meta' }, h('span', { class: 'who' }, name), ai ? h('span', { class: 'chip' }, 'AI') : null,
          h('span', { class: 't' }, hhmm(l.at)),
          h('span', { class: 'chip report-chip' }, r.state === 'other' ? (r.word ? `Report · ${r.word}` : 'Report') : `Report · ${r.state}`),
          r.proposed ? h('span', { class: 'chip prop', 'data-part': 'report-proposed' }, 'Proposed') : null,
          ...answered.map(id => h('span', { class: 't' }, `answers ${workItems.get(id)!.title || 'Untitled'}`)),
          anchor ? h('span', { class: 't' }, `on ${anchor.title || 'Untitled'}`) : null,
          // A report on a design part, or one that touched it (the same field: the report profile's fourth anchor).
          !anchor && !answered.length && onParts.length
            ? h('span', { class: 't', 'data-part': 'report-design' }, `on ${onParts.map(d => d.title).join(', ')}`) : null,
          sitName ? h('span', { class: 't', 'data-part': 'report-sitting' }, saidIn(sitName)) : null,
          hidden ? h('span', { class: 't' }, 'Hidden from the room') : null,
          hiddenMine ? h('span', { class: 't' }, 'Hidden by the host: only you and the hosts see it') : null,
          replyBtn(l, name),
          room.isHost ? h('button', { class: 'act', type: 'button', 'data-focus': `hide:${l.id}`, onclick: () => hide(l.id, !hidden) }, hidden ? 'Unhide' : 'Hide this report') : null,
          // Step 2 in the room: a keeper completes a handed-in report in its own card.
          // Not on a proposed report: a keeper's step 2 over a proposal would read as settling it, and nothing rules that.
          room.isKeeper && r.state === 'handed in' && !hidden && !r.proposed ? h('button', { class: 'act', type: 'button', 'data-act': 'complete', 'data-focus': `complete:${l.id}`, onclick: () => openComplete(l, r) }, 'Complete this report') : null),
        r.title ? h('div', { class: 'report-title' }, r.title) : null,
        r.description.trim() ? markdown(r.description, 'txt', { 'data-part': 'report-description' }, `said:${l.id}`, lineDoors) : null,
        r.proposed ? h('p', { class: 'sys', 'data-part': 'report-proposed-line' }, 'Proposed and not yet reviewed: this report, and any change it names, is not part of the world until a keeper accepts it.') : null,
        r.state === 'handed in' && !r.proposed ? h('p', { class: 'sys' }, 'Not completed yet: a host reads it next.') : null,
        r.state === 'completed'
          ? h('div', { class: 'report-changes', 'data-part': 'report-changes' }, h('div', { class: 'ph' }, 'What changed'),
            r.consequences.length ? h('ul', null, r.consequences.map(c => { const { words, address } = consequenceLine(c, room.world.id); return h('li', address ? { title: address, 'data-address': address } : null, words); })) : h('p', { class: 'sys' }, 'No changes written.'))
          : null,
        ...story,
        fileBlock(l.id, l.by)));
  }

  // -------------------------------------------------- a report's whole story, over the room (rebuilt only when it moved)
  let reportCardKey = '';
  /** Open a report's whole story over the room: an open element card gives way, and focus goes to the report's name. */
  function openReport(key: string): void {
    reportOpen = key;
    cardId = null;
    draw();
    reportCard.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }
  /**
   * Fold it: focus goes back to the line's own fold when the card or the line held it, else stays where it is. The
   * card is put away before the redraw, so focus lands once, never on the composer on the way (a phone's keyboard).
   */
  function closeReport(): void {
    const key = reportOpen;
    const a = document.activeElement;
    const had = reportCard.contains(a) || (a instanceof Element && a.closest('[data-act="report-fold"]') !== null);
    reportOpen = null;
    reportCard.hidden = true;
    reportCardKey = '';
    clear(reportCard);
    lines.inert = false;
    draw();
    if (!had || !key) return;
    const back = lines.querySelector<HTMLElement>(`[data-focus="report-fold:${CSS.escape(key)}"]`);
    if (back) back.focus({ preventScroll: true }); else focusBackFromCard();
  }
  function drawReportCard(ls: readonly Line[]): void {
    const at = reportOpen ? reportOpen.lastIndexOf(':') : -1;
    const id = reportOpen && at > 0 ? reportOpen.slice(0, at) : null;
    const l = id ? ls.find(x => x.id === id) : undefined;
    // A report that went, or moved to another state, folds; focus held in the card goes back.
    if (!l?.report || `${l.id}:${l.report.state}` !== reportOpen) {
      const had = reportCard.contains(document.activeElement);
      reportOpen = null;
      lines.inert = false;
      if (!reportCard.hidden || reportCardKey) { reportCard.hidden = true; reportCardKey = ''; clear(reportCard); }
      if (had) focusBackFromCard();
      return;
    }
    const r = l.report;
    const name = room.name(l.by);
    // The lines under the open card are out of reach: no covered Reply or Fold takes a key press.
    lines.inert = true;
    const key = JSON.stringify([l.id, r.state, r.title, l.text, name, l.at, doorsIn(l.text)]);
    if (key === reportCardKey) return;
    reportCardKey = key;
    const focused = focusIn(reportCard);
    const foldBtn = (where: string) => h('button', { class: 'btn quiet', type: 'button', 'data-act': 'report-card-fold', 'data-focus': `report-card:${where}`, onclick: () => closeReport() }, 'Fold');
    clear(reportCard,
      h('div', { class: 'ttl' },
        h('div', { class: 'ttl-words' }, h('h2', { tabindex: '-1' }, r.title || 'Report'),
          h('div', { class: 'kind' }, [name, hhmm(l.at), r.state === 'completed' ? 'the report as written' : `Report · ${r.state === 'other' ? (r.word || 'report') : r.state}`].filter(Boolean).join(' · '))),
        foldBtn('top')),
      markdown(l.text, 'txt repcard-story', { 'data-part': 'report-open-story', tabindex: '0', 'aria-label': 'The whole report' }, `open:${l.id}`, lineDoors),
      h('div', { class: 'repcard-foot' }, foldBtn('bottom')));
    reportCard.hidden = false;
    refocus(reportCard, focused);
  }

  /** A line's files under its text: what the world's list holds, then mine still on their way. */
  function fileBlock(lineId: string, lineBy: string): HTMLElement | null {
    const rows = room.files.onLine(lineId);
    const pend = room.files.pendingOn(lineId);
    if (!rows.length && !pend.length) return null;
    return h('div', { class: 'files' }, rows.map(r => fileRow(r, lineBy)), pend.map(pendingRow));
  }

  function fileRow(r: OwWorldFileRow, lineBy: string): HTMLElement {
    const by = adderOf(r, OWNER); // null: a former member, never the owner
    const img = room.files.preview(r);
    const pic = img
      ? h('button', { class: 'file-pic', type: 'button', 'aria-label': `Show ${r.name} full size`, onclick: () => {
        const url = room.files.previewUrl(r.id);
        if (!url) return;
        viewerImg.src = url;
        viewerImg.alt = r.name;
        viewer.showModal();
      } }, img)
      : room.files.wantsPreview(r) ? waitingBox(r) : null;
    return h('div', { class: 'file', 'data-file': r.id }, pic,
      h('div', { class: 'file-line' },
        h('span', { class: 'file-name' }, r.name),
        h('span', { class: 't' }, ` ${r.kind} · ${sizeWords(r.size)}${by !== lineBy ? ` · added by ${by === null ? 'a former member' : room.name(by)}` : ''}`),
        h('button', { class: 'act', type: 'button', 'data-act': 'download-file', onclick: async () => {
          try { await room.files.download(r); } catch (err) { notice(problemLine(err, 'downloading the file', 'read'), true); }
        } }, 'Download'),
        room.files.mayRemove(r, room.me, room.canWrite)
          ? h('button', { class: 'act', type: 'button', 'data-act': 'remove-file', onclick: async () => {
            if (!window.confirm(`Remove ${r.name} from this line? It is deleted from OnlyWorlds for everyone.`)) return;
            try { await room.files.remove(r); } catch (err) { notice(problemLine(err, 'removing the file'), true); }
          } }, 'Remove')
          : null));
  }

  /** A picture's box, drawn before it loads; it loads once it comes into view. */
  function waitingBox(r: OwWorldFileRow): HTMLElement {
    const box = h('div', { class: 'file-pic', 'aria-hidden': 'true' });
    room.files.watch(box, r);
    return box;
  }

  function pendingRow(p: Pending): HTMLElement {
    if (p.state === 'failed') {
      return h('div', { class: 'file failed', 'data-pending': String(p.key) },
        h('div', { class: 'file-line' }, h('span', { class: 'problem' }, p.problem ?? `${p.name} was not added.`),
          p.retry ? h('button', { class: 'act', type: 'button', onclick: () => room.files.again(p.key) }, 'Try again') : null,
          h('button', { class: 'act', type: 'button', onclick: () => room.files.drop(p.key) }, 'Drop')));
    }
    const state = h('span', { class: 't' }, progressWords(p));
    room.files.progressInto(p.key, state);
    return h('div', { class: 'file sending', 'data-pending': String(p.key) },
      h('div', { class: 'file-line' }, h('span', { class: 'file-name' }, p.name), state));
  }

  function nameForm(): HTMLElement {
    const input = h('input', { id: 'my-name', type: 'text', maxlength: 80 });
    return h('form', {
      class: 'card',
      hidden: true,
      onsubmit: async (e: Event) => {
        e.preventDefault();
        if (!input.value.trim()) return;
        try {
          await room.setMyName(input.value);
        } catch (err) {
          notice(problemLine(err, 'saving your name'), true);
        }
      },
    }, h('label', { for: 'my-name' }, 'What should the room call you? You choose it once; it is saved in this world as your own Character.'),
      h('div', { class: 'row' }, input, h('button', { class: 'btn std', type: 'submit' }, 'Save')));
  }

  /** The account PIN, asked in the room when none is kept; the room opens again to write with it. */
  function pinForm(): HTMLElement {
    const input = h('input', { id: 'room-pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: 4 });
    const keep = h('button', { class: 'btn std', type: 'submit' }, 'Keep') as HTMLButtonElement;
    return h('form', {
      class: 'card',
      hidden: true,
      'data-part': 'room-pin',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const pin = input.value.trim();
        if (!/^\d{4}$/.test(pin)) {
          notice('Your PIN is four digits.', true);
          return;
        }
        if (keep.disabled) return;
        keep.disabled = true;
        // Asked of keel before it is kept: a wrong PIN kept would be refused at every open.
        let ok: boolean;
        try {
          ok = await session.pinMatches(room.world.id, pin);
        } catch (err) {
          notice(problemLine(err, 'checking your PIN', 'read'), true);
          return;
        } finally {
          keep.disabled = false;
        }
        if (!input.isConnected) return; // the room was left while keel answered
        if (!ok) {
          notice('That PIN did not match your account. Nothing was kept.', true);
          return;
        }
        session.setPin(pin);
        // The room opens again to write with the PIN; a line typed before it comes along (files cannot).
        keepDraft(room.world.id, room.meBy, text.value);
        location.reload();
      },
    }, h('label', { for: 'room-pin' }, 'Writing here needs your account PIN, once: the four digits you chose on onlyworlds.com. It is kept in this browser.'),
      h('div', { class: 'row' }, input, keep));
  }

  async function hide(id: string, on: boolean, type = 'narrative') {
    try {
      await room.hide(type, id, on);
      redraw();
    } catch (err) {
      notice(problemLine(err, on ? 'hiding the line' : 'unhiding the line'), true);
    }
  }

  /**
   * The host bar is rebuilt only when what it shows moved: a press that straddles a rebuild
   * lands on a node that is gone, so a feed tick from someone else's line must not cost a
   * host's click (a walk lost a phase press that way).
   */
  let hostKey = '';
  function drawHost(): void {
    if (!room.isHost) { hostKey = ''; clear(host); return; }
    const s = room.sitting();
    const reading = room.browsing;
    const key = JSON.stringify([s?.id, s?.phase, s?.hearts, s?.specs, s?.voting, reading]);
    if (key === hostKey) return;
    hostKey = key;
    const start = h('button', { class: 'btn std', type: 'button', onclick: async () => {
      const when = new Date().toLocaleDateString([], { day: 'numeric', month: 'long' });
      hostOpen = true;
      try { await room.startSitting(`Sitting, ${when}`); } catch (err) { notice(problemLine(err, 'starting the sitting'), true); }
    } }, s ? 'Start a new sitting' : 'Start the first sitting');
    const sw = (which: keyof Switches, label: string) => s && h('button', {
      class: 'btn std', type: 'button', 'aria-pressed': String(s[which]),
      onclick: async () => { hostOpen = true; try { await room.setSwitch(which, !s[which]); } catch (err) { notice(problemLine(err, 'changing a switch'), true); } },
    }, `${label}: ${s[which] ? 'on' : 'off'}`);
    clear(host, h('div', { class: 'hostbar' },
      h('h3', null, 'Host'),
      s && reading ? h('div', { class: 'phases', 'aria-label': 'Phase' }, PHASES.map(p => h('span', { class: p.name === s.phase ? 'pp now' : 'pp' }, p.name))) : null,
      s && !reading ? h('div', { class: 'phases', role: 'group', 'aria-label': 'Phase' }, PHASES.map(p => h('button', {
        class: p.name === s.phase ? 'pp now' : 'pp', type: 'button', 'aria-pressed': String(p.name === s.phase),
        onclick: async () => { hostOpen = true; try { await room.setPhase(p.name); } catch (err) { notice(problemLine(err, 'moving the phase'), true); } },
      }, p.name))) : null,
      s && !reading ? h('div', { class: 'sw' }, sw('hearts', 'Hearts'), sw('specs', 'Specs shown'), sw('voting', 'Voting')) : null,
      h('div', { class: 'btns' }, start),
    ));
  }

  function drawWork(): void {
    const s = room.sitting();
    const charter = room.charter();
    const loose = charter ? [] : room.unmarkedCharters();
    const specs = room.specs();
    const shown = s?.specs || room.isHost ? specs : specs.filter(x => x.by === room.meBy);
    const mine = mySpec();
    const hearts = room.hearts();
    const score = room.tally();
    // An earlier sitting is a record: read it, change nothing in it.
    const live = room.canWrite && !room.browsing;
    if (!live && specOpen) specOpen = false;
    if (!room.canWrite && boardOpen) boardOpen = false;
    if (!room.canWrite && workOpen) workOpen = false;
    const voting = !!s?.voting && !room.browsing;
    // Picks belong to one sitting: a new sitting starts with none of the last one's.
    if (s?.id !== picksFor) { picks = []; picksFor = s?.id ?? null; }
    if (voting && !picks.length) picks = room.myVote()?.picks ?? [];

    const card = (spec: (typeof specs)[number]) => {
      const iHearted = hearts.some(x => x.by === room.meBy && x.target === spec.id);
      const pickAt = picks.indexOf(spec.id);
      return h('div', { class: spec.star ? 'card star' : 'card' },
        h('div', { class: 'ttl' }, h('h3', null, spec.title || 'Untitled', spec.star ? ' ★' : ''), spec.kind ? h('span', { class: 'chip' }, spec.kind) : null),
        h('div', { class: 'm' }, `${room.name(spec.by)} · ♡ ${spec.hearts}${room.isHost && score.has(spec.id) ? ` · ${score.get(spec.id)} points` : ''}`),
        spec.text ? h('p', null, spec.text) : null,
        h('div', { class: 'btns' },
          live && s?.hearts ? h('button', { class: 'btn std', type: 'button', 'aria-pressed': String(iHearted), onclick: async () => {
            try { await room.setHeart(spec.id, spec.title, !iHearted); } catch (err) { notice(problemLine(err, 'leaving a heart'), true); }
          } }, iHearted ? '♥ Hearted' : '♡ Heart') : null,
          live && voting ? h('button', { class: 'btn std', type: 'button', 'aria-pressed': String(pickAt >= 0), onclick: () => {
            picks = pickAt >= 0 ? picks.filter(id => id !== spec.id) : [...picks, spec.id].slice(0, 3);
            draw();
          } }, pickAt >= 0 ? `Pick ${pickAt + 1}` : 'Pick') : null,
          room.isHost && !room.browsing ? h('button', { class: 'btn quiet', type: 'button', onclick: async () => {
            try { await room.star(spec.id); } catch (err) { notice(problemLine(err, 'choosing the winner'), true); }
          } }, spec.star ? 'The winner' : 'Make it the winner') : null,
        ));
    };

    clear(work,
      // The views file's charter row leads with description, drawn open: the house rules are read, never folded.
      charter ? h('section', { class: 'card', 'data-part': 'house-rules' }, h('h3', null, charter.name || 'House rules'), h('p', null, charter.text)) : null,
      // A Law with supertype Charter and no mark is lore (the charter profile): the keeper names one to mark, in one
      // write; the parlor never picks, so each such Law gets its own button, named.
      !charter && loose.length && room.isKeeper ? h('div', { class: 'card', 'data-part': 'charter-offer' },
        h('p', { class: 'sys' }, loose.length === 1
          ? `This world has a Law with supertype Charter that is not marked as its charter, so the room does not show it as house rules.`
          : `This world has ${loose.length} Laws with supertype Charter, none marked as its charter, so the room shows no house rules. Mark the one that holds this world's rules.`),
        h('div', { class: 'btns' }, loose.map(c => h('button', { class: 'btn quiet', type: 'button', onclick: async () => {
          try { await room.markCharter(c.id); } catch (err) { notice(problemLine(err, 'marking the charter'), true); }
        } }, `Mark ${c.name.trim() || 'Untitled'}${loose.filter(o => o.name.trim() === c.name.trim()).length > 1 ? ` (${c.text.replace(/\s+/g, ' ').trim().slice(0, 40) || c.id.slice(0, 8)})` : ''} as this world's charter`)))) : null,
      !s ? h('div', { class: 'empty' }, h('h3', null, 'No sitting yet'), h('p', null, room.isHost ? 'Start the first sitting when people are here.' : 'The host has not started a sitting. The room is open: say hello.')) : null,
      s && !room.isHost ? h('div', { class: 'phases', 'aria-label': 'Phase' }, PHASES.map(p => h('span', { class: p.name === s.phase ? 'pp now' : 'pp' }, p.name))) : null,
      s && !room.isHost ? h('div', { class: 'sw' },
        h('span', { class: s.hearts ? 'chip on' : 'chip' }, `Hearts: ${s.hearts ? 'on' : 'off'}`),
        h('span', { class: s.specs ? 'chip on' : 'chip' }, `Specs shown: ${s.specs ? 'on' : 'off'}`),
        h('span', { class: s.voting ? 'chip on' : 'chip' }, `Voting: ${s.voting ? 'open' : 'closed'}`)) : null,
      voting && live ? h('div', { class: 'hostbar' },
        h('div', null, picks.length ? `Your picks: ${picks.map((id, i) => `${i + 1}. ${specs.find(x => x.id === id)?.title ?? '?'}`).join('  ')}` : 'Pick up to three, in order.'),
        h('div', { class: 'btns' }, h('button', { class: 'btn entry', type: 'button', disabled: !picks.length, onclick: async () => {
          try {
            const sent = await room.vote(picks);
            notice(sent ? 'Your vote is in. You can change it while voting is open.' : 'Voting has closed, so your vote was not sent.', !sent);
          } catch (err) { notice(problemLine(err, 'sending your vote'), true); }
        } }, room.myVote() ? 'Change my vote' : 'Send my vote'))) : null,
      h('div', { class: 'ph' }, `Specs · ${shown.length}${!s?.specs && !room.isHost && specs.length > shown.length ? ' shown (the others show when the host turns specs on)' : ''}`),
      shown.map(card),
      // While voting, the vote is the screen's one Entry.
      live && !specOpen ? h('button', { class: voting ? 'btn std' : 'btn entry', type: 'button', onclick: () => {
        specOpen = true;
        specTitle.value = mine?.title ?? '';
        specText.value = mine?.text ?? '';
        // A kind is needed for a new spec; an old one with none (February's) may stay without.
        for (const r of kindRadios) { r.checked = r.value === mine?.kind; r.required = !mine || !!mine.kind; }
        draw();
        specTitle.focus();
      } }, mine ? 'Edit your spec' : 'Add your spec') : null,
    );
  }

  /**
   * The board is rebuilt only when what it shows moved, as the host bar is: a press on Answer
   * or Done must not land on a card a feed tick just replaced.
   */
  let boardKey = '';
  function drawBoard(): void {
    const entries = room.board();
    // Each entry's answers counted in one pass over the lines, as answers() counts them (the climb walks every chain once).
    const counts = room.answerCounts(entries.map(e => e.id));
    const view = entries.map(e => ({
      e, mine: room.canRetire(e.by), hidden: room.hidden.has(e.id) || (!room.isHost && e.el.hidden === true),
      who: e.waitsOn ? room.characterName(e.waitsOn) : 'anyone', by: room.name(e.by), answers: counts.get(e.id) ?? 0,
    }));
    const key = JSON.stringify([view.map(v => [v.e.id, v.e.title, v.e.text, v.e.colour, v.mine, v.hidden, v.who, v.by, v.answers]),
      room.canWrite, room.isHost, boardOpen]);
    if (key === boardKey) return;
    boardKey = key;
    clear(board,
      h('p', { class: 'sys' }, 'What waits on someone, one entry each.'),
      view.length ? view.map(({ e, hidden, who, by, answers }) => h('div', { class: `card bentry${hidden ? ' hidden' : ''}` },
        h('div', { class: 'ttl' }, e.colour ? h('span', { class: `chip c-${e.colour}` }, COLOUR_WORD[e.colour]) : null, h('h3', null, e.title || 'Untitled')),
        h('div', { class: 'm' }, [`Waits on ${who}`, `raised by ${by}`, e.colour ? COLOUR_HINT[e.colour] : ''].filter(Boolean).join(' · ')),
        e.text ? h('p', null, e.text) : null,
        answers || hidden ? h('div', { class: 'm' }, [answers ? `${answers} answer${answers === 1 ? '' : 's'} in the room` : '',
          hidden ? (room.isHost ? 'Hidden from the room' : 'Hidden by the host: only you and the hosts see it') : ''].filter(Boolean).join(' · ')) : null,
        h('div', { class: 'btns' },
          room.canWrite ? h('button', { class: 'btn std', type: 'button', onclick: () => {
            replyTo = { id: e.id, title: e.title || 'Untitled', link: 'parent_narrative' };
            drawReply();
            // An answer goes to the team chat: from a seat's room, the composer moves there, saying so.
            toTeamChat('An answer goes to the team chat: the composer moved there.');
            if (mq.matches) phoneTab('room');
            text.focus();
          } }, 'Answer') : null,
          room.canRetire(e.by) ? h('button', { class: 'btn quiet', type: 'button', onclick: async () => {
            try { await room.done(e.id); } catch (err) { notice(problemLine(err, 'taking the entry off the board'), true); }
          } }, 'Done: take it off the board') : null,
          room.isHost ? h('button', { class: 'btn quiet', type: 'button', onclick: () => hide(e.id, !hidden) }, hidden ? 'Unhide' : 'Hide') : null,
        )))
        : h('div', { class: 'empty' }, h('h3', null, 'Nothing waits'), h('p', null, 'When something waits on someone, put it here so it is not lost in the room.')),
      room.canWrite && !boardOpen ? h('div', { class: 'btns' }, h('button', { class: 'btn entry', type: 'button', onclick: openBoardForm }, 'Put something on the board')) : null,
    );
  }

  /** The work list, rebuilt only when what it shows moved (as the board). */
  let workKey = '';
  let deleting: string | null = null;
  // -------------------------------------------------- designs (2026-11-18)
  let designKey = '';
  const DESIGN_WORD = { 'in design': 'In design', locked: 'Locked' } as const;
  function drawDesigns(): void {
    // The parts this draw read, and their answers counted in one pass over the lines (the gate's S1).
    const counts = partsNow.length ? room.answerCounts(partsNow.map(p => p.id)) : new Map<string, number>();
    // The biggest design first (the most parts under it at the top).
    const folds = bySize(designFolds(partsNow));
    // Rebuilt only when what it shows moved, so a feed tick never eats an Answer press or a fold (the gate's S8).
    const key = JSON.stringify([folds.map(f => [f.design.id, f.parts.map(p => p.id)]),
      partsNow.map(p => [p.id, p.title, p.state, p.type, counts.get(p.id) ?? 0, firstLine(p.el), room.hidden.has(p.id) || p.el.hidden === true, room.cardable(p.id)]),
      room.canWrite, room.isHost, [...openDesigns], replyTo && isDesignReply(replyTo) ? replyTo.id : null, room.names]);
    if (key === designKey) return;
    if (designMarks.held()) return;
    designKey = key;
    const focused = designMarks.before();
    const focusedName = focusIn(designList);
    const answering = (p: DesignPart) => !!replyTo && isDesignReply(replyTo) && replyTo.id === p.id;
    const answer = (p: DesignPart) => room.canWrite ? h('button', { class: 'btn std ans', type: 'button', 'data-focus': `design-answer:${p.id}`, 'aria-pressed': String(answering(p)), onclick: () => {
      // Pressed again while it is the one answered: the composer is where the answer is written.
      if (answering(p)) { if (mq.matches) phoneTab('room'); text.focus(); return; }
      replyTo = { id: p.id, title: p.title, link: designLink(p) };
      drawReply();
      // An answer goes to the team chat: from a seat's room, the composer moves there, saying so. A hidden part is said
      // once, with it: everyone reads the answer, and only those served the part see what it names.
      const note = hiddenAnswerNote(p, room.hidden, room.isHost);
      const moved = space !== 'team';
      toTeamChat(note ? `An answer goes to the team chat: the composer moved there. ${note}` : 'An answer goes to the team chat: the composer moved there.');
      if (note && !moved) notice(note);
      if (mq.matches) phoneTab('room');
      text.focus();
    } }, answering(p) ? 'Answering' : 'Answer') : null;
    const answers = (p: DesignPart) => { const n = counts.get(p.id) ?? 0; return n ? h('span', { class: 'c' }, `${n} answer${n === 1 ? '' : 's'}`) : null; };
    // A part's name reads its first line under the pointer and on focus, and opens its card on a press.
    // A part with no card for this seat (a room's Spec, a reading aid in design, a row served hidden to a seat that is no
    // keeper) reads its name as text, never a press that opens nothing.
    const name = (p: DesignPart, cls: string) => tipped(room.cardable(p.id)
      ? h('button', { class: cls, type: 'button', 'data-focus': `design-name:${p.id}`, 'data-el': p.id, onclick: () => openCard(p.id) }, kindBody(p.type, cls === 'n' ? 20 : 18), p.title)
      : h('span', { class: cls, 'data-el': p.id }, kindBody(p.type, cls === 'n' ? 20 : 18), p.title), p.el);
    const state = (p: DesignPart) => h('span', { class: `pill ${p.state === 'locked' ? 's-done' : 's-open'}` }, DESIGN_WORD[p.state]);
    // A hidden part (a keeper reads it; its maker too) is marked as the Work tab marks hidden work.
    const hid = (p: DesignPart): boolean => isHiddenPart(p, room.hidden);
    const hidWords = (p: DesignPart) => hid(p)
      ? h('span', { class: 'c', 'data-part': 'design-hidden' }, room.isHost ? 'Hidden from the room' : 'Hidden by the host: only you and the hosts see it') : null;
    clear(designList,
      h('p', { class: 'sys' }, 'The designs this world holds, in design and locked. Answer one to talk about it here: what you send names it, and its talk gathers under it.'),
      ...folds.map(({ design: d, parts }) => {
        const open = openDesigns.has(d.id);
        const size = parts.length;
        // A design with parts reads as a parent: its fold drawn as a button, its count of parts a badge.
        return h('div', { class: `design${size ? ' parent' : ''}${open ? ' open' : ''}`, 'data-fold': d.id },
          h('div', { class: `des${hid(d) ? ' hidden' : ''}`, 'data-design': d.id },
            size ? h('button', { class: 'fold2', type: 'button', 'aria-expanded': String(open), 'aria-label': `${open ? 'Fold' : 'Unfold'} ${d.title}`, 'data-focus': `design-fold:${d.id}`, onclick: () => {
              if (open) openDesigns.delete(d.id); else openDesigns.add(d.id);
              draw();
            } }, chevron(open)) : h('span', { class: 'fold2 none', 'aria-hidden': 'true' }),
            name(d, 'n'),
            h('span', { class: size ? 'pc' : 'c', 'data-part': 'part-count' }, size ? `${size} ${size === 1 ? 'part' : 'parts'}` : 'no parts'),
            answers(d), hidWords(d), state(d),
            designMarks.mark(elementPlan(d.el, 'Untitled'), `design:${d.id}`),
            answer(d)),
          open ? parts.map(p => h('div', { class: `part${hid(p) ? ' hidden' : ''}`, 'data-design': p.id },
            name(p, 'pn'), answers(p), hidWords(p), state(p),
            designMarks.mark(elementPlan(p.el, 'Untitled'), `design:${p.id}`),
            answer(p))) : null);
      }));
    designMarks.after(focused);
    if (!focused) refocus(designList, focusedName);
  }

  function drawWorkItems(): void {
    // Whom it is for: its person and the Titles whose holders it is for (x_packet_for); neither is no one, never everyone.
    const whoOf = (w: { forWho: string | null; forTitles: string[] }) => [
      ...(w.forWho ? [room.characterName(w.forWho)] : []),
      ...w.forTitles.map(t => `whoever holds ${room.elementName(t) ?? 'a Title'}`),
    ].join(' or ');
    const items = room.work();
    // Each item's answers counted in one pass over the lines, as answers() counts them.
    const counts = room.answerCounts(items.map(w => w.id));
    const view = items.map(w => ({
      w, can: room.canRetire(w.by), hidden: room.hidden.has(w.id) || (!room.isHost && w.el.hidden === true),
      who: whoOf(w), addr: room.addressOf(w), by: room.name(w.by), answers: counts.get(w.id) ?? 0,
      els: w.elements.map(x => ({ ...x, name: x.here ? room.elementName(x.id) : null, opens: x.here && room.cardable(x.id) })),
      // One name per taker: a double take from two tabs is one person (the Take gate's T2-G1).
      takers: [...new Set(w.takes.map(t => t.by))].map(by => room.name(by)), mine: room.hasTaken(w.id),
      // Who asked (x_packet_from, by askerOf), named as the room names a Character; nothing when it names none.
      asker: w.askedBy ? room.characterName(w.askedBy) : null,
      offers: workOffers(w),
      // For a keeper: a completed report answers an item still open work (a lost answer, a closed tab, another tool's report).
      reported: room.isKeeper && isOpenWork(w.el) && room.reportsAnswering(w.id).some(l => l.report?.state === 'completed' && !l.report.proposed && l.report.answers.includes(w.id)),
    }));
    // For you first, then for others, then addressed to no one; a heading only when there is more than one group.
    const GROUP = { mine: 'For you', others: 'For others', none: 'Not addressed to anyone' } as const;
    const grouped = <T extends { addr: keyof typeof GROUP }>(rows: T[], card: (r: T) => HTMLElement): HTMLElement[] => {
      const order = (['mine', 'others', 'none'] as const).filter(g => rows.some(r => r.addr === g));
      return order.flatMap(g => [...(order.length > 1 ? [h('h3', { class: 'wgroup' }, GROUP[g])] : []), ...rows.filter(r => r.addr === g).map(card)]);
    };
    const key = JSON.stringify([view.map(v => [v.w.id, v.w.title, v.w.text, v.w.state, v.w.proposed, v.w.doubt, v.can, v.hidden, v.who, v.addr, v.by, v.answers, v.els, v.takers, v.mine, v.asker, v.offers, v.reported]),
      room.canWrite, room.isHost, room.needsName(), workOpen, deleting, addressed, landed, room.names]);
    if (key === workKey) return;
    // An open fan-out (or its toast) holds the rebuild; the key stays old, so it runs once the fan-out settles.
    if (workMarks.held()) return;
    workKey = key;
    const focused = workMarks.before();
    const focusedName = focusIn(workList);
    // The address's item: said not here only once the room's read is whole and the item is not among those served.
    const notHere = !!addressed && landed && !view.some(v => v.w.id === addressed);
    clear(workList,
      h('p', { class: 'sys' }, 'Work on this world: each item says what it is about, and opens in the room when you answer it.'),
      notHere ? h('p', { class: 'problem', 'data-part': 'work-not-here', tabindex: '-1' }, WORK_NOT_HERE) : null,
      view.length ? grouped(view, ({ w, can, hidden, who, by, answers, els, takers, mine, asker, offers, reported }) => h('div', { class: `card witem${w.state === 'done' ? ' done' : ''}${hidden ? ' hidden' : ''}${w.id === addressed ? ' here' : ''}`, 'data-state': workStateKey(w.state), 'data-work': w.id,
        ...(w.id === addressed ? { 'data-here': 'true', 'data-focus': `work:${w.id}`, tabindex: '-1' } : {}) },
        h('div', { class: 'ttl' }, h('span', { class: `chip s-${workStateKey(w.state)}` }, WORK_STATE_WORD[workStateKey(w.state)]), w.proposed ? h('span', { class: 'chip prop' }, 'Proposed') : null,
          w.doubt ? h('span', { class: 'chip prop', 'data-part': 'work-doubt' }, 'Review mark unreadable') : null,
          h('h3', null, w.title || 'Untitled')),
        h('div', { class: 'm', 'data-part': 'for' }, `${who ? `For ${who}` : 'Not addressed to anyone'} · made by ${by}`),
        asker ? h('div', { class: 'm', 'data-part': 'asked-by' }, `Asked by ${asker}`) : null,
        // A standing list, or no state: said, and nothing offered to take or set done.
        workStateLine(w.state) ? h('div', { class: 'm', 'data-part': 'state-line' }, workStateLine(w.state)) : null,
        // Who took it, by the takes' makers (contract T2): only open work keeps its takes (readWork).
        takers.length ? h('div', { class: 'm', 'data-part': 'taken-by' }, `Taken by ${takers.join(', ')}`) : null,
        w.text ? h('p', null, w.text) : null,
        els.length ? h('ul', { class: 'about' }, els.map(x => h('li', null,
          // An element the room holds reads its first line under the pointer and on focus, and opens its card on a press,
          // where this seat has a card for it.
          x.name !== null && x.opens
            ? tipped(h('button', { class: 'chip el', type: 'button', 'data-el': x.id, 'data-focus': `work-el:${w.id}:${x.id}`, onclick: () => openCard(x.id) }, `${x.name} · ${typeWord(x.type, room.els.get(x.id))}`), room.els.get(x.id))
            : h('span', { class: 'chip el' }, !x.here ? `In another world · ${typeWord(x.type)}` : x.name === null ? `Missing · ${typeWord(x.type)}` : `${x.name} · ${typeWord(x.type, room.els.get(x.id))}`),
          // A Missing element or one in another world has no page here to open. The mark takes the element
          // the room holds, its own type and body, never the type a packet claims for it.
          x.here && x.name !== null && room.els.get(x.id)
            ? workMarks.mark(elementPlan(room.els.get(x.id)!, 'Untitled'), `work:${w.id}:${x.id}`) : null,
          x.reason ? h('span', { class: 'why' }, x.reason) : null))) : null,
        answers || hidden ? h('div', { class: 'm' }, [answers ? `${answers} answer${answers === 1 ? '' : 's'} in the room` : '',
          hidden ? (room.isHost ? 'Hidden from the room' : 'Hidden by the host: only you and the hosts see it') : ''].filter(Boolean).join(' · ')) : null,
        reported ? h('div', { class: 'm', 'data-part': 'reported' }, 'A completed report answers this item: Mark done once the work is there.') : null,
        w.id === addressed && !room.canWrite ? h('div', { class: 'm', 'data-part': 'work-read-only' }, WORK_READ_ONLY) : null,
        deleting === w.id
          ? h('div', { class: 'btns' }, h('span', { class: 'sys' }, 'Delete this work item for everyone?'),
            h('button', { class: 'btn std', type: 'button', onclick: async () => {
              deleting = null;
              try { await room.deleteWork(w.id); } catch (err) { notice(problemLine(err, 'deleting the work item'), true); }
              redraw();
            } }, 'Delete it'),
            h('button', { class: 'btn quiet', type: 'button', onclick: () => { deleting = null; draw(); } }, 'Keep it'))
          : h('div', { class: 'btns' },
            room.canWrite ? h('button', { class: 'btn std', type: 'button', onclick: () => {
              replyTo = { id: w.id, title: w.title || 'Untitled', link: 'relations' };
              drawReply();
              // An answer goes to the team chat: from a seat's room, the composer moves there, saying so.
              toTeamChat('An answer goes to the team chat: the composer moved there.');
              if (mq.matches) phoneTab('room');
              text.focus();
            } }, 'Answer') : null,
            room.canWrite && offers.take && !room.needsName() ? h('button', { class: 'btn std', type: 'button', onclick: async (e: Event) => {
              (e.currentTarget as HTMLButtonElement).disabled = true;
              try { await (mine ? room.release(w.id) : room.take(w.id)); } catch (err) {
                notice(err instanceof ItemMoved ? 'That work item changed meanwhile: it is gone, or no longer open work. Nothing was taken.'
                  : problemLine(err, mine ? 'releasing the work item' : 'taking the work item'), true);
              }
              // Rebuilt even when nothing moved, so a failed press gives its button back (the Take gate's T4-G1).
              workKey = '';
              redraw();
            } }, mine ? 'Release' : 'Take') : null,
            can && (offers.markDone || offers.reopen) ? h('button', { class: 'btn quiet', type: 'button', onclick: async () => {
              try { await room.setWorkState(w.id, offers.reopen ? 'open' : 'done'); } catch (err) {
                notice(err instanceof ItemMoved ? 'That work item changed since you opened it, or it is gone. Nothing was changed: look again, then try.'
                  : problemLine(err, 'changing the work item'), true);
              }
            } }, offers.reopen ? 'Reopen' : 'Mark done') : null,
            can ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { deleting = w.id; draw(); } }, 'Delete') : null,
            room.isHost ? h('button', { class: 'btn quiet', type: 'button', onclick: () => hide(w.id, !hidden, 'relation') }, hidden ? 'Unhide' : 'Hide') : null,
          )))
        : h('div', { class: 'empty' }, h('h3', null, 'No work yet'), h('p', null, 'A work item names what needs doing and the elements it is about, so anyone in the room can pick it up.')),
      room.canWrite && !workOpen ? h('div', { class: 'btns' }, h('button', { class: 'btn entry', type: 'button', onclick: openWorkForm }, 'Add a work item')) : null,
    );
    workMarks.after(focused);
    if (!focused) refocus(workList, focusedName);
  }

  /**
   * The world's recent changes (shape A of the Changes mock, 2026-11-18): one row per element with its last change, newest first,
   * the day said where it turns. A row: the kind's body, the name (a button that opens its card), "changed by X ·
   * through Y", and a quiet "made by" line where the maker is another seat or another day. A removed element is struck
   * and opens nothing, its name as kept at the removal (the kind's word where none was kept). Drawn only when it moved.
   */
  let changesKey = '';
  const dayOf = (iso: string): string => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toDateString(); };
  const dateWord = (iso: string): string => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
  function dayWords(iso: string): string {
    const today = new Date();
    const yday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const d = dayOf(iso);
    return d === today.toDateString() ? 'Today' : d === yday.toDateString() ? 'Yesterday' : dateWord(iso);
  }
  function drawChanges(): void {
    const rows = room.changes().map(c => {
      const who = c.by ? room.name(c.by) : null;
      const ai = !!c.by && room.isAi(c.by, c.el.changed_via);
      // "made by" only where it says something the change does not: another seat, or another day.
      const maker = !c.removed && !c.made && c.madeBy && c.madeAt && (c.madeBy !== c.by || dayOf(c.madeAt) !== dayOf(c.at))
        ? { who: room.name(c.madeBy), when: dayOf(c.madeAt) === dayOf(c.at) ? `at ${hhmm(c.madeAt)}` : dayWords(c.madeAt) === 'Yesterday' ? 'yesterday' : `on ${dateWord(c.madeAt)}` }
        : null;
      // Only where this seat has a card for it (a keeper's proposed row too): never a press that opens nothing.
      const opens = !c.removed && room.cardable(c.id);
      return { c, who, ai, door: doorLine(c.el), fresh: isAfter(c.at, seenBefore), maker, opens, day: dayWords(c.at) };
    });
    const key = JSON.stringify([rows.map(r => [r.c.id, r.c.name, r.c.at, r.c.removed, r.c.type, r.who, r.ai, r.door, r.fresh, r.maker, r.opens, r.day]), cardId, room.names]);
    if (key === changesKey) return;
    // An open fan-out (or its toast) holds the rebuild; the key stays old, so it runs once the fan-out settles.
    if (changeMarks.held()) return;
    changesKey = key;
    const focused = changeMarks.before();
    const focusedName = focusIn(changeList);
    const items: HTMLElement[] = [];
    let lastDay = '';
    for (const { c, who, ai, door, fresh, maker, opens, day } of rows) {
      if (day !== lastDay) { items.push(h('li', { class: 'day', 'data-part': 'change-day' }, day)); lastDay = day; }
      const kind = typeWord(c.type, c.el);
      const verb = c.removed ? 'removed' : c.made ? 'made' : 'changed';
      const said = [who ? `${verb} by ${who}` : verb, door ?? ''].filter(Boolean).join(' · ');
      const name = c.removed
        ? (c.name !== null
          ? h('span', { class: 'nm gone', 'data-part': 'change-gone', title: `${c.name}: removed, so it has no card` }, c.name)
          : h('span', { class: 'nm gone anon', 'data-part': 'change-gone', title: `${kind}, removed: no name was kept for it, and it has no card` }, kind))
        : opens
          ? tipped(h('button', { class: 'nm', type: 'button', 'data-el': c.id, 'data-focus': `change-name:${c.id}`, 'aria-pressed': String(cardId === c.id),
            'aria-label': `${c.name ?? 'Untitled'}, ${kind}: open its card`, onclick: () => openCard(c.id) }, c.name ?? 'Untitled'), room.els.get(c.id))
          : h('span', { class: 'nm' }, c.name ?? 'Untitled');
      items.push(h('li', { class: `ch${c.removed ? ' removed' : ''}${ai ? ' ai' : ''}`, 'data-change': c.id },
        h('span', { class: c.removed ? 'kb gone' : 'kb' }, kindBody(c.type, 24)),
        h('div', { class: 'mid' },
          h('div', { class: 'l1' }, name, fresh ? h('span', { class: 'chip on' }, 'New') : null,
            !c.removed ? changeMarks.mark(elementPlan({ ...c.el, id: c.id, type: c.type, name: c.name ?? 'Untitled' }, 'Untitled'), `change:${c.id}`) : null,
            h('span', { class: 'tm' }, hhmm(c.at))),
          h('div', { class: 'l2' }, who ? seatBody(who, ai, false, 16) : null, h('span', { class: 'tx', 'data-part': 'change-by', title: said }, said)),
          maker ? h('div', { class: 'l3', 'data-part': 'change-made' }, h('span', { class: 'tx' }, `made by ${maker.who} ${maker.when}`)) : null)));
    }
    clear(changeList,
      h('p', { class: 'sys' }, seenBefore ? 'What changed in the world, newest first; new since you last opened the room are marked.' : 'What changed in the world, newest first.'),
      rows.length ? h('ul', { class: 'changes' }, items)
        : h('div', { class: 'empty' }, h('h3', null, 'Nothing yet'), h('p', null, 'When someone adds to the world or changes it, it shows here.')),
    );
    changeMarks.after(focused);
    if (!focused) refocus(changeList, focusedName);
  }

  // A fan-out that settled lets its panel's held rebuild run.
  const onSettled = (): void => redraw();
  root.addEventListener(WAYMARK_SETTLED, onSettled);
  // Safari gives no focus to a control a mouse presses: the room gives it, before the press's own handler runs, so a
  // card knows what opened it and gives the focus back there, as in every other browser.
  const onPressFocus = (e: MouseEvent): void => {
    // Only a person's press: a script's click (a download's link) never moves the focus.
    if (!e.isTrusted) return;
    const el = e.target instanceof Element ? e.target : null;
    // A choice pressed by its words: the choice takes the focus, as a press on the choice itself.
    const held = el?.closest('label')?.control;
    const choice = held instanceof HTMLInputElement && (held.type === 'radio' || held.type === 'checkbox') ? held : null;
    const t: Element | null = choice ?? el?.closest('button, [role="button"][tabindex], a[href], input[type="radio"], input[type="checkbox"]') ?? null;
    if (t instanceof HTMLElement || t instanceof SVGElement) {
      if (t !== document.activeElement && !t.contains(document.activeElement)) t.focus({ preventScroll: true });
    }
  };
  root.addEventListener('click', onPressFocus, true);
  const off = room.feed.subscribe(redraw);
  draw();
  function leave(): void {
    if (gone) return;
    gone = true;
    window.removeEventListener('beforeunload', onLeavePage);
    document.removeEventListener('keydown', onKey);
    cardDoor?.dispose();
    designMarks.dispose();
    off();
    root.removeEventListener(WAYMARK_SETTLED, onSettled);
    root.removeEventListener('click', onPressFocus, true);
    workMarks.dispose();
    changeMarks.dispose();
    worldMark.dispose();
    mq.removeEventListener('change', onWidth);
    room.close();
  }
  return leave;
}
