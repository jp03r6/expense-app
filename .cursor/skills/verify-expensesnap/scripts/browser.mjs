// Launch headless Chromium. Playwright's own download may not match the installed npm version (it happens on the box),
// so fall back to any Chromium already in the Playwright cache, then to system Chrome.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export async function launch() {
  try { return await chromium.launch(); } catch (e) { /* fall through */ }
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache/ms-playwright');
  const shells = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse() : [];
  for (const d of shells) {
    const exe = path.join(cache, d, 'chrome-headless-shell-linux64/chrome-headless-shell');
    if (fs.existsSync(exe)) { try { return await chromium.launch({ executablePath: exe }); } catch (e) { /* next */ } }
  }
  return chromium.launch({ channel: 'chrome' });
}
