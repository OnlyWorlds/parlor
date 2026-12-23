/**
 * A letter (`x_room_of: "letter"`): a message sent outside the parlor, to someone or to everyone. It carries the room's
 * mark, so strangers and lore views never see it, and it is no line of any talk here. Each case beside the same
 * message with the world's id, which is a line.
 */
import { describe, it, expect } from 'vitest';
import { hangsOf, LETTER, linesOfUnseenSitting, readLines, type El } from './shapes';
import { seatRoom } from './crew';

const W = '01900000-0000-7000-8000-000000000001', ADA = '01900000-0000-7000-8000-00000000000a', WREN = '01900000-0000-7000-8000-00000000000b';
const msg = (id: string, mark: unknown, more: Partial<El> = {}): El =>
  ({ id, type: 'narrative', supertype: 'Message', name: id, story: id, created_at: `2026-12-23T10:00:0${id.slice(-1)}Z`, created_by: null, characters: [], ...more, x_room_of: mark }) as El;
const ids = (ls: Array<{ id: string }>) => ls.map(l => l.id);

describe('a letter is no line', () => {
  it('in the team chat, addressed or to everyone; a line of the room is', () => {
    expect(ids(readLines([msg('l1', LETTER, { characters: [WREN] }), msg('l2', LETTER), msg('c3', W), msg('c4', W, { characters: [WREN] })]))).toEqual(['c3', 'c4']);
  });
  it('in the room of the seat it is addressed to', () => {
    const els = [msg('l1', LETTER, { characters: [WREN] }), msg('c2', W, { characters: [WREN] })];
    expect(seatRoom(readLines(els), WREN).map(t => t.line.id)).toEqual(['c2']);
    expect(seatRoom(readLines(els), ADA)).toEqual([]);
  });
  it('and is never taken for a sitting a watcher cannot see', () => {
    const els = [msg('c1', W), msg('l2', LETTER, { characters: [WREN] })];
    expect(ids(linesOfUnseenSitting(readLines(els), W, new Map(els.map(e => [e.id, e]))))).toEqual(['c1']);
    // the control: any other unknown mark is a sitting, newest first
    expect(ids(linesOfUnseenSitting(readLines([msg('c1', W), msg('s2', 'a-sitting')]), W))).toEqual(['c1', 's2']);
  });
  it('and hangs on nothing, while a line that answers it stays a line', () => {
    const design = '01900000-0000-7000-8000-0000000000c1';
    const els = [msg('l1', LETTER, { constructs: [design] }), msg('c2', W, { constructs: [design] }), msg('c3', W, { parent_narrative: 'l1' })];
    const hangs = hangsOf(els);
    expect([hangs.has('l1'), hangs.get('c2')]).toEqual([false, [{ type: 'construct', id: design }]]);
    expect(ids(readLines(els))).toEqual(['c2', 'c3']);
  });
  it('by that word alone, whole and in lower case', () => {
    expect(ids(readLines([msg('a1', 'Letter'), msg('a2', 'letters'), msg('a3', LETTER)]))).toEqual(['a1', 'a2']);
  });
});
