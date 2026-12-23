// Drives ExpenseSnap in headless Chromium against the local emulators started by launch.sh.
// Usage: node drive.mjs <feature>[,<feature>...|all] [--viewport desktop|phone|both]
// Features: sign-in, add-receipt-photo, add-receipt-pdf, make-report. Evidence goes to $VERIFY_EVIDENCE/<run-id>/.
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const here = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(here, '../../../..');
const RUN = process.env.VERIFY_RUN || '/tmp/verify-expensesnap-run';
const EVIDENCE = process.env.VERIFY_EVIDENCE || '/workspace/verify-expensesnap-evidence';
const BASE = 'http://127.0.0.1:' + (process.env.VERIFY_SITE_PORT || 5188);
const PROJECT = 'demo-expensesnap';
const EMAIL = 'verify@example.test', PASSWORD = 'correct-horse-9';
const FIRESTORE = `http://127.0.0.1:8181/v1/projects/${PROJECT}/databases/(default)/documents`;

const args = process.argv.slice(2);
const vpFlag = args.includes('--viewport') ? args[args.indexOf('--viewport') + 1] : 'both';
const wanted = (args.find((a) => !a.startsWith('--') && a !== vpFlag) || 'all').split(',');
const ALL = ['sign-in', 'add-receipt-photo', 'add-receipt-pdf', 'make-report'];
const features = wanted.includes('all') ? ALL : wanted;
const viewports = vpFlag === 'both' ? ['desktop', 'phone'] : [vpFlag];
const VIEWPORT = { desktop: { viewport: { width: 1280, height: 800 } }, phone: devices['Pixel 5'] };
const runId = process.env.VERIFY_RUN_ID || new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outRoot = path.join(EVIDENCE, runId);

const results = [];
function check(feature, vp, name, ok, detail = '') {
  results.push({ feature, vp, name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${feature}/${vp}  ${name}${detail ? '  -> ' + detail : ''}`);
}

// ---------- fixtures: generated, never committed ----------
async function makeSamples(browser) {
  const dir = path.join(RUN, 'samples');
  const files = { png: path.join(dir, 'lunch-receipt.png'), textPdf: path.join(dir, 'uber-receipt-text.pdf'), scanPdf: path.join(dir, 'scanned-receipt-image.pdf') };
  if (Object.values(files).every((f) => fs.existsSync(f))) return files;
  fs.mkdirSync(dir, { recursive: true });
  const p = await browser.newPage({ viewport: { width: 300, height: 420 } });
  await p.setContent('<body style="margin:0;font-family:monospace;background:#fff"><div id=r style="width:300px;height:420px;padding:20px;box-sizing:border-box"><h2>CORNER CAFE</h2><p>Turkey club ..... 12.50<br>Iced tea ....... 3.25<br>Tax ............ 1.20</p><h1>TOTAL 16.95</h1><p>VISA ****4202</p></div></body>');
  await p.locator('#r').screenshot({ path: files.png });
  await p.setContent('<body style="font-family:Arial;margin:40px"><h1>Uber</h1><p>Thanks for riding</p><h2 style="font-size:48px">Total $37.75</h2><p>Airport to Client Hotel $31.20 / Fees $6.55</p><div style="page-break-before:always"><h1>Page two: itemized fees</h1><p>Booking fee $2.10, airport surcharge $4.45</p></div></body>');
  await p.pdf({ path: files.textPdf, format: 'Letter', printBackground: true });
  await p.close();
  const { PDFDocument } = createRequire(import.meta.url)(path.join(REPO, 'vendor/pdf-lib.min.js'));
  const doc = await PDFDocument.create();
  const img = await doc.embedPng(fs.readFileSync(files.png));
  doc.addPage([300, 420]).drawImage(img, { x: 0, y: 0, width: 300, height: 420 });
  fs.writeFileSync(files.scanPdf, await doc.save());
  return files;
}

// ---------- second views: read what the app stored, straight from the Firestore emulator ----------
async function storedReceipts(uid) {
  const r = await fetch(`${FIRESTORE}/users/${uid}/receipts`, { headers: { Authorization: 'Bearer owner' } });
  const j = await r.json();
  return (j.documents || []).map((d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, v.stringValue ?? v.integerValue ?? v.doubleValue ?? v.booleanValue])));
}
async function storedChunkCount(uid, receiptId) {
  const r = await fetch(`${FIRESTORE}/users/${uid}/receipts/${receiptId}/chunks`, { headers: { Authorization: 'Bearer owner' } });
  return ((await r.json()).documents || []).length;
}
async function waitFor(fn, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await new Promise((r) => setTimeout(r, 400)); }
}

// ---------- one browser context per feature+viewport, with problem logging ----------
async function open(browser, feature, vp) {
  const context = await browser.newContext({ ...VIEWPORT[vp], acceptDownloads: true });
  const page = await context.newPage();
  const problems = [];
  const allow = [/interest-cohort/];
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.log('CSPVIOLATION ' + e.violatedDirective + ' ' + e.blockedURI)));
  page.on('console', (m) => { const t = m.text(); if (t.startsWith('CSPVIOLATION') || m.type() === 'error') if (!allow.some((re) => re.test(t))) problems.push(m.type() + ': ' + t); });
  page.on('pageerror', (e) => problems.push('pageerror: ' + e));
  const dir = path.join(outRoot, feature, vp);
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  const shot = async (name) => { await page.waitForTimeout(400); const f = path.join(dir, String(++n).padStart(2, '0') + '-' + name + '.png'); await page.screenshot({ path: f, animations: 'disabled' }); return f; };
  return { context, page, problems, allow, dir, shot };
}
const tab = (page, t) => page.locator(`[data-tab=${t}]:visible`).first().click();

async function signIn(page) {
  await page.goto(BASE + '/?emulator');
  await page.locator('#accountEmail').fill(EMAIL);
  await page.locator('#accountPassword').fill(PASSWORD);
  await page.locator('#btnSignIn').click();
  await page.locator('#accountSignedOut').waitFor({ state: 'hidden', timeout: 20000 });
  return page.evaluate(() => localStorage.getItem('expensesnap_account_uid'));
}

// Add one receipt the way a person does: open the add flow, choose a file, check the preview, fill the form, save.
async function addReceipt(page, vp, { file, kind, amount, notes }) {
  if (vp === 'desktop') {
    await page.locator('#btnAddReceiptHeader').click();
    await page.setInputFiles('#fileInput', file);
  } else {
    await page.locator('#navHome').click();
    await page.locator('#phUpload').click();
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator(kind === 'pdf' ? '#phPickPdf' : '#phPickGallery').click()]);
    await fc.setFiles(file);
  }
  await page.waitForFunction(() => { const i = document.getElementById('uploadPreviewImg'); return i && i.src.startsWith('data:') && i.naturalWidth > 0; }, null, { timeout: 20000 });
  const preview = await page.evaluate(() => {
    const img = document.getElementById('uploadPreviewImg');
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++;
    return { w: img.naturalWidth, h: img.naturalHeight, darkPx: dark };
  });
  // The app fills Notes itself once it has read a PDF. Let it finish first, or it overwrites what we type.
  if (kind === 'pdf') await page.waitForFunction(() => document.getElementById('inputNotes').value !== '', null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(500);
  const fill = async () => { await page.fill('#inputAmount', String(amount)); await page.fill('#inputNotes', notes); };
  return { preview, fill, save: () => page.click('#btnSaveReceipt') };
}

// ---------- features ----------
const FEATURE = {
  async 'sign-in'(ctx, vp) {
    const { page, shot } = ctx; const F = 'sign-in';
    ctx.allow.push(/status of 400/); // the emulator's 400 for the wrong password is the expected network error
    await page.goto(BASE + '/?emulator');
    check(F, vp, 'signed-out page shows the sign-in form', await page.locator('#accountSignedOut').isVisible());
    await shot('signed-out');
    await page.locator('#accountEmail').fill(EMAIL); await page.locator('#accountPassword').fill('wrong-password-1');
    await page.locator('#btnSignIn').click();
    const bad = await waitFor(async () => { const t = (await page.locator('#accountMessage').innerText()).trim(); return t && !/^Signing in/.test(t) ? t : null; }, 10000);
    check(F, vp, 'wrong password is refused with the friendly message', bad === 'Wrong email or password.', JSON.stringify(bad));
    await shot('wrong-password');
    await page.locator('#accountPassword').fill(PASSWORD);
    await page.locator('#btnSignIn').click();
    await page.locator('#accountSignedOut').waitFor({ state: 'hidden', timeout: 20000 });
    const uid = await page.evaluate(() => localStorage.getItem('expensesnap_account_uid'));
    await shot('signed-in-home');
    await tab(page, 'tab-settings');
    const who = await waitFor(async () => (await page.locator('#accountWho:visible, #mAccountSlot:visible').first().innerText().catch(() => '')).includes(EMAIL));
    check(F, vp, 'Settings says who is signed in', who);
    await shot('settings-account');
    // The old device-to-device Sync (public relay, QR pairing) was removed in v32.
    const syncLeft = await page.locator('#toggleSync, #syncDeskHome, #mSecSync, #mSyncSlot, #syncPairingArea, #modalQrScanner').count()
      + await page.getByText('Sync between devices').count();
    check(F, vp, 'Settings has no old device-to-device Sync section', syncLeft === 0, `${syncLeft} leftover elements`);
    const ver = await page.evaluate(async () => ((await (await fetch('./sw.js')).text()).match(/APP_VERSION = '(\d+)'/) || [])[1]);
    const label = (await page.locator('#mAppVersion').textContent()).trim();
    check(F, vp, 'Settings Version label matches sw.js APP_VERSION', label === 'v' + ver, `${label} vs v${ver}`);
    const users = await (await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:query`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body: '{}' })).json();
    check(F, vp, 'auth emulator knows this uid (second view)', (users.userInfo || []).some((u) => u.localId === uid && u.email === EMAIL), uid);
    await page.reload();
    await page.waitForTimeout(2500);
    check(F, vp, 'reload stays signed in', !(await page.locator('#accountSignedOut').isVisible()));
    await shot('after-reload');
  },

  async 'add-receipt-photo'(ctx, vp, files) { return addAndProve(ctx, vp, 'add-receipt-photo', files.png, 'photo', 16.95, 'Corner Cafe lunch'); },
  async 'add-receipt-pdf'(ctx, vp, files) {
    await addAndProve(ctx, vp, 'add-receipt-pdf', files.textPdf, 'pdf', 37.75, 'Uber airport ride');
    await addAndProve(ctx, vp, 'add-receipt-pdf', files.scanPdf, 'pdf', 18.4, 'Scanned PDF lunch');
  },

  async 'make-report'(ctx, vp, files) {
    const { page, dir, shot } = ctx; const F = 'make-report';
    const n1 = await addAndProve(ctx, vp, F, files.png, 'photo', 16.95, 'Corner Cafe lunch');
    const n2 = await addAndProve(ctx, vp, F, files.textPdf, 'pdf', 37.75, 'Uber airport ride');
    await tab(page, 'tab-pdf');
    const chip = page.locator('.range-chip[data-preset=last_90]:visible').first();
    if (await chip.count()) await chip.click();
    await page.waitForTimeout(1500);
    const phone = vp === 'phone';
    if (!phone) await page.fill('#pdfSubmitterName', 'Verify Tester');
    await shot('pdf-tab-preview');
    const canvas = await waitFor(() => page.evaluate(() => { const c = document.querySelector('#pdfPreviewCanvas, #mPdfPreviewSlot canvas'); if (!c || !c.width) return null; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++; return { w: c.width, h: c.height, dark }; }));
    check(F, vp, 'report preview draws real content', canvas && canvas.dark > 500, JSON.stringify(canvas));
    const btn = phone ? '#mPdfCreate' : '#btnCompilePdf';
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.locator(btn).click()]);
    const pdf = path.join(dir, 'report.pdf'); await dl.saveAs(pdf);
    const info = execFileSync('pdfinfo', [pdf]).toString();
    const pages = Number((info.match(/Pages:\s+(\d+)/) || [])[1]);
    const text = execFileSync('pdftotext', [pdf, '-']).toString();
    check(F, vp, 'downloaded report is a real PDF with pages', pages >= 2, info.split('\n').filter((l) => /Pages|Page size/.test(l)).join(' | '));
    const flat = text.replace(/\s+/g, ' ');
    check(F, vp, 'report lists both receipts added in this run (notes and amounts)', flat.includes(n1) && flat.includes(n2) && /16\.95/.test(flat) && /37\.75/.test(flat), n1 + ' | ' + n2);
    execFileSync('pdftoppm', ['-r', '60', '-png', '-f', '1', '-l', '2', pdf, path.join(dir, 'report-page')]);
    await shot('after-download');
  },
};

// One add-receipt journey with its proof. Used by three features.
let seq = 0;
async function addAndProve(ctx, vp, F, file, kind, amount, label) {
  const { page, shot } = ctx;
  const uid = ctx.uid || (ctx.uid = await signIn(page));
  const before = (await storedReceipts(uid)).length;
  const step = ++seq;
  const notes = `${label} ${vp}-${step}`; // unique per receipt, so old receipts can't satisfy a check
  const a = await addReceipt(page, vp, { file, kind, amount, notes });
  check(F, vp, `${kind} preview shows the receipt (${path.basename(file)})`, a.preview.darkPx > 200, JSON.stringify(a.preview));
  await a.fill();
  await shot(`${kind}-filled`);
  await a.save();
  await page.waitForTimeout(1200);
  await tab(page, 'tab-receipts');
  const shown = await waitFor(async () => (await page.getByText(notes).locator('visible=true').count() > 0));
  check(F, vp, `"${notes}" appears in the receipts list`, shown);
  await shot(`${kind}-in-list`);
  const doc = await waitFor(async () => (await storedReceipts(uid)).find((d) => d.notes === notes));
  check(F, vp, 'Firestore emulator holds the saved receipt (second view)', doc && Number(doc.amount) === amount, JSON.stringify(doc && { amount: doc.amount, notes: doc.notes }));
  const after = (await storedReceipts(uid)).length;
  check(F, vp, 'receipt count in Firestore went up by one', after === before + 1, `${before} -> ${after}`);
  if (doc) {
    const chunks = await waitFor(async () => (await storedChunkCount(uid, doc.id)) || 0);
    check(F, vp, 'the file itself was stored as chunk documents', chunks > 0, `${chunks} chunk(s)`);
  }
  if (kind === 'pdf') {
    const v = await page.evaluate(() => window.pdfjsLib && window.pdfjsLib.version);
    check(F, vp, 'pdf.js loaded and is the pinned version', v === '4.10.38', String(v));
  }
  return notes;
}

// ---------- main ----------
const browser = await launch();
const files = await makeSamples(browser);
for (const feature of features) {
  if (!FEATURE[feature]) { console.error('unknown feature', feature); process.exitCode = 2; continue; }
  for (const vp of viewports) {
    const ctx = await open(browser, feature, vp);
    try { await FEATURE[feature](ctx, vp, files); }
    catch (e) { check(feature, vp, 'journey ran to the end', false, String(e).split('\n')[0]); try { await ctx.shot('FAILED'); } catch {} }
    check(feature, vp, 'no CSP violations, console errors or page errors', ctx.problems.length === 0, ctx.problems.slice(0, 3).join(' || '));
    await ctx.context.close();
  }
}
await browser.close();
fs.mkdirSync(outRoot, { recursive: true });
fs.writeFileSync(path.join(outRoot, 'results.json'), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed. Evidence: ${outRoot}`);
process.exit(failed ? 1 : 0);
