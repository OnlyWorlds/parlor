/**
 * The room profile's `hang_cases` (schema-dist v0.34.1-dist.151, `fixtures/room.fixture.json`, its bytes as released,
 * checked by sha256 below): what a line in a world's room hangs on, and the sitting it was said in. Each case's elements
 * go into a Room as its feed, and every answer is read through the parlor's own readers, the ones its screens draw:
 * a line's talks are the ids whose `Room.answers` holds it (and `Room.answerCounts` counts it), each typed as the room
 * reads that id (a board entry by `Room.board`, a work item by `Room.work`, an Object or a Construct by the field of a
 * line that names it); its sitting is the held sitting whose `linesOfSitting` holds it, as `Room.lines` shows a
 * workshop world's sitting. The fourth talk case's work item and the message profile's thread of a board entry are read
 * the same way.
 */
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
  };
});

import { talksOf, type OwMe, type OwV2Client } from '@onlyworlds/sdk';
import { Room } from './room';
import { roomRole } from './roster';
import { threadsByRoot } from './crew';
import { hangsOf, linesOfSitting, readLines, type El } from './shapes';
import room from './fixtures/room.fixture.json';
import message from './fixtures/message.fixture.json';

const SHA256 = '0cd64123cde4c929d7597c36efba8bb9d732792e307cbdfb048fb48c13d8e686';

type Any = Record<string, unknown>;
type Talk = { type: string; id: string };
type Want = { line: string; talks: Talk[]; sitting: string | null };
type Case = { name: string; elements: Any[]; want: Want[] };

const WORLD = '0199c3a1-7b2e-7c3d-8e4f-5a6b7c8d9e0f';
const CASES = (room as unknown as { hang_cases: Case[] }).hang_cases;

/** A Room whose feed holds these elements, opened by the world's owner (every element served whole). */
function ownerRoom(els: readonly Any[]): Room {
  const R = Room as unknown as new (w: unknown, c: OwV2Client, mine: () => boolean) => Room;
  const r = new R({ id: WORLD, name: 'Hang ground' }, {} as OwV2Client, () => true);
  r.me = { role: 'owner', scope: 'write', membership: null } as unknown as OwMe;
  r.role = roomRole('owner');
  for (const el of els) if (el && typeof el === 'object' && typeof el.id === 'string') (r.els as Map<string, El>).set(el.id, el as unknown as El);
  return r;
}

/** Every id a case's elements carry or name: the ids a talk could be on. */
function candidates(els: readonly Any[]): string[] {
  const ids = new Set<string>();
  const add = (v: unknown) => { if (typeof v === 'string' && v) ids.add(v); };
  for (const el of els) {
    add(el.id);
    add(el.parent_narrative);
    for (const f of ['relations', 'objects', 'constructs', 'events']) if (Array.isArray(el[f])) (el[f] as unknown[]).forEach(add);
  }
  return [...ids];
}

/** A talk's type as the room reads its id; an id the room reads as none of the four says so, and fails the case. */
function typer(r: Room, els: readonly Any[]): (id: string) => string {
  const board = new Set(r.board().map(b => b.id));
  const work = new Set(r.work().map(w => w.id));
  const parts = new Map<string, string>();
  for (const el of els) for (const t of talksOf(el)) if (!parts.has(t.id)) parts.set(t.id, t.type);
  return id => (board.has(id) ? 'board' : work.has(id) ? 'work_item' : parts.get(id) ?? `none:${id}`);
}

/** Each line's talks through Room.answers, with Room.answerCounts held to the same count. */
function talksBy(r: Room, els: readonly Any[]): Map<string, Talk[]> {
  const ids = candidates(els);
  const type = typer(r, els);
  const counts = r.answerCounts(ids);
  const out = new Map<string, Talk[]>();
  for (const id of ids) {
    const lines = r.answers(id);
    expect({ id, count: counts.get(id) }).toEqual({ id, count: lines.length });
    for (const l of lines) out.set(l.id, [...(out.get(l.id) ?? []), { type: type(id), id }]);
  }
  return out;
}

/** Each line's sittings: the held sittings whose linesOfSitting holds it, as Room.lines reads a workshop world's. */
function sittingsBy(r: Room): Map<string, string[]> {
  const all = r.sittings();
  const lines = readLines(r.els.values());
  const out = new Map<string, string[]>();
  for (const s of all) for (const l of linesOfSitting(lines, all, s.id)) out.set(l.id, [...(out.get(l.id) ?? []), s.id]);
  return out;
}

const keys = (ts: readonly Talk[]) => [...new Set(ts.map(t => `${t.type}|${t.id}`))].sort();

describe('the room fixture (serial 151)', () => {
  it('is vendored as released, with its 26 hang cases', async () => {
    // Node's own modules by a specifier the type check does not resolve: the app's types carry no Node.
    const fsName = 'node:fs';
    const cryptoName = 'node:crypto';
    const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync(p: URL): Uint8Array };
    const { createHash } = (await import(/* @vite-ignore */ cryptoName)) as {
      createHash(a: string): { update(b: Uint8Array): { digest(e: string): string } };
    };
    const bytes = readFileSync(new URL('./fixtures/room.fixture.json', import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(SHA256);
    expect(CASES).toHaveLength(26);
  });
});

describe('room hang_cases: each line\'s talks (Room.answers) and sitting (linesOfSitting)', () => {
  for (const c of CASES) {
    describe(c.name, () => {
      for (const w of c.want) {
        it(`${w.line.slice(-4)}: talks`, () => {
          const r = ownerRoom(c.elements);
          expect(keys(talksBy(r, c.elements).get(w.line) ?? [])).toEqual(keys(w.talks));
        });
        it(`${w.line.slice(-4)}: sitting`, () => {
          const r = ownerRoom(c.elements);
          expect(sittingsBy(r).get(w.line) ?? []).toEqual(w.sitting === null ? [] : [w.sitting]);
        });
      }
    });
  }
});

describe('room hang_cases: hangsOf, the reading under Room.answers, typed as the fixture types a talk', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const hangs = hangsOf(c.elements as unknown as El[]);
      for (const w of c.want) expect({ line: w.line, talks: keys(hangs.get(w.line) ?? []) }).toEqual({ line: w.line, talks: keys(w.talks) });
      // Only the room's lines hang on anything: every element hangsOf answers for is a line the case lists.
      expect([...hangs.keys()].sort()).toEqual(c.want.map(w => w.line).sort());
    });
  }
});

describe('what a workshop world shows (Room.lines): a sitting by its mark, the world\'s room in the live room', () => {
  const S1 = 's-1', S2 = 's-2';
  const sit = (id: string, at: string): Any => ({ id, type: 'event', supertype: 'Sitting', subtype: 'Arrive', name: id, x_room_of: WORLD, created_at: at });
  const ln = (id: string, mark: string, at: string, parent?: string): Any => ({ id, type: 'narrative', supertype: 'Message', name: id, story: id, x_room_of: mark, created_at: at, ...(parent ? { parent_narrative: parent } : {}) });
  const els = [
    sit(S1, '2026-12-05T09:00:00Z'), sit(S2, '2026-12-05T11:00:00Z'),
    ln('a', S1, '2026-12-05T09:10:00Z'),
    // The world's mark inside the first sitting's hour, and a reply with the world's mark under a line of the second.
    ln('w', WORLD, '2026-12-05T09:20:00Z'),
    ln('b', S2, '2026-12-05T11:10:00Z'),
    ln('r', WORLD, '2026-12-05T11:20:00Z', 'b'),
    // Marked with a sitting the room does not hold.
    ln('g', 's-gone', '2026-12-05T11:30:00Z'),
  ];
  it('the live room shows the newest sitting\'s lines and every line said in no sitting it holds', () => {
    expect(ownerRoom(els).lines().map(l => l.id)).toEqual(['w', 'b', 'r', 'g']);
  });
  it('an earlier sitting browsed shows its own lines alone', () => {
    const r = ownerRoom(els);
    r.showSitting = S1;
    expect(r.browsing).toBe(true);
    expect(r.liveGroups()).toBeNull();
    expect(r.lines().map(l => l.id)).toEqual(['a']);
  });
  it('the live room splits its lines by where they were said: outside a sitting, and the sitting\'s own', () => {
    const g = ownerRoom(els).liveGroups();
    expect({ outside: g?.outside.map(l => l.id), sitting: g?.sitting.map(l => l.id) }).toEqual({ outside: ['w', 'r', 'g'], sitting: ['b'] });
  });
  it('each thread is drawn under its root\'s group: a reply across the two stays under its parent', () => {
    // r-in is said in the sitting, answering w (said outside it); r-out is said outside, answering s2a (the sitting's).
    const more = [...els.filter(e => e.id !== 'r' && e.id !== 'g'),
      ln('s2a', S2, '2026-12-05T11:05:00Z'), ln('r-in', S2, '2026-12-05T11:15:00Z', 'w'), ln('r-out', WORLD, '2026-12-05T11:25:00Z', 's2a')];
    const r = ownerRoom(more);
    const live = r.liveGroups()!;
    const outside = new Set(live.outside.map(l => l.id));
    // The split as room-view composes it: the live list threaded once, then each thread by its root.
    const [out, sit] = threadsByRoot(r.lines(), l => (outside.has(l.id) ? 0 : 1), 2);
    const drawn = (ts: { line: { id: string }; depth: number }[]) => ts.map(t => `${t.line.id}@${t.depth}`);
    expect({ outside: drawn(out), sitting: drawn(sit) }).toEqual({ outside: ['w@0', 'r-in@1'], sitting: ['s2a@0', 'r-out@1', 'b@0'] });
  });
  it('a browsed sitting gone from the room is browsed no longer: the live room, with the world\'s lines', () => {
    const r = ownerRoom(els);
    r.showSitting = 's-removed';
    expect(r.browsing).toBe(false);
    expect(r.lines().map(l => l.id)).toEqual(['w', 'b', 'r', 'g']);
  });
});

describe('a report answers a work item named by any entry of its relations (the report profile)', () => {
  const item = (id: string): Any => ({ id, type: 'relation', supertype: 'Work item', subtype: 'open', name: id, x_room_of: WORLD });
  const els = [
    item('W1'), item('W2'),
    { id: 'R', type: 'narrative', supertype: 'Report', subtype: 'completed', name: 'R', story: 'done', x_room_of: WORLD, relations: ['W1', 'W2'], created_at: '2026-12-05T10:00:00Z' },
    // A line under the report gains nothing of the report's own: a report is walked through.
    { id: 'L', type: 'narrative', supertype: 'Message', name: 'L', story: 'L', x_room_of: WORLD, parent_narrative: 'R', created_at: '2026-12-05T10:05:00Z' },
  ];
  it('shows on the second work item as on the first, through answers, answerCounts and reportsAnswering', () => {
    const r = ownerRoom(els);
    expect(r.answers('W2').map(l => l.id)).toEqual(['R']);
    expect(r.answers('W1').map(l => l.id)).toEqual(['R']);
    expect(Object.fromEntries(r.answerCounts(['W1', 'W2']))).toEqual({ W1: 1, W2: 1 });
    expect(r.reportsAnswering('W2').map(l => l.id)).toEqual(['R']);
  });
});

describe('the climb is read once per state of the room', () => {
  const B = { id: 'B', type: 'narrative', supertype: 'Board', subtype: 'red', name: 'B', x_room_of: WORLD };
  const ln = (id: string, parent: string): Any => ({ id, type: 'narrative', supertype: 'Message', name: id, story: id, x_room_of: WORLD, parent_narrative: parent, created_at: '2026-12-05T10:00:00Z' });
  it('a change the feed applies moves the answer at once', () => {
    const r = ownerRoom([B, ln('a', 'B')]);
    expect(r.answers('B').map(l => l.id)).toEqual(['a']);
    r.feed.applyLocal(ln('b', 'a') as unknown as El);
    expect(r.answers('B').map(l => l.id)).toEqual(['a', 'b']);
    // A change that keeps the count of elements: the feed's own count of changes moves the key.
    r.feed.applyLocal({ ...ln('b', 'gone') } as unknown as El);
    expect(r.answers('B').map(l => l.id)).toEqual(['a']);
  });
  it('a work item named twice in relations is one talk, on the line and on every line below it', () => {
    const W = { id: 'W', type: 'relation', supertype: 'Work item', subtype: 'open', name: 'W', x_room_of: WORLD };
    const hangs = hangsOf([W, { ...ln('a', 'none'), relations: ['W', 'W'] }, ln('b', 'a')] as unknown as El[]);
    // The lists as returned, not as a set: each talk once.
    expect(hangs.get('a')).toEqual([{ type: 'work_item', id: 'W' }]);
    expect(hangs.get('b')).toEqual([{ type: 'work_item', id: 'W' }]);
  });
  it('a loop of parents: each member reaches the loop\'s union, and a line under the loop its own too', () => {
    const W = { id: 'W', type: 'relation', supertype: 'Work item', subtype: 'open', name: 'W', x_room_of: WORLD };
    const els = [B, W, { ...ln('x', 'y'), relations: ['W'] }, ln('y', 'z'), { ...ln('z', 'x'), objects: ['O'] }, { ...ln('t', 'x'), constructs: ['C'] }];
    const hangs = hangsOf(els as unknown as El[]);
    const k = (id: string) => keys(hangs.get(id) ?? []);
    for (const id of ['x', 'y', 'z']) expect({ id, talks: k(id) }).toEqual({ id, talks: ['object|O', 'work_item|W'] });
    expect(k('t')).toEqual(['construct|C', 'object|O', 'work_item|W']);
  });
});

describe('room talk_cases: the fourth case\'s work item (Room.work, Room.answers)', () => {
  const c = (room as unknown as { talk_cases: Array<{ name: string; element: Any; elements?: Any[]; work_items?: string[] }> }).talk_cases
    .find(x => Array.isArray(x.work_items))!;
  it(c.name, () => {
    const r = ownerRoom([...(c.elements ?? []), c.element]);
    const got = r.work().filter(w => r.answers(w.id).some(l => l.id === c.element.id)).map(w => w.id);
    expect(got).toEqual(c.work_items);
  });
});

describe('message thread case: a board entry\'s thread is the talk on it (Room.answers)', () => {
  // The parlor reads only the room's lines (the pair and the mark), so of the message profile's thread cases it reads
  // the one whose elements all carry the mark; the others are lore messages, which it never shows as the room.
  const c = (message as unknown as { cases: Array<{ name: string; messages: Any[]; root: string; thread: string[] }> }).cases
    .find(x => x.name === 'thread-of-a-board-entry-holds-the-messages-under-it-not-the-entry')!;
  it(c.name, () => {
    expect(ownerRoom(c.messages).answers(c.root).map(l => l.id)).toEqual(c.thread);
  });
});
