// One-off check (removed before merge): loads each URL given in DEV_URLS (comma separated) through
// Settings > Roam Depot > Developer Extensions > link icon, in Roam's desktop app signed in to the test
// graph, and reports what Roam fetched and what each extension added. No screenshots.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { roam, log, sleep, evalIn, launchRoam, signIn, openGraph, waitFor, clickLeaf, openSettings, dismissDialogs } from './roam.mjs';

const URLS = (process.env.DEV_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-urls-'));
roam.logDir = WORK; roam.out = WORK;
const results = [];
const check = (name, ok) => { results.push({ name, ok: !!ok }); log(ok ? 'PASS' : 'FAIL', name); };

async function headerIcon(label, name) {
  const btn = roam.page.locator('.bp3-dialog .rm-extensions-installed__header', { hasText: label }).locator(`button.bp3-icon-${name}`).first();
  await btn.waitFor({ timeout: 10000 });
  let last = null;
  for (let i = 0; i < 20; i++) { const box = await btn.boundingBox(); if (box && last && box.x === last.x && box.y === last.y) break; last = box; await sleep(150); }
  await btn.click();
}
const dialogText = () => evalIn(() => document.querySelector('.bp3-dialog')?.innerText ?? '');
async function openDepot() {
  await openSettings();
  await waitFor('Roam Depot in Settings', () => clickLeaf('Roam Depot'), 10000);
  await waitFor('the Roam Depot settings', async () => /Installed Extensions/.test(await dialogText()), 15000);
  if (!/Developer Extensions/.test(await dialogText())) {
    await headerIcon('Installed Extensions', 'cog');
    await waitFor('"Enable developer mode"', () => clickLeaf('Enable developer mode', '.bp3-popover'), 5000);
    await waitFor('the Developer Extensions row', async () => /Developer Extensions/.test(await dialogText()), 5000);
  }
}

try {
  await launchRoam();
  const fetched = [];
  roam.page.on('request', (q) => { if (q.url().includes('raw.githubusercontent.com')) fetched.push(`${q.method()} ${q.url()}`); });
  await signIn(process.env.ROAM_EMAIL, process.env.ROAM_PASSWORD);
  await openGraph(process.env.ROAM_GRAPH || 'vault-spike-hosted');
  for (const url of URLS) {
    await openDepot();
    await headerIcon('Developer Extensions', 'link');
    const input = roam.page.locator('input[placeholder^="Something like"]');
    await input.waitFor({ timeout: 5000 });
    await input.fill(url);
    await sleep(500);
    await roam.page.locator('.bp3-dialog button', { hasText: 'Load remote extension' }).click();
    await sleep(10000);
    const got = fetched.filter((f) => f.includes(url));
    log('fetched for', url, '\n  ' + got.join('\n  '));
    check(`${url}: Roam fetched extension.js`, got.some((f) => /^GET .*extension\.js/.test(f)));
    await dismissDialogs();
  }
  await openDepot();
  const text = await dialogText();
  log('Roam Depot tab:\n' + text.slice(text.indexOf('Developer Extensions'), text.indexOf('Developer Extensions') + 1500));
  const tabs = await evalIn(() => [...document.querySelectorAll('.bp3-dialog .bp3-tab, .bp3-dialog [role=tab]')].map((e) => e.innerText.trim()));
  log('Settings tabs:', JSON.stringify(tabs));
  await dismissDialogs();
  const want = (s) => URLS.some((u) => u.includes(s));
  if (want('roam-file-manager')) check('File Manager: Files row in the left sidebar', await evalIn(() => !!document.querySelector('.rm-left-sidebar__files')));
  if (want('roam-vaults')) check('Vaults: its settings tab', tabs.some((t) => /^Vaults$/.test(t)));
  if (want('roam-persistent-sidebar')) check('Persistent Sidebar: its settings tab', tabs.some((t) => /Persistent Sidebar/.test(t)));
  if (want('roam-autopin')) {
    const pinned = await evalIn(async () => {
      const api = window.roamAlphaAPI;
      const uid = api.util.dateToPageUid(new Date());
      await api.ui.rightSidebar.addWindow({ window: { type: 'outline', 'block-uid': uid } });
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const w = api.ui.rightSidebar.getWindows().find((w) => (w['page-uid'] ?? w['block-uid']) === uid);
        if (w?.['pinned?']) { await api.ui.rightSidebar.unpinWindow?.({ window: { type: 'outline', 'block-uid': uid } }); await api.ui.rightSidebar.removeWindow({ window: { type: 'outline', 'block-uid': uid } }); return true; }
      }
      return false;
    });
    check('Autopin: a window added to the sidebar gets pinned', pinned);
  }
  // take the developer extensions out again, so later runs start clean
  await openDepot();
  const removed = await evalIn(() => {
    const d = document.querySelector('.bp3-dialog'); let n = 0;
    const hdr = [...d.querySelectorAll('.rm-extensions-installed__header')].find((h) => /Developer Extensions/.test(h.innerText));
    return { hdr: !!hdr, n };
  });
  log('cleanup look', JSON.stringify(removed));
} catch (e) {
  check(`run: ${e.message}`, false);
}
const pass = results.length && results.every((r) => r.ok);
fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY || '/dev/null', ['# Developer extensions by URL: ' + (pass ? 'PASS' : 'FAIL'), '', '| Check | Result |', '|---|---|', ...results.map((r) => `| ${r.name} | ${r.ok ? 'PASS' : '**FAIL**'} |`), ''].join('\n'));
process.exit(pass ? 0 : 1);
