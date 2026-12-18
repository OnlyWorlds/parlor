// View on the OnlyWorlds mark: the first row of a mark's fan-out folds the element's card out in its place (the SDK's
// `waymarkCard`). A census over whatever view is on screen: every mark a press can reach is opened, its View row read,
// and the card it opens read as a person meets it: whole inside the window, nothing over it, its type its own and not
// the part's it stands in, on a desk at its mark and never a sheet, the focus on its name, and Escape back on the mark with what it stands in still open.
// Run from element-card.mjs. FRAMES=<dir> keeps a picture of each card.

/** What a card's parts must read as, wherever the mark stands. */
const TYPE = {
  '.ow-waymark__card-name': { fontSize: '16px', fontWeight: '700', textTransform: 'none', letterSpacing: 'normal', marginTop: '0px' },
  '.ow-waymark__card-label': { fontSize: '12px', fontWeight: '400', textTransform: 'none', letterSpacing: 'normal' },
  '.ow-waymark__card-value': { fontSize: '14px', fontWeight: '400', textTransform: 'none', textAlign: 'left', marginLeft: '0px' },
  '.ow-waymark__card-text': { fontSize: '14px', fontWeight: '400', textTransform: 'none' },
};

/** What a text drawn as Markdown may hold, put into every card so that each place's own rules for these meet it. */
const SAMPLE = '<h3>One</h3><h4>Two</h4><h5>Three</h5><p>Words</p><ul><li>Item</li></ul>';
const DRAWN = {
  h3: { fontSize: '15px', fontWeight: '700', marginTop: '12px', marginBottom: '4px' },
  h4: { fontSize: '15px', fontWeight: '700', marginTop: '12px', marginBottom: '4px' },
  h5: { fontSize: '14px', fontWeight: '700', marginTop: '12px', marginBottom: '4px' },
  p: { fontSize: '14px', fontWeight: '400', marginTop: '0px', marginBottom: '8px', whiteSpace: 'pre-line' },
  ul: { fontSize: '14px', marginBottom: '8px', paddingLeft: '20px', listStyleType: 'disc', display: 'block' },
  li: { fontSize: '14px', marginBottom: '2px', paddingTop: '0px', borderTopWidth: '0px', display: 'list-item' },
};

/** The marks a press can reach now, by key. */
const reachable = page => page.evaluate(() => {
  const out = [];
  for (const m of document.querySelectorAll('.parlor-waymark > .ow-waymark > .ow-waymark__mark')) {
    if (!m.getClientRects().length) continue;
    m.scrollIntoView({ block: 'nearest' });
    const r = m.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (at && m.contains(at)) out.push(m.closest('.parlor-waymark').getAttribute('data-mark'));
  }
  return out;
});

const slotOf = (page, key) => page.locator(`.parlor-waymark[data-mark="${key}"]`).filter({ visible: true }).first();

/** Opens a mark's fan-out by a real press on its middle; false when it did not open. */
async function openMenu(page, key, phone) {
  const mark = slotOf(page, key).locator('> .ow-waymark > .ow-waymark__mark');
  await mark.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
  const b = await mark.boundingBox().catch(() => null);
  if (!b) return false;
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  await page.waitForTimeout(120);
  return (await mark.getAttribute('aria-expanded')) === 'true';
}

/** A mark's card opened by a real press on View; the card's locator, or null when the menu has no View first. */
export async function openView(page, key, phone) {
  if (!await openMenu(page, key, phone)) return null;
  const slot = slotOf(page, key);
  const first = slot.locator('> .ow-waymark > .ow-waymark__pop:not(.ow-waymark__card) [role="menuitem"]:visible').first();
  if ((await first.getAttribute('data-ow-view').catch(() => null)) === null) return null;
  if (phone) await first.tap(); else await first.click();
  await page.waitForTimeout(120);
  return slot.locator('> .ow-waymark > .ow-waymark__card');
}

/** The census of the view on screen: the marks with no View, and each card's own line under its name. */
export async function viewCensus({ page, tag, check, where, phone, seen }) {
  const frames = process.env.FRAMES ?? null;
  const none = [], bad = [], said = new Map();
  const standing = () => page.evaluate(() => [...document.querySelectorAll('aside')].filter(a => !a.hidden).length);
  for (const key of await reachable(page)) {
    if (seen.has(key)) continue;
    seen.add(key);
    const before = await standing();
    const card = await openView(page, key, phone);
    if (!card) {
      const any = await slotOf(page, key).locator('[data-ow-view]:visible').count();
      if (any) bad.push(`${key}: View stands, but not first`);
      none.push(key);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      continue;
    }
    const r = await slotOf(page, key).evaluate((s, { want, sample, drawn }) => {
      const c = s.querySelector(':scope > .ow-waymark > .ow-waymark__card');
      if (!c || c.hidden) return { open: false };
      const b = c.getBoundingClientRect();
      const vw = document.documentElement.clientWidth, vh = window.innerHeight;
      const covered = [];
      // 16 px in from its sides, past its round corners.
      for (const px of [b.left + 16, (b.left + b.right) / 2, b.right - 16]) for (const py of [b.top + 16, (b.top + b.bottom) / 2, b.bottom - 16]) {
        const at = document.elementFromPoint(px, py);
        if (!at || !c.contains(at)) covered.push(`${Math.round(px)},${Math.round(py)}: ${at?.className || at?.tagName || 'nothing'}`);
      }
      const type = [];
      for (const [sel, props] of Object.entries(want)) for (const n of c.querySelectorAll(sel)) {
        const cs = getComputedStyle(n);
        for (const [p, v] of Object.entries(props)) if (cs[p] !== v) type.push(`${sel.slice(20)} ${p} ${cs[p]}`);
      }
      // The sample, between two paragraphs (the first and last child's margins are the sheet's own), read and taken out.
      const probe = document.createElement('div');
      probe.className = 'ow-waymark__card-text';
      probe.innerHTML = `<p>Before</p>${sample}<p>After</p>`;
      c.querySelector('.ow-waymark__card-body').append(probe);
      const ink = getComputedStyle(c.querySelector('.ow-waymark__card-name')).color;
      for (const [tagName, props] of Object.entries(drawn)) {
        const cs = getComputedStyle(probe.querySelector(tagName === 'p' ? 'h5 + p' : tagName));
        if (cs.color !== ink) type.push(`${tagName} color ${cs.color}`);
        for (const [p, v] of Object.entries(props)) if (cs[p] !== v) type.push(`${tagName} ${p} ${cs[p]}`);
      }
      probe.remove();
      const wide = [...c.querySelectorAll('*')].filter(n => !n.closest('table') && n.getBoundingClientRect().right > b.right + 1).map(n => n.className || n.tagName);
      const head = c.querySelector('.ow-waymark__card-name');
      return {
        open: true, said: [...c.querySelectorAll('.ow-waymark__card-head > .ow-waymark__card-muted')].map(n => n.textContent), name: head?.querySelector('bdi')?.textContent ?? '', focused: document.activeElement === head,
        box: [b.left, b.top, b.right, b.bottom].map(Math.round), inside: b.left >= -1 && b.top >= -1 && b.right <= vw + 1 && b.bottom <= vh + 1, win: [vw, vh],
        covered, sheet: !!c.closest('.ow-waymark--sheet'), type: [...new Set(type)], wide: [...new Set(wide)], expanded: s.querySelector('.ow-waymark__mark').getAttribute('aria-expanded'),
      };
    }, { want: TYPE, sample: SAMPLE, drawn: DRAWN });
    if (frames) await page.screenshot({ path: `${frames}/${tag.replace(' ', '-')}-view-${key.replace(/[^a-z0-9]+/gi, '_').slice(0, 70)}.png` }).catch(() => {});
    if (!r.open) { bad.push(`${key}: no card`); continue; }
    said.set(key, r.said);
    const say = [];
    if (!r.inside) say.push(`outside the window ${JSON.stringify(r.box)} of ${JSON.stringify(r.win)}`);
    // On a desk the card stands at its mark in its own width, however narrow the part around the mark.
    if (!phone && (r.sheet || r.box[2] - r.box[0] > 460)) say.push(`a sheet on a desk (${r.box[2] - r.box[0]} px wide)`);
    if (r.covered.length) say.push(`covered at ${r.covered.join(' ; ')}`);
    if (r.type.length) say.push(`type: ${r.type.join(', ')}`);
    if (r.wide.length) say.push(`past its side: ${r.wide.join(', ')}`);
    if (!r.focused) say.push('the focus is not on its name');
    if (r.expanded !== 'true') say.push('the mark says closed under an open card');
    if (!r.name) say.push('no name');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const after = await page.evaluate(k => {
      const a = document.activeElement;
      return {
        cards: [...document.querySelectorAll('.ow-waymark__card')].filter(c => !c.hidden).length,
        on: !!a?.classList.contains('ow-waymark__mark') && a.closest('.parlor-waymark')?.getAttribute('data-mark') === k,
      };
    }, key);
    if (after.cards) say.push('Escape left it open');
    if (!after.on) say.push('Escape did not give the focus back to its mark');
    if ((await standing()) !== before) say.push('the card it stands in closed with it');
    if (say.length) bad.push(`${key}: ${say.join('; ')}`);
  }
  check(tag, !bad.length && said.size > 0, `${where}: each View opens its card whole, on its name, and Escape gives the mark back (${said.size} cards; ${bad.join(' | ') || 'none wrong'})`);
  return { none, said };
}
