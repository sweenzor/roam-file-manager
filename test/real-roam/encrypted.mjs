// Probe: what Roam gives an extension for a file in an ENCRYPTED hosted graph (issue #19).
// Signs in, opens (or makes) the encrypted test graph, uploads a small picture, and logs what the
// stored address holds and what roamAlphaAPI.file.get returns for it. Logs only; text that looks like
// an email is blanked before it is logged.
//
//   DISPLAY=:99 ROAM_EMAIL=… ROAM_PASSWORD=… node test/real-roam/encrypted.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { roam, log, sleep, evalIn, launchRoam, killRoam, waitFor, signIn, APP_URL } from './roam.mjs';

const EMAIL = process.env.ROAM_EMAIL, PASSWORD = process.env.ROAM_PASSWORD;
delete process.env.ROAM_EMAIL; delete process.env.ROAM_PASSWORD;
const GRAPH = process.env.ENC_GRAPH || 'rfm-encrypted-test';
// The graph's encryption password: made from the account's password, so it is as secret as that
const ENC_PASSWORD = crypto.createHash('sha256').update(`rfm-encrypted-graph:${PASSWORD}`).digest('base64url').slice(0, 24);
const OUT = path.resolve(process.env.OUT || 'real-roam-out');
fs.mkdirSync(OUT, { recursive: true });
roam.out = OUT; roam.logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'enc-'));

const redact = (s) => String(s).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '***').split(ENC_PASSWORD).join('***');
const say = (...a) => log(...a.map((x) => redact(typeof x === 'string' ? x : JSON.stringify(x))));
const screen = () => evalIn(() => {
  const leaf = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.children.length === 0 && e.textContent.trim()).map((e) => e.textContent.trim().slice(0, 60));
  return {
    hash: location.hash,
    inputs: [...document.querySelectorAll('input, textarea, select')].map((i) => `${i.tagName.toLowerCase()}[type=${i.type}][name=${i.name}][ph=${i.placeholder}][checked=${i.checked}]`),
    buttons: [...document.querySelectorAll('button, .bp3-button, [role=button], a')].map((b) => b.textContent.trim().slice(0, 40)).filter(Boolean).slice(0, 40),
    labels: leaf('label, .bp3-control, .bp3-radio, .bp3-checkbox, .bp3-switch, h1, h2, h3, h4, h5, .bp3-callout, .bp3-dialog *').slice(0, 60),
    api: !!window.roamAlphaAPI?.data?.q, graph: window.roamAlphaAPI?.graph?.name ?? null, type: window.roamAlphaAPI?.graph?.type ?? null,
  };
}).catch((e) => `unreadable: ${e.message}`);
const clickText = (re) => evalIn((src) => {
  const re = new RegExp(src, 'i');
  const el = [...document.querySelectorAll('button, .bp3-button, [role=button], a, label, span, div')].find((e) => re.test(e.textContent.trim()) && e.textContent.trim().length < 60 && (e.children.length === 0 || /BUTTON|A|LABEL/.test(e.tagName)));
  el?.click(); return el ? `${el.tagName} ${el.textContent.trim()}` : null;
}, re.source);

const graphOpen = () => evalIn((g) => !!(window.roamAlphaAPI?.data?.q && window.roamAlphaAPI.graph?.name === g && document.querySelector('.roam-main .roam-article, .roam-main .roam-log-container, .rm-title-display')), GRAPH);

/** Types the encryption password into every password field Roam shows; then, unless `submit` is false,
 *  presses the button under them (Roam's unlock screen: a Password field and "Continue"). */
async function answerPassword(label, submit = true) {
  const fields = roam.page.locator('input[type="password"]');
  const n = await fields.count();
  if (!n) return false;
  say(`${label}: ${n} password fields`);
  for (let i = 0; i < n; i++) await fields.nth(i).fill(ENC_PASSWORD);
  await sleep(300);
  if (!submit) return true;
  const b = roam.page.locator('button, .bp3-button', { hasText: /^(Continue|Unlock( Graph)?)$/ });
  if (await b.count()) { await b.first().click(); say(`${label}: pressed`, await b.first().textContent().catch(() => '?')); } else await fields.nth(n - 1).press('Enter');
  await sleep(5000);
  say(`${label}: then`, await screen(), await evalIn(() => [...document.querySelectorAll('.bp3-callout, .bp3-toast-message, [class*="error"], .bp3-intent-danger')].map((e) => e.textContent.trim().slice(0, 120)).filter(Boolean)).catch(() => ''));
  return true;
}

async function openOrMake() {
  await roam.page.goto(`${APP_URL}/${GRAPH}`);
  for (let t = 0; t < 40; t++) {
    await sleep(3000);
    if (await graphOpen().catch(() => false)) return 'opened';
    if (await answerPassword('open')) continue;
    const s = await screen();
    if (t % 3 === 0) say('opening', s);
    if (typeof s === 'object' && /do(es)? not (exist|have)|not found|no access|permission/i.test(JSON.stringify(s.labels))) break;
    if (t > 15) break;
  }
  // Not there yet: make it from the graph list
  say('graph did not open; going to the graph list to make it');
  await roam.page.goto(`${APP_URL}`);
  await sleep(6000);
  say('graph list', await screen());
  say('clicked', await clickText(/^(\+ ?)?(create new (graph|database)|new graph|create graph|create a new graph)$/));
  await sleep(3000);
  say('new-graph form', await screen());
  await roam.page.locator('input[placeholder="New Hosted Graph Name"]').fill(GRAPH);
  await sleep(300);
  say('checkbox', await evalIn(() => [...document.querySelectorAll('input[type=checkbox]')].map((c) => (c.closest('label')?.innerText ?? c.parentElement?.innerText ?? '').trim().slice(0, 120))));
  // the one checkbox of the form is the encryption one (logged above)
  await roam.page.locator('input[type=checkbox]').last().check({ force: true }).catch((e) => say('check failed', e.message.split('\n')[0]));
  await sleep(1000);
  say('form after ticking', await screen());
  await answerPassword('new graph form', false);
  say('create clicked', await clickText(/^create (hosted|encrypted)( hosted)? graph$/));
  for (let t = 0; t < 40; t++) {
    await sleep(3000);
    if (await graphOpen().catch(() => false)) return 'made';
    if (await answerPassword(`after create ${t}`)) continue;
    if (t % 3 === 0) say('after create', await screen());
  }
  throw new Error('the encrypted graph neither opened nor was made');
}

async function probe() {
  const info = await evalIn(async () => {
    const api = window.roamAlphaAPI, out = { graph: api.graph, fileKeys: Object.keys(api.file ?? {}) };
    out.isEncrypted = api.graph?.isEncrypted ?? api.graph?.encrypted ?? null;
    // a 64x48 picture
    const c = document.createElement('canvas'); c.width = 64; c.height = 48;
    const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 64, 48); g.fillStyle = '#36c'; g.fillRect(16, 12, 32, 24);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    out.uploadedBytes = blob.size;
    const md = await api.file.upload({ file: new File([blob], `rfm-enc-probe-${Date.now()}.png`, { type: 'image/png' }), toast: { hide: true } });
    out.markdown = md;
    const url = md.match(/https?:\/\/[^\s)}\]]+/)?.[0];
    out.url = url;
    try {
      const r = await fetch(url); const b = new Uint8Array(await r.arrayBuffer());
      out.raw = { status: r.status, type: r.headers.get('content-type'), bytes: b.length, head: [...b.slice(0, 8)].map((x) => x.toString(16)).join(' ') };
    } catch (e) { out.raw = String(e); }
    try { const r = await fetch(url.replace(/\?.*$/, '')); out.meta = await r.json(); } catch (e) { out.meta = String(e); }
    const t0 = performance.now();
    try {
      const f = await api.file.get({ url });
      const b = new Uint8Array(await f.arrayBuffer());
      out.get = { ms: Math.round(performance.now() - t0), ctor: f?.constructor?.name, name: f.name, type: f.type, bytes: b.length, head: [...b.slice(0, 8)].map((x) => x.toString(16)).join(' ') };
      const bmp = await createImageBitmap(f).catch((e) => String(e));
      out.get.decoded = typeof bmp === 'string' ? bmp : `${bmp.width}x${bmp.height}`;
    } catch (e) { out.get = `threw: ${e?.message ?? e}`; }
    // file.list: what it says about encrypted files
    try { const l = await api.file.list(); out.list = { n: l.length, sample: l.filter((x) => x.url === url || /enc/.test(x.url)).slice(0, 3) }; } catch (e) { out.list = `threw: ${e?.message ?? e}`; }
    // clean up the probe file
    try { await api.file.delete({ url }); out.deleted = true; } catch (e) { out.deleted = `threw: ${e?.message ?? e}`; }
    return out;
  });
  say('PROBE', info);
}

try {
  await launchRoam();
  await signIn(EMAIL, PASSWORD);
  const how = await openOrMake();
  roam.signedIn = true;
  say('encrypted graph', how, await screen());
  await probe();
} catch (e) {
  say('FAILED', e.message, await screen());
  process.exitCode = 1;
} finally {
  await killRoam('SIGTERM').catch(() => {});
}
