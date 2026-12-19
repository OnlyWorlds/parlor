// An element's card, played: the room's card on a built parlor with real presses and keys. Playwright serves
// https://parlor.onlyworlds.com from a build directory under its own _headers and _redirects, and plays these doors of the
// OnlyWorlds server, and only these: GET /account/worlds, GET /me, GET /world, GET /changes (the walk from zero, and the
// head); every other door answers 404 (the roster, the hidden list and the world's files: the room reads without them). The page starts
// signed in with a world key, as after a reload. What it cannot see: real keel (a live walk).
//   npm run build && node walk/element-card.mjs [chromium|firefox|webkit] [phone]        DIST=<dir> for a control
import { chromium, firefox, webkit, devices } from '@playwright/test';
import { hostFor } from './host.mjs';
import { openView, viewCensus } from './view-checks.mjs';

const DIST = process.env.DIST ?? 'dist';
// SHOTS=<dir> keeps a picture of the card at a few steps, for a person's look.
const SHOTS = process.env.SHOTS ?? null;
// VIEW=1440x900 takes the desk walk at another window (a reader's frame).
const VIEW = process.env.VIEW ? process.env.VIEW.split('x').map(Number) : null;
const PROD = 'https://parlor.onlyworlds.com';
const only = process.argv[2];
const phone = process.argv.includes('phone');
const TOKEN = 'ow_a_' + 'h'.repeat(40);
const WORLD = '0f0f0f0f-0000-4000-8000-00000000a1a1';
const ME = 'c0c0c0c0-0000-4000-8000-0000000000c1';
const id = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ADA = id('c0000000', 1), BO = id('c0000000', 2), LONG = id('c0000000', 3), STUB = id('c0000000', 4), HID = id('c0000000', 5);
const WIDE = id('c0000000', 6), GONE1 = id('c0000000', 7), GONE2 = id('c0000000', 8);
// A marked charter (so the room is a team world, with Rules), an Object in design, and a line that answers it: its chip
// in the room's lines opens a card from the room's own pane.
const LAW = id('d0000000', 1), LAMP = id('b0000000', 1), LINE = id('e0000000', 1);
const CAL = id('b0000000', 2), PIER = id('a0000000', 3);
const HOME = id('a0000000', 1), PROP = id('a0000000', 2);
const Q1 = id('1a1a1a1a', 1), Q2 = id('1a1a1a1a', 2);
const LONG_NAME = 'Wilhelmina Theodora Lanternkeeper of the Northern Harbour';
// Wide letters: under the count's room of 26, wider than the picture's room as drawn.
const WIDE_NAME = 'WWWWWWWWWWWWWWWWWWWWWWWWW';
const KNOWN_OF = 'Known of: some of it is not shown to you';
const HIDDEN = 'Hidden from others';
const PROPOSED = 'Proposed, waits for review';
let failures = 0;
let firstFail = null;
const check = (tag, ok, what) => {
  console.log(`[${tag}] ${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) { failures++; firstFail ??= what; }
};

const { serve } = hostFor(DIST);
const at = n => `2026-11-19T08:${String(n).padStart(2, '0')}:00Z`;

/** The world as served: Ada and her neighbours, a stub, a long name and a wide one, one open work item about her, two to delete. */
const CALENDAR = { version: 1, grain: 'day', bundles: { year: { steps: 360 } }, eras: [{ name: 'After Founding', abbrev: 'AF', start: 0 }] };
/** The World's own row: its calendar, and its own word for a Location. */
const WORLD_ROW = { id: WORLD, name: 'The Reach', x_calendar: CAL, x_names: { version: 1, types: { location: { one: 'Haven', many: 'Havens' } } } };
/** For View: a Location whose fields hold a date, a text in Markdown with an element's address in it, and links. */
const pier = keeper => ({
  id: PIER, type: 'Location', name: 'The long pier', subtype: 'in design', founding_date: 400, parent_location: HOME, founders: keeper ? [ADA, HID] : [ADA],
  description: `# The pier\n\nWhere **boats** wait. Kept by [Ada](ow://${WORLD}/character/${ADA}).\n\n- One berth\n- Two berths`, created_at: at(18), updated_at: at(35),
});
function world(o = {}) {
  const els = [
    { id: ME, type: 'Character', name: 'Wren', created_by: 'm-1', created_at: at(1), updated_at: at(1) },
    { id: ADA, type: 'Character', name: 'Ada', birthplace: HOME, friends: [LONG, STUB, WIDE], description: 'Ada keeps the harbour light.\nShe came from the north, years ago, and stayed when the light needed a keeper.', created_at: at(2), updated_at: at(30) },
    { id: HOME, type: 'Location', name: 'Home', created_at: at(3), updated_at: at(20) },
    { id: BO, type: 'Character', name: 'Bo', birthplace: HOME, created_at: at(4), updated_at: at(10) },
    { id: LONG, type: 'Character', name: LONG_NAME, friends: [ADA], created_at: at(5), updated_at: at(9) },
    { id: STUB, type: 'Character', name: 'Stubby', known_of: true, description: 'Only its words are served.', created_at: at(6) },
    { id: WIDE, type: 'Character', name: WIDE_NAME, created_at: at(12), updated_at: at(12) },
    { id: LAW, type: 'Law', name: 'House rules', supertype: 'Charter', x_charter_of: WORLD, description: 'Be kind.\nWrite plainly.', created_at: at(15), updated_at: at(15) },
    { id: LAMP, type: 'Object', name: 'Harbour lamp', subtype: 'in design', created_at: at(16), updated_at: at(16) },
    ...(o.pier ? [pier(o.keeper), { id: CAL, type: 'Construct', name: 'The reckoning', supertype: 'calendar', atlas_calendar: CALENDAR, created_at: at(19), updated_at: at(19) },
      { id: Q2, type: 'Relation', name: 'Mend the pier', supertype: 'Work item', subtype: 'open', x_room_of: WORLD, locations: [PIER], created_by: 'owner', created_at: at(20) }] : []),
    { id: LINE, type: 'Narrative', name: 'On the lamp', supertype: 'Message', story: 'The lamp needs a new wick.', x_room_of: WORLD, objects: [LAMP], narrator: ME, created_by: 'm-1', created_at: at(17) },
    ...(o.gone1 ? [] : [{ id: GONE1, type: 'Character', name: 'Soon gone', created_at: at(13), updated_at: at(13) }]),
    ...(o.gone2 ? [] : [{ id: GONE2, type: 'Character', name: 'Gone too', created_at: at(14), updated_at: at(14) }]),
    { id: PROP, type: 'Location', name: 'Proposed place', x_review_proposed: { by: 'an agent' }, created_at: at(7), updated_at: at(25) },
    { id: Q1, type: 'Relation', name: 'Who lights the lamp on Sundays?', supertype: 'Work item', subtype: 'open', x_room_of: WORLD, characters: [ADA], created_by: 'owner', created_at: at(8) },
  ];
  if (o.keeper) els.push({ id: HID, type: 'Character', name: 'Hidden one', birthplace: HOME, hidden: true, created_at: at(11), updated_at: at(11) });
  return [...els, ...(o.extra ?? [])];
}

async function walk(engine, tag) {
  const browser = await engine.launch();
  const desc = phone ? (tag.startsWith('chromium') ? devices['Pixel 7'] : { viewport: { width: 390, height: 844 }, hasTouch: true }) : { viewport: VIEW ? { width: VIEW[0], height: VIEW[1] } : { width: 1280, height: 860 } };
  const ctx = await browser.newContext(desc);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !/Failed to load resource|status of 40\d|CORS request did not succeed/.test(m.text())) errors.push(m.text());
  });

  // The played server keeps a changes log: setting the world logs an upsert for each element new or changed and a
  // delete for each one gone, so a feed tick can delete an element.
  const keel = { me: { role: 'contributor', scope: 'write', membership: 'm-1', character: ME, kind: 'person' }, log: [], held: new Map() };
  const setWorld = els => {
    const next = new Map(els.map(e => [e.id, e]));
    for (const [i, e] of keel.held) if (!next.has(i)) keel.log.push({ op: 'delete', id: i, type: e.type, reason: 'deleted', deleted_at: '2026-11-19T09:30:00Z', deleted_by: 'owner' });
    for (const e of els) if (JSON.stringify(keel.held.get(e.id)) !== JSON.stringify(e)) keel.log.push({ op: 'upsert', id: e.id, type: e.type, element: e, updated_at: '2026-11-19T09:00:00Z' });
    keel.held = next;
  };
  setWorld(world());
  await ctx.route('https://www.onlyworlds.com/**', async r => {
    const u = new URL(r.request().url());
    const m = r.request().method();
    const json = (status, body) => r.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': PROD, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    if (m === 'OPTIONS') return json(204, {});
    if (u.pathname === '/api/v2/account/worlds') return json(200, { data: [{ id: WORLD, name: 'The Reach', role: 'collaborator', member_role: keel.me.role }] });
    if (u.pathname === '/api/v2/me/') return json(200, keel.me);
    if (u.pathname === '/api/v2/world/') return keel.world ? json(200, keel.world) : json(404, { error: { code: 'not_found' } });
    if (u.pathname === '/api/v2/changes/') {
      const head = keel.log.length;
      if (u.searchParams.get('head') === 'true') return json(200, { head, cursor: head, epoch: null });
      const since = Number(u.searchParams.get('since') ?? 0);
      const changes = keel.log.slice(since).map((c, i) => ({ ...c, change_seq: since + i + 1 }));
      return json(200, { changes, cursor: head, has_more: false, head, epoch: null });
    }
    return json(404, { error: { code: 'not_found' } });
  });
  await ctx.route(`${PROD}/**`, async r => r.fulfill(serve(new URL(r.request().url()).pathname)));
  await ctx.addInitScript(([token, w]) => {
    if (location.origin !== 'https://parlor.onlyworlds.com') return;
    if (!localStorage.getItem('parlor.session.v1')) localStorage.setItem('parlor.session.v1', JSON.stringify({ token, login: 'wren', accountId: 'acc-1', pin: '1234', keys: { [w]: 'ow_k_' + 'x'.repeat(40) } }));
  }, [TOKEN, WORLD]);

  const card = page.locator('aside[data-part="element-card"]');
  const heading = card.locator('h2');
  const cardOpen = async () => (await card.count()) === 1 && await card.isVisible();
  const headingIs = async name => (await cardOpen()) && (await heading.textContent()) === name;
  const focusKey = () => page.evaluate(() => {
    const a = document.activeElement;
    return a?.closest('[data-focus]')?.getAttribute('data-focus') ?? a?.tagName ?? null;
  });
  const roomOpen = () => page.locator('.top[data-room-role]').waitFor({ timeout: 15000 });
  const fresh = async () => { await page.goto('about:blank'); await page.goto(`${PROD}/#/w/${WORLD}`); await roomOpen(); };
  const toPanel = async () => { if (phone) await page.locator('nav.mtabs button', { hasText: 'Crew and work' }).click(); };
  const toRoom = async () => { if (phone) await page.locator('nav.mtabs button', { hasText: 'Room' }).click(); };
  const changes = async () => { await toPanel(); await page.locator('.wtabs [data-tab="changes"]').click(); await page.locator(`[data-change="${ADA}"]`).waitFor({ timeout: 8000 }); };
  // A press or a focus on what an older build may not draw (a control) fails its check, never the whole walk.
  // Playwright's WebKit measures an SVG <text> at its <svg>'s corner and refuses the click there: press where the page draws it.
  const press = loc => loc.click({ timeout: 5000 }).catch(async () => {
    const at = await loc.evaluate((t) => { const r = t.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }).catch(() => null);
    if (at) await page.mouse.click(at[0], at[1]);
  });
  const focus = loc => loc.focus({ timeout: 5000 }).catch(() => {});
  const openFromChanges = async (el) => { await press(page.locator(`[data-change="${el}"] button.nm`)); await card.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {}); };
  /** Tab from where focus is until it reaches the control keyed `key` (at most 16 presses). */
  const tabTo = async key => {
    for (let i = 0; i < 16; i++) {
      if ((await focusKey()) === key) return true;
      await page.keyboard.press('Tab');
    }
    return (await focusKey()) === key;
  };
  const settle = ms => page.waitForTimeout(ms);
  const shot = async name => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${tag.replace(' ', '-')}-${name}.png` }); };

  try {
    // 1. Open a card from the panel (Changes): its heading, its words folded, Show all.
    await fresh();
    await changes();
    await openFromChanges(ADA);
    check(tag, await headingIs('Ada'), 'a press on a name in Changes opens its card');
    if (phone) check(tag, await card.isVisible() && await card.evaluate(el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom <= innerHeight + 1; }), 'on a phone, the card shows over the panel');
    check(tag, (await focusKey()) === `change-name:${ADA}`, `the opener keeps the focus (${await focusKey()})`);
    const fold = card.locator('[data-focus="card:fold"]');
    check(tag, (await card.locator('[data-part="card-text"]').textContent().catch(() => '')) === 'Ada keeps the harbour light.'
      && (await fold.textContent().catch(() => '')) === 'Show all', 'its first line shows, the rest folded under Show all');
    await press(fold);
    check(tag, (await card.locator('[data-part="card-text"]').textContent().catch(() => '')).startsWith('Ada keeps the harbour light.\nShe came from the north') && (await fold.textContent()) === 'Show less' && (await fold.getAttribute('aria-expanded')) === 'true',
      'Show all opens the rest and says Show less');
    await shot('1-ada');

    // 2. A long name in the link picture: an ellipsis, the whole name its accessible name and its title.
    const longG = card.locator(`[data-focus="card:g:out:friends:${LONG}"]`);
    const longText = (await longG.locator('text.nb-name').textContent().catch(() => '')) ?? '';
    check(tag, longText.includes('…') && !longText.includes('Harbour'), `a long name ends in an ellipsis (${JSON.stringify(longText)})`);
    check(tag, ((await longG.getAttribute('aria-label').catch(() => '')) ?? '').includes(LONG_NAME) && ((await longG.locator('title').textContent().catch(() => '')) ?? '').includes(LONG_NAME), 'its whole name is its accessible name and its title');
    const wide = await card.locator(`[data-focus="card:g:out:friends:${WIDE}"] text.nb-name`).evaluate(t => { const b = t.getBBox(); return { t: t.textContent, r: b.x + b.width }; }).catch(() => null);
    check(tag, !!wide && wide.t.includes('…') && wide.r <= 339, `a name of wide capitals ends in an ellipsis inside the picture (${wide ? `${JSON.stringify(wide.t)}, right edge ${wide.r.toFixed(1)} of 338` : 'not drawn'})`);
    check(tag, await card.locator('svg.graph').evaluate(svg => [...svg.querySelectorAll('text')].every(t => { const b = t.getBBox(); return b.x >= -1 && b.x + b.width <= 339; })).catch(() => false), 'every name and label stays inside the picture');

    // 3. A feed tick while focus is on a neighbour: the card is rebuilt (a new question), focus and the fold stay.
    await focus(heading);
    check(tag, await tabTo(`card:g:out:birthplace:${HOME}`), 'Tab reaches the neighbour Home');
    setWorld(world({ extra: [{ id: Q2, type: 'Relation', name: 'Who mends the nets?', supertype: 'Work item', subtype: 'open', x_room_of: WORLD, characters: [ADA], created_by: 'owner', created_at: at(40) }] }));
    await page.waitForFunction(() => document.querySelectorAll('[data-part="card-questions"] a.q').length === 2, null, { timeout: 10000 }).catch(() => {});
    check(tag, (await card.locator('[data-part="card-questions"] a.q').count()) === 2, 'a feed tick brought a question to the card (it was rebuilt)');
    check(tag, (await focusKey()) === `card:g:out:birthplace:${HOME}`, `across that rebuild the neighbour keeps the focus (${await focusKey()})`);
    check(tag, (await fold.textContent().catch(() => '')) === 'Show less', 'and the words stay unfolded');

    // 4. Step to the neighbour by keyboard, and back: the heading takes the focus; a step folds the words again.
    await page.keyboard.press('Enter');
    await settle(150);
    check(tag, await headingIs('Home') && (await focusKey()) === 'card:h', `Enter on a neighbour steps the card to it, its heading focused (${await focusKey()})`);
    check(tag, (await card.locator('[data-part="card-marks"]').count()) === 0 && (await card.locator('text.edge-label').allTextContents()).some(t => t.startsWith('from Birthplace')), 'Home lists who links to it ("from Birthplace")');
    check(tag, await tabTo(`card:g:in:birthplace:${ADA}`), 'Tab reaches Ada among those linked from it');
    await page.keyboard.press('Enter');
    await settle(150);
    check(tag, await headingIs('Ada') && (await focusKey()) === 'card:h', 'Enter steps back to Ada, her heading focused');
    check(tag, (await fold.textContent().catch(() => '')) === 'Show all', 'a step folds the words again');

    // 4b. A click on a neighbour's picture (its whole group, where a person's click lands) steps too, and the group
    // holds still while it waits for one: its box read over ten frames.
    const homeG = card.locator(`[data-focus="card:g:out:birthplace:${HOME}"]`);
    const drift = await homeG.evaluate(async g => {
      const boxes = [];
      for (let i = 0; i < 10; i++) { await new Promise(r => requestAnimationFrame(r)); const b = g.getBoundingClientRect(); boxes.push([b.x, b.y, b.width, b.height]); }
      return Math.max(...boxes.flatMap(b => b.map((v, k) => Math.abs(v - boxes[0][k]))));
    }).catch(() => null);
    check(tag, drift === 0, `a neighbour's group holds still over ten frames (moved ${drift} px)`);
    await press(homeG);
    await settle(150);
    check(tag, await headingIs('Home'), 'a click on a neighbour\'s group steps the card to it');
    await press(card.locator(`[data-focus="card:g:in:birthplace:${ADA}"]`));
    await settle(150);
    check(tag, await headingIs('Ada'), 'and a click on Ada\'s group steps back');

    // 5. Escape in the composer: the composer's, the card stays.
    await toRoom();
    await page.locator('textarea[aria-label="Write a line"]').focus();
    await page.keyboard.type('half a thought');
    await page.keyboard.press('Escape');
    await settle(150);
    check(tag, await headingIs('Ada') && (await page.locator('textarea[aria-label="Write a line"]').inputValue()) === 'half a thought', 'Escape in the composer leaves the card open and the text as typed');

    // 6. Escape on the card: it closes, and focus goes back to what opened it.
    await toPanel();
    await focus(heading);
    await page.keyboard.press('Escape');
    await settle(150);
    check(tag, !(await cardOpen()), 'Escape on the card closes it');
    check(tag, (await focusKey()) === `change-name:${ADA}`, `focus goes back to the opener (${await focusKey()})`);

    // 6b. Escape with focus still on the name that opened the card: it closes, the opener keeps the focus.
    await openFromChanges(ADA);
    check(tag, await headingIs('Ada') && (await focusKey()) === `change-name:${ADA}`, 'a press opens the card again, focus on the name pressed');
    await page.keyboard.press('Escape');
    await settle(150);
    check(tag, !(await cardOpen()) && (await focusKey()) === `change-name:${ADA}`, `Escape from the opener closes the card, the opener keeps the focus (${await focusKey()})`);

    // 7. A stub: its card, marked, with the words keel serves it.
    await openFromChanges(ADA);
    // A press on the neighbour's name (Firefox measures a <g> with its icon's own box, so its middle is not the node).
    await press(card.locator(`[data-focus="card:g:out:friends:${STUB}"] text.nb-name`));
    await settle(150);
    check(tag, await headingIs('Stubby') && (await card.locator('[data-part="card-marks"]').textContent().catch(() => '')) === KNOWN_OF && (await card.locator('[data-part="card-text"]').textContent().catch(() => '')) === 'Only its words are served.',
      'a stub has a card: marked known of, with the words it is served');
    await shot('2-stub');

    // 8. A question goes to its work item: the Work tab, the item's card marked, in view and focused, its address in the bar.
    await press(card.locator('[data-focus="card:x"]'));
    await openFromChanges(ADA);
    const q = card.locator(`[data-part="card-questions"] a.q[data-work="${Q1}"]`);
    check(tag, (await q.getAttribute('href').catch(() => '')) === `#/w/${WORLD}/work/${Q1}`, 'a question links its work item\'s address');
    await press(q);
    await settle(300);
    check(tag, (await page.locator('.wtabs [data-tab="work"]').getAttribute('aria-selected')) === 'true' && (await page.locator('.witem[data-here]').getAttribute('data-work').catch(() => null)) === Q1,
      'a press on it opens the Work tab with that item\'s card marked');
    check(tag, await page.evaluate(() => document.activeElement?.matches('.witem[data-here]') ?? false), 'the work item\'s card has the focus');
    check(tag, (await page.evaluate(() => location.hash)) === `#/w/${WORLD}/work/${Q1}`, 'its address is in the bar');
    if (phone) check(tag, !(await cardOpen()), 'on a phone the element\'s card gives way to it');

    // 9. A proposed row, for a seat that is no keeper: its name is plain text, never a press that opens nothing.
    await press(page.locator('.wtabs [data-tab="changes"]'));
    check(tag, (await page.locator(`[data-change="${PROP}"] button.nm`).count()) === 0 && (await page.locator(`[data-change="${PROP}"] .nm`).count()) === 1,
      'for a seat that is no keeper, a proposed row in Changes is no press');

    // 9b. The card's element deleted while the person types in the composer: the card closes, the composer keeps
    // the focus and the text.
    await openFromChanges(GONE1);
    await toRoom();
    const box = page.locator('textarea[aria-label="Write a line"]');
    await focus(box);
    await page.keyboard.type(' still typing');
    check(tag, await headingIs('Soon gone'), 'the card of an element about to be deleted is open');
    setWorld(world({ gone1: true }));
    await page.waitForFunction(() => document.querySelector('aside[data-part="element-card"]')?.hidden !== false, null, { timeout: 10000 }).catch(() => {});
    await settle(200);
    check(tag, !(await cardOpen()) && await page.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Write a line' && (await box.inputValue()).includes('half a thought') && (await box.inputValue()).includes(' still typing'),
      `deleted while the person types: the card closes, the composer keeps the focus and the text (${await focusKey()})`);

    // 9c. The card's element deleted while focus is inside the card: focus lands on the panel's tab, never the page.
    await toPanel();
    await press(page.locator('.wtabs [data-tab="changes"]'));
    await openFromChanges(GONE2);
    await focus(card.locator('[data-focus="card:x"]'));
    check(tag, await headingIs('Gone too') && (await focusKey()) === 'card:x', 'focus on the × of a card whose element is about to be deleted');
    setWorld(world({ gone1: true, gone2: true }));
    await page.waitForFunction(() => document.querySelector('aside[data-part="element-card"]')?.hidden !== false, null, { timeout: 10000 }).catch(() => {});
    await settle(200);
    const g = await page.evaluate(() => { const a = document.activeElement; return { tag: a?.tagName, tab: a?.getAttribute('data-tab') ?? null, selected: a?.getAttribute('aria-selected') ?? null }; });
    check(tag, !(await cardOpen()) && g.tag !== 'BODY' && g.tab === 'changes' && g.selected === 'true',
      `deleted while focus is in its card: the card closes, focus on the panel's Changes tab (${JSON.stringify(g)})`);

    // 9d. The Rules card closes back onto Rules.
    await press(page.locator('[data-part="rules"]'));
    await card.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check(tag, await headingIs('House rules') && (await card.locator('[data-part="card-text"]').textContent().catch(() => '')) === 'Be kind.\nWrite plainly.', 'Rules opens the house rules, read whole');
    await press(card.locator('[data-focus="card:x"]'));
    await settle(150);
    check(tag, !(await cardOpen()) && (await focusKey()) === 'rules', `closing the Rules card gives focus back to Rules (${await focusKey()})`);

    // 9e. A card opened from a chip in the room's lines; on a phone the panel's Work tab chosen meanwhile; then ×: focus
    // lands on something drawn (the chip on a desk, the panel's selected tab on a phone), never the page.
    await toRoom();
    const chip = page.locator(`[data-focus="chip:line:${LINE}:${LAMP}"]`);
    await press(chip);
    await card.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check(tag, await headingIs('Harbour lamp'), 'a chip in the room\'s lines opens its card');
    if (phone) {
      await toPanel();
      await press(page.locator('.wtabs [data-tab="work"]'));
    }
    await press(card.locator('[data-focus="card:x"]'));
    await settle(150);
    const back = await page.evaluate(() => { const a = document.activeElement; return { tag: a?.tagName, key: a?.closest('[data-focus]')?.getAttribute('data-focus') ?? null, tab: a?.getAttribute('data-tab') ?? null, drawn: !!a && a.getClientRects().length > 0 }; });
    check(tag, !(await cardOpen()) && back.tag !== 'BODY' && back.drawn && (phone ? back.tab === 'work' : back.key === `chip:line:${LINE}:${LAMP}`),
      `closed with ×: focus on ${phone ? 'the panel\'s Work tab' : 'the chip that opened it'}, never the page (${JSON.stringify(back)})`);

    // 10. A keeper: the proposed row opens its card, marked; a hidden neighbour is listed marked, and opens marked.
    keel.me = { role: 'owner', scope: 'write', membership: null, character: ME, kind: 'person' };
    setWorld(world({ keeper: true }));
    await fresh();
    await changes();
    await openFromChanges(PROP);
    check(tag, await headingIs('Proposed place') && (await card.locator('[data-part="card-marks"]').textContent().catch(() => '')) === PROPOSED, 'a keeper opens a proposed row from Changes: its card, marked proposed');
    await press(card.locator('[data-focus="card:x"]'));
    await openFromChanges(HOME);
    const hid = card.locator(`[data-focus="card:g:in:birthplace:${HID}"]`);
    check(tag, ((await hid.getAttribute('aria-label').catch(() => '')) ?? '').includes('hidden from others'), 'a keeper reads a hidden neighbour, marked');
    await press(hid.locator('text.nb-name'));
    await settle(150);
    await shot('3-hidden');
    check(tag, await headingIs('Hidden one') && (await card.locator('[data-part="card-marks"]').textContent().catch(() => '')) === HIDDEN, 'and opens it: its card, marked hidden from others');

    // 11. View on every element's mark: a member's room first, its World read (a calendar, its own word for a Location).
    const seen = new Set();
    const census = where => viewCensus({ page, tag, check, where, phone, seen });
    const tab = async t => { await toPanel(); await press(page.locator(`.wtabs [data-tab="${t}"]`)); await settle(200); };
    const closeView = async () => { await page.keyboard.press('Escape'); await settle(200); };
    const words = async c => (c ? (await c.innerText()).replace(/\s+/g, ' ') : '(no View)');
    keel.world = WORLD_ROW;
    keel.me = { role: 'contributor', scope: 'write', membership: 'm-1', character: ME, kind: 'person' };
    setWorld(world({ pier: true }));
    await fresh();
    await changes();
    const pierWords = await words(await openView(page, `change:${PIER}`, phone));
    await shot('4-view');
    check(tag, /^haven\b/i.test(pierWords) && pierWords.includes('The long pier') && /2 AF|AF 2|year 2/i.test(pierWords) && !/\b400\b/.test(pierWords),
      `View shows the fields, the type in the world's word and the date in its calendar ("${pierWords.slice(0, 260)}")`);
    check(tag, !pierWords.includes('ow://') && !pierWords.includes('**') && !pierWords.includes('not shown here'), 'its description is drawn, the address in it a name');

    // 11b. A feed tick while the card is open: the panel waits, and is drawn again once it closes, the focus on the mark.
    setWorld([...world({ pier: true }), { id: id('a0000000', 9), type: 'Location', name: 'A new cove', created_at: at(50), updated_at: at(50) }]);
    await settle(3500);
    const open = () => page.evaluate(() => [...document.querySelectorAll('.ow-waymark__card')].filter(c => !c.hidden && c.getClientRects().length).length);
    check(tag, (await open()) === 1 && (await page.locator('[data-change]', { hasText: 'A new cove' }).count()) === 0, 'a feed tick leaves the open card, the panel under it as it was');
    await closeView();
    await page.locator('[data-change]', { hasText: 'A new cove' }).waitFor({ timeout: 5000 }).catch(() => {});
    check(tag, (await page.locator('[data-change]', { hasText: 'A new cove' }).count()) === 1 && await page.evaluate(k => document.activeElement?.closest('.parlor-waymark')?.getAttribute('data-mark') === k, `change:${PIER}`),
      'and closing it brings the change in, the focus on the same mark');

    // 11c. A link in the card moves it, in place; the room's own card stays shut.
    const moved = await openView(page, `change:${PIER}`, phone);
    const link = moved?.locator('button.ow-waymark__card-link', { hasText: 'Ada' }).first();
    if (link) await (phone ? link.tap({ timeout: 5000 }) : link.click({ timeout: 5000 })).catch(() => {});
    await settle(200);
    check(tag, !!moved && (await moved.locator('.ow-waymark__card-name bdi').first().textContent().catch(() => '')) === 'Ada' && !(await cardOpen()), 'a link in it moves the card to that element, and opens no other');
    await closeView();
    await census('Changes, a member');
    await tab('work');
    await census('Work');
    await tab('designs');
    await census('Designs');

    // 11d. The room's own card: its mark's View, over it, closed alone.
    await changes();
    await openFromChanges(PIER);
    check(tag, /^haven/i.test((await card.locator('.kind').textContent().catch(() => '')) ?? ''), 'the room\'s own card says the world\'s word for the type too');
    const drawn = () => card.locator('[data-part="card-text"]').evaluate(d => ({ text: d.textContent, tags: [...d.querySelectorAll('*')].map(n => n.tagName).join(' ') })).catch(() => null);
    const folded = await drawn();
    check(tag, folded?.text === 'The pierWhere boats wait. Kept by Ada.' && folded.tags === 'H3 P STRONG', `the room's own card draws its words, folded after the paragraph under the heading (${JSON.stringify(folded)})`);
    await press(card.locator('[data-focus="card:fold"]'));
    const unfolded = await drawn();
    check(tag, unfolded?.tags === 'H3 P STRONG UL LI LI' && !unfolded.text.includes('- '), `and Show all draws the rest (${JSON.stringify(unfolded)})`);
    await press(card.locator('[data-focus="card:fold"]'));
    const inCard = await words(await openView(page, `card:${PIER}`, phone));
    await shot('5-view-in-card');
    check(tag, inCard.includes('The long pier') && /AF/.test(inCard), `its mark's View opens over it ("${inCard.slice(0, 80)}")`);
    await closeView();
    check(tag, await headingIs('The long pier') && (await open()) === 0, 'Escape closes View alone, the room\'s card still open');
    seen.delete(`card:${PIER}`);
    await census('the room\'s own card');
    await press(card.locator('[data-focus="card:x"]'));

    // 11e. A keeper: a hidden and a proposed element say so on their own View; a link to one is counted, never named.
    keel.me = { role: 'owner', scope: 'write', membership: null, character: ME, kind: 'person' };
    setWorld(world({ pier: true, keeper: true }));
    await fresh();
    await changes();
    const kept = await words(await openView(page, `change:${PIER}`, phone));
    check(tag, /\b1 not shown here\b/.test(kept) && !kept.includes('Hidden one'), `a link to a hidden element is counted, never named ("${kept.slice(-120)}")`);
    await closeView();
    seen.clear();
    const all = await census('Changes, a keeper');
    check(tag, (all.said.get(`change:${PROP}`) ?? []).includes(PROPOSED) && !(all.said.get(`change:${ADA}`) ?? []).length, 'a proposed element says so under its name');
    check(tag, all.none.length === 1 && all.none[0] === 'world' || (phone && !all.none.length), `only the world's own mark has no View (${all.none.join(' ') || 'none'})`);

    // Changes lists no hidden element: its own card, from a neighbour's, has the mark.
    await openFromChanges(HOME);
    await press(card.locator(`[data-focus="card:g:in:birthplace:${HID}"] text.nb-name`));
    await settle(150);
    const hidWords = await words(await openView(page, `card:${HID}`, phone));
    check(tag, /Hidden one Hidden from others/.test(hidWords), `and a hidden one says so ("${hidWords.slice(0, 80)}")`);
    await closeView();

    // 11g. A line whose marks nest thousands deep: past what the renderer draws, it shows as typed and the room stands.
    const DEEP = 8000;
    const deep = { id: id('e0000000', 2), type: 'Narrative', name: 'Deep', supertype: 'Message', story: `${'!['.repeat(DEEP)}x${'](https://a.b)'.repeat(DEEP)}`, x_room_of: WORLD, narrator: ME, created_by: 'm-1', created_at: at(21) };
    const plainLine = { id: id('e0000000', 3), type: 'Narrative', name: 'After', supertype: 'Message', story: 'A line **after** it.', x_room_of: WORLD, narrator: ME, created_by: 'm-1', created_at: at(22) };
    setWorld([...world({ pier: true }), deep, plainLine]);
    await fresh();
    await toRoom();
    await settle(400);
    const talk = await page.evaluate(([a, b]) => ({ deep: document.querySelector(`[data-line="${a}"] .txt`)?.textContent.length ?? 0, after: document.querySelector(`[data-line="${b}"] .txt strong`)?.textContent ?? '' }), [deep.id, plainLine.id]);
    check(tag, talk.deep > 0 && talk.after === 'after', `a line nested ${DEEP} deep takes no other line with it (${JSON.stringify(talk)})`);

    // 11h. An element a line names by its address opens its card from the line; what this seat is not served stays words.
    const NAMER = id('e0000000', 4), MENTION = id('a0000000', 9);
    const namer = { id: NAMER, type: 'Narrative', name: 'Names', supertype: 'Message', x_room_of: WORLD, narrator: ME, created_by: 'm-1', created_at: at(43),
      story: `Ask **[the keeper](ow://character/${ADA})** or [](ow://character/${BO}), not [someone else](ow://character/${HID}) at [the site](https://a.b/).` };
    const mention = { id: MENTION, type: 'Location', name: 'The steps', description: `Swept by [Bo](ow://character/${BO}).`, created_at: at(44), updated_at: at(44) };
    setWorld([...world(), namer, mention]);
    await fresh();
    await toRoom();
    const said = page.locator(`[data-line="${NAMER}"] .txt`);
    await said.waitFor({ timeout: 8000 });
    const names = () => said.locator('[role="button"]').evaluateAll(els => els.map(e => `${e.textContent}=${e.getAttribute('title')}`).join(' | '));
    check(tag, (await names()) === 'the keeper=Ada | Bo=Bo', `a line's named elements are presses, each saying which it opens ("${await names()}")`);
    check(tag, (await said.innerText()) === 'Ask the keeper or Bo, not someone else at the site.', `an element not served to this seat stays its words ("${await said.innerText()}")`);
    check(tag, (await said.locator('a').count()) === 1, 'a web link beside them is still a link');
    const keeperName = said.locator('[role="button"]').first();
    await press(keeperName);
    check(tag, await headingIs('Ada'), 'a press on a name in a line opens its card');
    await shot('11h-line');
    if (!phone) {
      // A wide window: the talk makes way for the card, and takes its room back as it closes.
      const size = page.viewportSize();
      await page.setViewportSize({ width: 1440, height: 900 });
      const wide = await page.evaluate(sel => {
        const c = document.querySelector('aside[data-part="element-card"]').getBoundingClientRect();
        const r = document.createRange();
        r.selectNodeContents(document.querySelector(sel));
        return { right: Math.round(Math.max(...[...r.getClientRects()].map(x => x.right))), card: Math.round(c.left) };
      }, `[data-line="${NAMER}"] .txt`);
      check(tag, wide.right <= wide.card, `in a wide window the card covers none of the line it was opened from (${JSON.stringify(wide)})`);
      await shot('11h-wide');
      await page.setViewportSize(size);
    }
    await page.keyboard.press('Escape');
    await settle(150);
    check(tag, !(await cardOpen()) && (await focusKey()) === `md:line:${NAMER}:${ADA}#0`, `Escape closes it, the focus back on the name (${await focusKey()})`);
    for (const key of ['Enter', ' ']) {
      await focus(keeperName);
      await page.keyboard.press(key);
      await settle(150);
      check(tag, await headingIs('Ada'), `${key === ' ' ? 'Space' : key} on the name opens it too`);
      await page.keyboard.press('Escape');
      await settle(400);
    }
    setWorld([...world().map(e => (e.id === BO ? { ...e, name: 'Bosun Bo', updated_at: at(45) } : e)), namer, mention]);
    await said.locator('[role="button"]', { hasText: 'Bosun Bo' }).waitFor({ timeout: 9000 }).catch(() => {});
    check(tag, (await names()) === 'the keeper=Ada | Bosun Bo=Bosun Bo', `a renamed element reads by its new name in the line ("${await names()}")`);
    await toPanel();
    await page.locator('.wtabs [data-tab="changes"]').click();
    await openFromChanges(MENTION);
    await press(card.locator('[data-part="card-text"] [role="button"]'));
    await settle(150);
    check(tag, await headingIs('Bosun Bo') && (await focusKey()) === 'card:h', 'a name in a card\'s words steps the card to it, the focus on its heading');
    await page.keyboard.press('Escape');
    setWorld(world({ pier: true }));

    // 11f. A World that could not be read: View still stands, the date its number.
    keel.world = null;
    await fresh();
    await changes();
    const bare = await words(await openView(page, `change:${PIER}`, phone));
    check(tag, /^Location/i.test(bare) && /\b400\b/.test(bare), `with no World read, View stands with the type's own word and the date's number ("${bare.slice(0, 80)}")`);
    await closeView();

  } catch (e) {
    // An aborted walk leaves a picture of where it stopped (with SHOTS), and never its browser.
    await shot('abort').catch(() => {});
    await browser.close().catch(() => {});
    throw e;
  }
  check(tag, errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
}

for (const [engine, tag] of [[chromium, 'chromium'], [firefox, 'firefox'], [webkit, 'webkit']]) {
  if (only && only !== 'phone' && only !== tag) continue;
  await walk(engine, phone ? `${tag} phone` : tag).catch(e => { failures++; firstFail ??= `aborted: ${e.message.split('\n')[0]}`; console.log(`[${tag}] ABORT ${e.message.split('\n')[0]}`); });
}
console.log(failures ? `\n${failures} FAILED (first: ${firstFail})` : '\nall ok');
process.exit(failures ? 1 : 0);
