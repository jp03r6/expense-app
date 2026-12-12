// Read-only: open the live page, confirm the sign-in form shows, no CSP violations or page errors. No typing, no clicks.
import { launch } from './browser.mjs';
const url = process.env.LIVE_URL, out = process.env.OUT;
const b = await launch();
const page = await b.newPage({ viewport: { width: 390, height: 800 } });
const problems = [];
page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text()); });
page.on('pageerror', (e) => problems.push(String(e)));
await page.goto(url + '/');
await page.locator('#accountEmail').waitFor({ state: 'visible', timeout: 15000 });
await page.screenshot({ path: out + '/live-signin.png' });
await b.close();
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
