/**
 * What a line hangs on, at the size of a long team chat: a chain of 2,000 replies, each answering the line before it,
 * under one line on a board entry and a work item. Every line is in both talks, and the room counts them in one climb
 * (`hangsOf` remembers what the chain above each element reaches), well inside the bound below on a slow machine.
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

import type { OwMe, OwV2Client } from '@onlyworlds/sdk';
import { Room } from './room';
import { roomRole } from './roster';
import type { El } from './shapes';

const WORLD = '0199c3a1-7b2e-7c3d-8e4f-5a6b7c8d9e0f';
const DEPTH = 2000;
const BOUND_MS = 500;

function chainRoom(n: number): Room {
  const R = Room as unknown as new (w: unknown, c: OwV2Client, mine: () => boolean) => Room;
  const r = new R({ id: WORLD, name: 'Chain' }, {} as OwV2Client, () => true);
  r.me = { role: 'owner', scope: 'write', membership: null } as unknown as OwMe;
  r.role = roomRole('owner');
  const els = r.els as Map<string, El>;
  els.set('B', { id: 'B', type: 'narrative', supertype: 'Board', subtype: 'orange', name: 'B', x_room_of: WORLD } as El);
  els.set('W', { id: 'W', type: 'relation', supertype: 'Work item', subtype: 'open', name: 'W', x_room_of: WORLD } as El);
  for (let i = 0; i < n; i++) {
    els.set(`L${i}`, {
      id: `L${i}`, type: 'narrative', supertype: 'Message', name: `L${i}`, story: 'x', x_room_of: WORLD,
      created_at: new Date(Date.UTC(2026, 11, 5, 0, 0, i)).toISOString(),
      parent_narrative: i === 0 ? 'B' : `L${i - 1}`, ...(i === 0 ? { relations: ['W'] } : {}),
    } as El);
  }
  return r;
}

describe('a reply chain 2,000 deep', () => {
  it(`is counted on both talks by answerCounts in under ${BOUND_MS} ms`, () => {
    const r = chainRoom(DEPTH);
    const t = performance.now();
    const n = r.answerCounts(['B', 'W']);
    const ms = performance.now() - t;
    console.log(`answerCounts over a ${DEPTH}-deep reply chain: ${ms.toFixed(1)} ms`);
    expect(Object.fromEntries(n)).toEqual({ B: DEPTH, W: DEPTH });
    expect(ms).toBeLessThan(BOUND_MS);
  });
});
