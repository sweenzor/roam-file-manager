// Drives Roam's real desktop app (the Linux build, under Xvfb) over the Chrome DevTools Protocol with
// Playwright, for run.mjs. Holds one Roam at a time. Same driver as sweenzor/roam-vaults uses.
//
// The build under test is served from a local URL and loaded through Roam Depot's developer mode. Roam
// loads it again from that URL on every launch, so serve() another dist folder and relaunch to switch
// builds. Credentials are passed to signIn() only; Roam itself is started without them in its
// environment. Nothing here logs Roam's own console or log, and shot() takes no screenshot before
// the graph is open.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright-core'); } catch { return require('playwright'); } })();

export const APP_URL = 'https://roamresearch.com/?server-port=3333#/app';
const ROAM_BIN = process.env.ROAM_BIN || 'roam-research';
const CDP_PORT = 9222, SERVE_PORT = 8766;
const EXT_URL = `http://127.0.0.1:${SERVE_PORT}/ci/`;

export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The open Roam: `page` is its main window, `signedIn` turns true once the graph is open. */
export const roam = { browser: null, page: null, signedIn: false, out: null, logDir: null, shotN: 0 };
export const evalIn = (fn, arg) => roam.page.evaluate(fn, arg);

// ---------- processes ----------
export function roamPids() {
  return fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).filter((pid) => {
    try { return /Roam Research|roam-research/.test(fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8')); } catch { return false; }
  });
}

// ---------- extension server (Roam Depot developer extension from URL) ----------
let distDir = null, server = null;
/** Serves `dir` (a built dist folder) at the developer extension URL. Roam picks it up on its next launch. */
export function serve(dir) {
  distDir = path.resolve(dir);
  if (server) return;
  server = http.createServer((q, s) => {
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Allow-Headers': '*', 'Cache-Control': 'no-store' };
    if (q.method === 'OPTIONS') { s.writeHead(204, h); return s.end(); }
    const rel = decodeURIComponent(q.url.split('?')[0]).replace(/^\/ci\//, '');
    const f = path.join(distDir, rel);
    if (!f.startsWith(distDir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { s.writeHead(404, h); return s.end(); }
    h['Content-Type'] = f.endsWith('.js') ? 'text/javascript' : f.endsWith('.md') ? 'text/markdown' : 'text/plain';
    s.writeHead(200, h); s.end(q.method === 'HEAD' ? undefined : fs.readFileSync(f));
  }).listen(SERVE_PORT, '127.0.0.1');
}
export const stopServing = () => server?.close();

// ---------- Roam ----------
/** Starts Roam. `logDir` gets Roam's own log, which is never published. */
export async function launchRoam() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ROAM_|GITHUB_TOKEN|ACTIONS_)/.test(k)));
  const out = fs.openSync(path.join(roam.logDir, 'roam.log'), 'a');
  // HEAP_MB: more memory for Roam's window, for a graph too large to load in the default
  const heap = process.env.HEAP_MB ? [`--js-flags=--max-old-space-size=${+process.env.HEAP_MB}`] : [];
  spawn(ROAM_BIN, ['--no-sandbox', `--remote-debugging-port=${CDP_PORT}`, ...heap], { env, detached: true, stdio: ['ignore', out, out] }).unref();
  for (let i = 0; i < 90; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
      if (list.some((t) => t.type === 'page' && t.url.includes('roamresearch.com'))) break;
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  roam.browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
  const ctx = roam.browser.contexts()[0];
  roam.page = null;
  for (let i = 0; i < 30 && !roam.page; i++) {
    roam.page = ctx.pages().find((p) => p.url().includes('roamresearch.com') && !p.url().includes('sw.js')) ?? null;
    if (!roam.page) await sleep(1000);
  }
  if (!roam.page) throw new Error('Roam window not found over CDP');
  // Only the extension's own messages and page errors; Roam's console is not ours to publish.
  roam.page.on('console', (m) => { if (m.text().includes('[roam-file-manager]')) log('[page]', m.text().slice(0, 300)); });
  roam.page.on('pageerror', (e) => { if (/file-manager|rfm-/i.test(e.stack ?? e.message)) log('[pageerror]', e.message.slice(0, 300)); });
  roam.page.on('crash', () => log('[crash] Roam\'s window crashed'));
  roam.page.on('close', () => log('[close] Roam\'s window closed'));
  await roam.page.setViewportSize?.({ width: 1200, height: 773 }).catch(() => {});
}
/** Stops Roam with `signal`, then kills what is still running after `grace` ms. Returns true if
 *  anything had to be killed. SIGKILL goes to every Roam process, as a crash would. Any other signal
 *  goes to the main process only, which then quits the way closing the window does: signalling the
 *  helpers as well would stop the storage process before it writes out localStorage, which Chromium
 *  saves lazily, so the next start would see stale values. */
export async function killRoam(signal = 'SIGKILL', grace = 15000) {
  try { await roam.browser?.close(); } catch { /* already gone */ }
  roam.browser = null; roam.page = null;
  const pids = roamPids();
  const main = pids.filter((pid) => { try { return !fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('--type='); } catch { return false; } });
  for (const pid of signal === 'SIGKILL' || !main.length ? pids : main) { try { process.kill(+pid, signal); } catch { /* gone */ } }
  for (let t = 0; t < grace && roamPids().length; t += 500) await sleep(500);
  const left = roamPids();
  for (const pid of left) { try { process.kill(+pid, 'SIGKILL'); } catch { /* gone */ } }
  await sleep(1000);
  return signal !== 'SIGKILL' && left.length > 0;
}
export async function waitFor(label, fn, timeout = 30000, every = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { const last = await fn(); if (last) return last; } catch (e) {
      // a page that is navigating is waited for; a window that is gone never comes back
      if (/has been closed|Target closed/i.test(e?.message ?? '')) throw new Error(`Roam's window closed while waiting for ${label}`);
    }
    await sleep(every);
  }
  throw new Error(`timed out after ${timeout / 1000} s waiting for ${label}`);
}
export async function shot(name) {
  if (!roam.signedIn || !roam.page || !roam.out) return; // never photograph the sign-in screen
  const f = path.join(roam.out, `${String(++roam.shotN).padStart(2, '0')}-${name}.png`);
  await roam.page.screenshot({ path: f }).catch((e) => log('screenshot failed', e.message));
}

export async function signIn(email, password) {
  const page = roam.page;
  const form = await waitFor('the sign-in form or a graph', () => evalIn(() =>
    document.querySelector('input[name="password"], input[type="password"]') ? 'form'
      : document.querySelector('.roam-app, .rm-graph-list, .roam-body') || /HOSTED GRAPHS/i.test(document.body.innerText) ? 'in' : null), 90000);
  if (form === 'in') { log('already signed in'); return; }
  if (!email || !password) throw new Error('ROAM_EMAIL and ROAM_PASSWORD are not set');
  let step = 'email';
  try {
    await page.fill('input[name="email"], input[type="email"]', email);
    step = 'password';
    await page.focus('input[name="password"], input[type="password"]');
    await page.keyboard.insertText(password);
    step = 'Sign In button';
    await page.locator('button', { hasText: /^Sign In$/ }).first().click();
  } catch (e) {
    // only the first line, with the credentials blanked: Playwright's call log can quote input
    const why = e.message.split('\n')[0].split(email).join('***').split(password).join('***');
    throw new Error(`could not fill in the sign-in form (${step}): ${why}`);
  }
  await waitFor('sign-in to finish', () => evalIn(() => !document.querySelector('input[type="password"]')), 60000)
    .catch(() => { throw new Error('sign-in failed: check the ROAM_EMAIL and ROAM_PASSWORD secrets'); });
  log('signed in');
}
export async function openGraph(graph, timeout = 180000) {
  if (!roam.page.url().includes(`#/app/${graph}`)) await roam.page.goto(`${APP_URL}/${graph}`);
  try {
    await waitFor(`graph ${graph} to load`, () => evalIn(() => {
      if (/error loading your graph/i.test(document.body.innerText)) throw new Error('graph error');
      return !!(window.roamAlphaAPI?.data?.q && document.querySelector('.roam-main .roam-article, .roam-main .roam-log-container, .rm-title-display'));
    }), timeout);
  } catch (e) {
    // say what kind of screen Roam is on, without quoting it: the log is public
    const where = await evalIn(() => {
      const t = document.body.innerText;
      return [location.hash.split('/').slice(0, 3).join('/'),
        /sign in|log in/i.test(t) && 'sign-in form', /hosted graphs/i.test(t) && 'graph list', /do(es)? not have (access|permission)|not authorized|no access/i.test(t) && 'no access',
        /error/i.test(t) && 'an error', /loading|syncing/i.test(t) && 'loading', !!window.roamAlphaAPI && 'api ready', `${t.length} chars`].filter(Boolean).join(', ');
    }).catch(() => 'page not readable');
    throw new Error(`${e.message} (Roam shows: ${where})`);
  }
  roam.signedIn = true;
  await dismissDialogs();
  log('graph open');
}
export async function dismissDialogs() {
  for (let i = 0; i < 3; i++) {
    if (!(await evalIn(() => !!document.querySelector('.bp3-dialog, .bp3-overlay-open')))) return;
    await roam.page.keyboard.press('Escape'); await sleep(500);
  }
}
/** Opens the page `title` in the main window, creating it if the graph doesn't have it. Returns
 *  true if it had to be created. */
export async function openPage(title) {
  await dismissDialogs();
  const created = await evalIn(async (title) => {
    const api = window.roamAlphaAPI;
    const exists = api.data.q('[:find ?u . :in $ ?t :where [?p :node/title ?t] [?p :block/uid ?u]]', title);
    if (!exists) await api.data.page.create({ page: { title } });
    await api.ui.mainWindow.openPage({ page: { title } });
    return !exists;
  }, title);
  await waitFor(`the page "${title}"`, () => evalIn((t) => document.querySelector('.roam-article .rm-title-display')?.textContent.trim() === t, title), 20000);
  return created;
}

// ---------- Settings dialog ----------
export const clickLeaf = (text, scope = '.bp3-dialog') => evalIn(([text, scope]) => {
  const el = [...document.querySelectorAll(`${scope} *`)].find((e) => e.children.length === 0 && e.textContent.trim() === text);
  el?.click(); return !!el;
}, [text, scope]);
export async function openSettings() {
  if (await evalIn(() => !!document.querySelector('.bp3-dialog .rm-settings, .bp3-dialog'))) return;
  const more = roam.page.locator('.rm-topbar .bp3-icon-more').first();
  if (await more.count()) await more.click(); else await roam.page.mouse.click(1088, 22);
  await waitFor('the More menu', () => evalIn(() => !!document.querySelector('.bp3-menu-item')), 5000);
  await evalIn(() => [...document.querySelectorAll('.bp3-menu-item')].find((e) => /^Settings/.test(e.innerText.trim()))?.click());
  await waitFor('the Settings dialog', () => evalIn(() => !!document.querySelector('.bp3-dialog')), 10000);
}
/** Clicks the icon button `name` (cog, link, ...) in the Roam Depot section header that reads `label`. */
async function clickHeaderIcon(label, name) {
  const btn = roam.page.locator('.bp3-dialog .rm-extensions-installed__header', { hasText: label }).locator(`button.bp3-icon-${name}`).first();
  await btn.waitFor({ timeout: 10000 });
  // the header moves for a moment while Roam Depot lays out, so wait until it stays put
  let last = null;
  for (let i = 0; i < 20; i++) {
    const box = await btn.boundingBox();
    if (box && last && box.x === last.x && box.y === last.y) break;
    last = box; await sleep(150);
  }
  await btn.click();
}
const LOADED = '.rm-left-sidebar__files';
export const extensionLoaded = () => evalIn((sel) => !!document.querySelector(sel), LOADED);
/** Loads the served build through Settings > Roam Depot > Developer Extensions, unless Roam already
 *  loaded it at launch (it remembers the URL on this device). */
export async function loadDevExtension() {
  const page = roam.page;
  await evalIn(() => window.roamAlphaAPI.ui.leftSidebar.open());
  await sleep(3000);
  if (await extensionLoaded()) { log('developer extension already loaded'); return; }
  await openSettings();
  await waitFor('Roam Depot in Settings', () => clickLeaf('Roam Depot'), 10000);
  await waitFor('the Roam Depot settings', () => evalIn(() => /Installed Extensions/.test(document.querySelector('.bp3-dialog')?.innerText ?? '')), 15000);
  if (!(await evalIn(() => /Developer Extensions/.test(document.querySelector('.bp3-dialog')?.innerText ?? '')))) {
    await clickHeaderIcon('Installed Extensions', 'cog');
    await waitFor('"Enable developer mode"', () => clickLeaf('Enable developer mode', '.bp3-popover'), 5000);
    await waitFor('the Developer Extensions row', () => evalIn(() => /Developer Extensions/.test(document.querySelector('.bp3-dialog')?.innerText ?? '')), 5000);
  }
  await clickHeaderIcon('Developer Extensions', 'link');
  const input = page.locator('input[placeholder^="Something like"]');
  await input.waitFor({ timeout: 5000 });
  await input.fill(EXT_URL);
  await sleep(500); // an instant click after typing loads nothing: Roam's input state lags a moment
  await page.locator('.bp3-dialog button', { hasText: 'Load remote extension' }).click();
  await waitFor('the Files row in the left sidebar', extensionLoaded, 30000);
  await dismissDialogs();
}

// ---------- the encrypted test graph ----------
/** The test account's encrypted hosted graph (issue #19). Made by encrypted.mjs the first time. */
export const ENCRYPTED_GRAPH = process.env.ENC_GRAPH || 'rfm-encrypted-test';
/** Its encryption password, made from the account's password, so it is as secret as that and needs no secret of its own. */
export const encryptionPassword = (accountPassword) => crypto.createHash('sha256').update(`rfm-encrypted-graph:${accountPassword}`).digest('base64url').slice(0, 24);
const encryptedOpen = (graph) => evalIn((g) => !!(window.roamAlphaAPI?.data?.q && window.roamAlphaAPI.graph?.name === g
  && document.querySelector('.roam-main .roam-article, .roam-main .roam-log-container, .rm-title-display')), graph);
/** Opens the encrypted graph, typing its password on Roam's unlock screen (a Password field, then Continue).
 *  With `make`, a graph that isn't there is made first: Create Graph on the graph list, its name, Encrypted,
 *  the password twice, Create Hosted Graph. Returns 'opened' or 'made'. */
export async function openEncryptedGraph(password, { graph = ENCRYPTED_GRAPH, make = false } = {}) {
  const unlock = async () => {
    const field = roam.page.locator('input[type="password"]');
    if ((await field.count()) !== 1 || !(await field.isVisible())) return false;
    await field.fill(password, { timeout: 5000 });
    await sleep(300);
    const go = roam.page.locator('button, .bp3-button', { hasText: /^Continue$/ });
    if (await go.count()) await go.first().click({ timeout: 5000 }); else await field.press('Enter', { timeout: 5000 });
    await sleep(3000);
    return true;
  };
  const where = () => evalIn(() => `${location.hash.split('/').slice(0, 3).join('/')}, ${document.querySelectorAll('input[type=password]').length} password fields, api ${!!window.roamAlphaAPI?.data?.q}`).catch((e) => `unreadable: ${e.message.split('\n')[0]}`);
  const wait = async (tries) => {
    for (let t = 0; t < tries; t++) {
      if (t % 5 === 0) log(`encrypted graph: waiting (${t}/${tries}): ${await where()}`);
      if (await encryptedOpen(graph).catch(() => false)) return true;
      if (!(await unlock().catch(() => false))) await sleep(2000);
    }
    return false;
  };
  // a change of address alone doesn't always switch graphs (from a local graph, for one): then Roam is reloaded
  await roam.page.goto(`${APP_URL}/${graph}`);
  let how = 'opened';
  if (!(await wait(10))) { await roam.page.reload().catch(() => {}); await sleep(3000); }
  if (!(await wait(25))) {
    await roam.page.goto(APP_URL);
    await waitFor('the graph list', () => evalIn(() => /hosted graphs/i.test(document.body.innerText)), 60000);
    await sleep(2000);
    // a graph the list has is never made again: it is opened from there
    const listed = await evalIn((g) => [...document.querySelectorAll('button, a, .bp3-button, span, div')].some((e) => e.children.length === 0 && e.textContent.trim() === g), graph);
    if (listed || !make) {
      await evalIn((g) => [...document.querySelectorAll('button, a, .bp3-button, span, div')].find((e) => e.children.length === 0 && e.textContent.trim() === g)?.click(), graph);
      if (!(await wait(30))) throw new Error(`the encrypted graph ${graph} did not open${listed ? '' : ' (it is not on the graph list)'}`);
      roam.signedIn = true;
      await dismissDialogs();
      log('encrypted graph opened from the graph list');
      return how;
    }
    await roam.page.locator('button', { hasText: /^Create Graph$/ }).first().click();
    const name = roam.page.locator('input[placeholder="New Hosted Graph Name"]');
    await name.waitFor({ timeout: 10000 });
    await name.fill(graph);
    // the form's one checkbox: "Encrypted"; it adds the two password fields
    await roam.page.locator('input[type=checkbox]').last().check({ force: true });
    await roam.page.locator('input[placeholder="Encryption Password"]').fill(password);
    await roam.page.locator('input[placeholder="Confirm Password"]').fill(password);
    await sleep(300);
    await roam.page.locator('button', { hasText: /^Create Hosted Graph$/ }).click();
    if (!(await wait(40))) throw new Error(`the encrypted graph ${graph} was not made`);
    how = 'made';
  }
  roam.signedIn = true;
  await dismissDialogs();
  log(`encrypted graph ${how}`);
  return how;
}
