// Sign out ends the parlor's token on onlyworlds.com, read live: sign in with a password on the build
// PARLOR_URL serves, press Sign out, then ask keel with the token itself. It must answer 401.
// BLOCK=1 holds the token's DELETE back in the browser: the landing must say the sign-in could not be
// ended, and the token is still live (then ended here). EXPECT_OLD=1 runs against a build from before:
// the token stays live after Sign out, and the walk fails, as the control must.
// The token's id is read from keel's own answer to this walk's sign-in; teardown ends that id only.
//   PARLOR_URL=http://localhost:30338/ CREW_WALK_ACCOUNTS=... node walk/signout-revoke.mjs [chromium|firefox] [account]
import { chromium, firefox } from 'playwright';
import { OwV2Client } from '@onlyworlds/sdk';
import { account, API } from './accounts.mjs';

const engine = process.argv[2] === 'firefox' ? firefox : chromium;
const name = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
const who = account(process.argv[3] ?? 'crew-walk-b');
const URL_ = process.env.PARLOR_URL;
if (!URL_) throw new Error('set PARLOR_URL');
const block = process.env.BLOCK === '1';
const expectOld = process.env.EXPECT_OLD === '1';

let failed = 0;
const ok = (cond, what) => { console.log(`[${name}] ${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) failed++; };
const status = async token => (await fetch(`${API}/account`, { headers: { Authorization: `Bearer ${token}` } })).status;
const keyStatus = async key => (await fetch(`${API}/me/`, { headers: { 'API-Key': key } })).status;
const openRoom = process.env.OPEN === '1';
/** The world keys the page kept after OPEN=1's room: { worldId, key, id }. */
const keys = [];
/** Every world key keel minted for this walk, from its own answers: teardown revokes these by their ids. */
const madeKeys = [];

const browser = await engine.launch();
const page = await browser.newPage();
let minted = null;
page.on('response', async res => {
  if (res.request().method() === 'POST' && /\/api\/v2\/account\/tokens$/.test(res.url()) && res.status() === 201) {
    try { const b = await res.json(); minted = { id: b.id, token: b.token }; } catch { /* read below */ }
  }
  const made = /\/api\/v2\/account\/worlds\/([^/]+)\/keys$/.exec(res.url());
  if (made && res.request().method() === 'POST' && res.status() === 201) {
    try { const b = await res.json(); if (b.id && b.key) madeKeys.push({ worldId: decodeURIComponent(made[1]), key: b.key, id: b.id }); } catch { /* none */ }
  }
});
if (block) await page.route(/\/api\/v2\/account\/tokens\/[^/]+$/, r => (r.request().method() === 'DELETE' ? r.abort('failed') : r.continue()));

try {
  await page.goto(URL_);
  if (!(await page.locator('#login').isVisible().catch(() => false))) await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
  await page.fill('#login', who.email);
  await page.fill('#password', who.password);
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Your worlds' }).waitFor({ timeout: 30_000 });
  ok(!!minted?.id && !!minted.token, 'keel answered the sign-in with a token and its id');
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem('parlor.session.v1') ?? 'null'));
  ok(rec?.token === minted?.token, 'the page keeps the token keel answered');
  if (!expectOld) ok(rec?.tokenId === minted?.id, 'the page keeps the token\'s id');
  ok((await status(minted.token)) === 200, 'the token is live while signed in');

  if (openRoom) {
    // A room opened mints this browser's world key for it; Sign out must take it back by its id.
    await page.locator('.wcard').first().click();
    await page.locator('.top[data-room-role]').waitFor({ timeout: 45_000 });
    const r = await page.evaluate(() => JSON.parse(localStorage.getItem('parlor.session.v1') ?? 'null'));
    for (const [worldId, key] of [...Object.entries(r?.keys ?? {}), ...Object.entries(r?.readKeys ?? {})]) keys.push({ worldId, key, id: r?.keyIds?.[key] });
    ok(keys.length > 0, `the room's open kept ${keys.length} world key(s)`);
    if (!expectOld) ok(keys.every(k => madeKeys.some(m => m.key === k.key && m.id === k.id)), 'each kept key has the id keel answered for it');
    for (const k of keys) ok((await keyStatus(k.key)) === 200, `the key ending ${k.key.slice(-4)} reads while signed in`);
    await page.evaluate(() => { location.hash = '#/'; });
    await page.getByRole('heading', { name: 'Your worlds' }).waitFor({ timeout: 30_000 });
  }

  const t0 = Date.now();
  await Promise.all([page.waitForEvent('load', { timeout: 20_000 }), page.getByRole('button', { name: 'Sign out', exact: true }).click()]);
  console.log(`[${name}]      Sign out to the reload: ${Date.now() - t0} ms`);
  ok((await page.evaluate(() => localStorage.getItem('parlor.session.v1'))) === null, 'the browser holds no sign-in after Sign out');
  await page.locator('#login, .entry').first().waitFor({ timeout: 15_000 });
  const line = (await page.locator('.problem').allInnerTexts()).join(' ');
  const after = await status(minted.token);
  if (block) {
    ok(/did not confirm the sign-in ended/.test(line), `the landing says the sign-in was not ended ("${line.slice(0, 90)}")`);
    ok(after === 200, `held back: the token is still live (${after})`);
  } else {
    ok(after === 401, `the token answers ${after} after Sign out (401 wanted)`);
    ok(!/did not confirm the sign-in ended/.test(line), 'the landing says nothing about a kept sign-in');
    for (const k of keys) {
      const st = await keyStatus(k.key);
      ok(st === 401, `the key ending ${k.key.slice(-4)} answers ${st} after Sign out (401 wanted)`);
    }
  }
} finally {
  // Teardown: every key keel minted for this walk, by the id keel answered, while the token lives.
  for (const k of madeKeys) {
    if ((await keyStatus(k.key)) !== 200) continue;
    // A key outliving its token (the control: a password token ends only itself) is revoked on a token of
    // the same account made for it here, which is then ended by its own id.
    let bearer = minted?.token && (await status(minted.token)) === 200 ? minted.token : null;
    let spare = null;
    if (!bearer) {
      spare = await new OwV2Client({ baseUrl: API }).signInWithPassword({ email: who.email, password: who.password, tokenName: 'walk teardown' });
      bearer = spare.token;
    }
    const res = await fetch(`${API}/account/worlds/${encodeURIComponent(k.worldId)}/keys/${encodeURIComponent(k.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${bearer}` } });
    if (spare) {
      const end = await fetch(`${API}/account/tokens/${encodeURIComponent(spare.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${spare.token}` } });
      console.log(`[${name}]      teardown: a token made to revoke the key, ended ${end.status}, then /account ${await status(spare.token)}`);
    }
    console.log(`[${name}]      teardown: DELETE key ${k.key.slice(-4)} ${res.status}, then /me ${await keyStatus(k.key)}`);
  }
  // This walk's own token, by the id keel answered for it, on itself; read back.
  if (minted?.id && (await status(minted.token)) === 200) {
    const res = await fetch(`${API}/account/tokens/${encodeURIComponent(minted.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${minted.token}` } });
    console.log(`[${name}]      teardown: DELETE own token ${res.status}, then /account ${await status(minted.token)}`);
  } else if (minted?.id) {
    console.log(`[${name}]      teardown: the token is already ended`);
  }
  await browser.close();
}
console.log(failed ? `\n${failed} failed` : '\nall ok');
process.exit(failed ? 1 : 0);
