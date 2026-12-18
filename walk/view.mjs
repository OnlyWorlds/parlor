// View on the OnlyWorlds marks, on the real server: the host's own room.
//   WALK_STATE=<scratch file> PARLOR_URL=<a built parlor> node walk/view.mjs chromium|firefox [phone]
// Run seed.mjs first (crew-walk-c's token and key; it marks the test world's charter). The walk makes a Construct in
// design (a description in Markdown with a Character's address in it, a start date, links), that Character, a hidden
// Character, a Location and a work item about the Construct, each recorded in the state's decoys so teardown.mjs deletes them
// by id. It reads the Construct's View from Changes, Work and Designs and from the room's own card, moves the card by a
// link, and reads what the page asked for the World's own row. EXPECT_OLD=1: a build before View, where it must fail.
import { chromium, firefox, devices } from '@playwright/test';
import { OwV2Client } from '@onlyworlds/sdk';
import { account, readState, writeState, API } from './accounts.mjs';
import { openView, viewCensus } from './view-checks.mjs';

const engine = process.argv[2] === 'firefox' ? firefox : chromium;
const phone = process.argv.includes('phone');
const tag = `${process.argv[2] === 'firefox' ? 'firefox' : 'chromium'}${phone ? ' phone' : ''}`;
const BASE = process.env.PARLOR_URL ?? 'http://localhost:30338/';
const s = readState();
if (!s.hostKey || !s.tokens['crew-walk-c']) throw new Error('run seed.mjs first');
let failed = 0;
const check = (t, ok, what) => { if (!ok) failed++; console.log(`[${t}] ${ok ? 'ok  ' : 'FAIL'} ${what}`); };

const api = new OwV2Client({ apiKey: s.hostKey.key, apiPin: account('crew-walk-c').pin, baseUrl: API });
const RUN = Date.now().toString(36);
/** Made by this run, and recorded at once. Runs side by side each take a copy of the seed's state file, never one between them. */
async function make(type, body) {
  const made = await api.create(type, body);
  const now = readState();
  (now.decoys ??= []).push({ type, id: made.id });
  writeState(now);
  return made;
}

const timer = setTimeout(() => { console.log('WATCHDOG: the walk ran over 2 minutes'); process.exit(2); }, 120000);
const browser = await engine.launch();
let page = null;
try {
  const keeper = await make('character', { name: `Pier keeper ${RUN}` });
  const masked = await make('character', { name: `Masked one ${RUN}` });
  await api.hide('character', masked.id);
  const home = await make('location', { name: `Home harbour ${RUN}` });
  const pier = await make('construct', {
    name: `Long pier ${RUN}`, subtype: 'in design', start_date: 400, locations: [home.id], characters: [keeper.id, masked.id],
    description: `# The pier\n\nWhere **boats** wait. Kept by [its keeper](ow://${s.worldId}/character/${keeper.id}).\n\n- One berth\n- Two berths`,
  });
  const work = await make('relation', { name: `Mend the pier ${RUN}`, supertype: 'Work item', subtype: 'open', x_room_of: s.worldId, constructs: [pier.id] });

  const ctx = await browser.newContext(phone
    ? (engine === chromium ? devices['Pixel 7'] : { viewport: { width: 390, height: 844 }, hasTouch: true })
    : { viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(([token, pin]) => {
    if (!localStorage.getItem('parlor.session.v1')) localStorage.setItem('parlor.session.v1', JSON.stringify({ token, login: 'crew-walk-c', pin, keys: {} }));
  }, [s.tokens['crew-walk-c'].token, account('crew-walk-c').pin]);
  page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const worldReads = [];
  page.on('response', r => { if (new URL(r.url()).pathname === '/api/v2/world/') worldReads.push(r.status()); });
  await page.goto(`${BASE}#/w/${s.worldId}`);
  await page.locator('.top[data-room-role="host"]').waitFor({ timeout: 30000 });
  check(tag, true, "the room opens on the host's seat");
  const panel = async t => {
    if (phone) await page.locator('nav.mtabs button', { hasText: 'Crew and work' }).click();
    await page.locator(`.wtabs [data-tab="${t}"]`).click();
    await page.waitForTimeout(250);
  };
  const close = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(250); };
  const words = async c => (c ? (await c.innerText()).replace(/\s+/g, ' ') : '(no View)');

  await panel('changes');
  await page.locator(`[data-change="${pier.id}"]`).waitFor({ timeout: 30000 });
  const first = await openView(page, `change:${pier.id}`, phone);
  const said = await words(first);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/live-${tag.replace(' ', '-')}-changes.png` });
  check(tag, said.includes(`Long pier ${RUN}`) && said.includes('in design') && said.includes(`Home harbour ${RUN}`) && said.includes(`Pier keeper ${RUN}`) && said.includes('Start date'), `View from Changes shows the fields ("${said.slice(0, 240)}")`);
  check(tag, said.includes('Where boats wait. Kept by its keeper.') && !said.includes('ow://'), 'its description is drawn as Markdown, the address in it a name');
  check(tag, /\b1 not shown here\b/.test(said) && !said.includes('Masked one'), 'the hidden Character is counted, never named');
  const link = first?.locator('button.ow-waymark__card-link', { hasText: `Home harbour ${RUN}` }).first();
  if (link) await (phone ? link.tap({ timeout: 5000 }) : link.click({ timeout: 5000 })).catch(() => {});
  await page.waitForTimeout(200);
  check(tag, !!first && (await first.locator('.ow-waymark__card-name bdi').first().textContent().catch(() => '')) === `Home harbour ${RUN}`, 'a link in it moves the card');
  await close();

  // Only this run's own marks are opened: the census skips every other the world holds.
  const mine = async where => {
    const keys = await page.evaluate(() => [...document.querySelectorAll('.parlor-waymark')].map(x => x.getAttribute('data-mark')));
    const own = [keeper.id, home.id, pier.id, work.id];
    await viewCensus({ page, tag, check, where, phone, seen: new Set(keys.filter(k => !own.some(i => k.includes(i)))) });
  };
  await mine('Changes');
  await panel('work');
  await page.locator(`.witem[data-work="${work.id}"]`).waitFor({ timeout: 10000 });
  await mine('Work');
  await panel('designs');
  await mine('Designs');

  await panel('changes');
  await page.locator(`[data-change="${pier.id}"] button.nm`).click();
  const card = page.locator('aside[data-part="element-card"]');
  await card.waitFor({ timeout: 5000 });
  const inCard = await words(await openView(page, `card:${pier.id}`, phone));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/live-${tag.replace(' ', '-')}-card.png` });
  await close();
  check(tag, inCard.includes(`Long pier ${RUN}`) && await card.isVisible(), "View opens from the room's own card, and Escape closes it alone");
  check(tag, worldReads.length > 0 && worldReads.every(x => x === 200), `the World's own row was read (${worldReads.join(' ') || 'never asked'})`);
  check(tag, !errors.length, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  check(tag, false, `the walk ran to its end: ${String(e?.message ?? e).slice(0, 240)}`);
} finally {
  clearTimeout(timer);
  // The room mints a world key in this browser: record its last four, so teardown.mjs takes it back by name and last four.
  const sess = page ? await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('parlor.session.v1') ?? 'null'); } catch { return null; } }).catch(() => null) : null;
  const now = readState();
  for (const k of [...Object.values(sess?.keys ?? {}), ...Object.values(sess?.readKeys ?? {})]) {
    if (typeof k === 'string') now.minted.push({ kind: 'browser-key', label: 'crew-walk-c', last4: k.slice(-4) });
  }
  writeState(now);
  await browser.close();
}
console.log(failed ? `${failed} FAILED (teardown.mjs deletes what this run made)` : 'all ok (teardown.mjs deletes what this run made)');
process.exit(process.env.EXPECT_OLD === '1' ? (failed ? 0 : 1) : failed ? 1 : 0);
