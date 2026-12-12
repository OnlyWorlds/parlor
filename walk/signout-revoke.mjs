// Sign out ends the parlor's token on onlyworlds.com, read live: sign in with a password on the build
// PARLOR_URL serves, press Sign out, then ask keel with the token itself. It must answer 401.
// BLOCK=1 holds the token's DELETE back in the browser: the landing must say the sign-in could not be
// ended, and the token is still live (then ended here). EXPECT_OLD=1 runs against a build from before:
// the token stays live after Sign out, and the walk fails, as the control must.
// The token's id is read from keel's own answer to this walk's sign-in; teardown ends that id only.
//   PARLOR_URL=http://localhost:30338/ CREW_WALK_ACCOUNTS=... node walk/signout-revoke.mjs [chromium|firefox] [account]
import { chromium, firefox } from 'playwright';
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

const browser = await engine.launch();
const page = await browser.newPage();
let minted = null;
page.on('response', async res => {
  if (res.request().method() === 'POST' && /\/api\/v2\/account\/tokens$/.test(res.url()) && res.status() === 201) {
    try { const b = await res.json(); minted = { id: b.id, token: b.token }; } catch { /* read below */ }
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
  }
} finally {
  // Teardown: this walk's own token, by the id keel answered for it, on itself; read back.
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
