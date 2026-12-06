// Records the demo GIF of File Manager in Roam's real desktop app (the Linux build, under Xvfb), signed
// in to the hosted test graph with the build loaded through Roam Depot's developer mode.
//
//   DISPLAY=:99 ROAM_EMAIL=… ROAM_PASSWORD=… OUT=docs/images node test/real-roam/demo-gif.mjs
//
// The same made-up kitchen renovation as screenshots.mjs: it uploads the files, records, and deletes
// the files and pages again. Nothing is deleted through the extension: both confirmations are cancelled.
// See .github/workflows/demo-gif.yml.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  roam, log, sleep, evalIn, serve, stopServing, launchRoam, killRoam, waitFor, signIn, openGraph,
  dismissDialogs, loadDevExtension, extensionLoaded,
} from './roam.mjs';
import { buildDemoFiles } from './demo-files.mjs';
import { Recorder } from './recorder.mjs';

const EMAIL = process.env.ROAM_EMAIL, PASSWORD = process.env.ROAM_PASSWORD;
delete process.env.ROAM_EMAIL; delete process.env.ROAM_PASSWORD;
const GRAPH = process.env.ROAM_GRAPH || 'vault-spike-hosted';
const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.resolve(process.env.OUT || 'docs/images');
const WIDTH = 1280, HEIGHT = 800;
const VIEW = '.rfm-view', ROW = `${VIEW} .rm-pages-row:not(.rm-pages-row-header)`, DIALOG = '.confirmation-content-dialog';

fs.mkdirSync(OUT, { recursive: true });
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'real-roam-'));
roam.logDir = WORK;
const DIST = path.join(WORK, 'dist');
fs.mkdirSync(DIST);
for (const f of ['extension.js', 'README.md']) fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f));

// The pages, top to bottom. {name} stands for the upload of that name, in the form Roam writes it.
// The last page is where the two files that end up unused start out.
const PAGES = {
  'Kitchen renovation': [
    'Plan we agreed on with the architect {kitchen-floor-plan.png}',
    'Cabinets on the north wall {north-wall-elevation.png}',
    'How you walk through it {walkthrough-route}',
    'Where the money has gone so far {budget-chart.png} {budget.csv}',
  ],
  'Paint and finishes': [
    'Shortlist after the sample pots {paint-shortlist.png}',
    'Worktop samples from the showroom {worktop-samples.jpg}',
    'Tiles for the splashback {tile-samples.jpg}',
    'Colours have to work with the plan {kitchen-floor-plan.png}',
  ],
  'Joinery quotes': [
    'Harbour & Pine sent theirs {joinery-quote.pdf}',
    'They priced it from this plan {kitchen-floor-plan.png}',
    'and this elevation {north-wall-elevation.png}',
  ],
  'Site visit': [
    'Notes to self on the way home {site-visit-voice-memo.wav}',
  ],
  'Kitchen ideas, early': [
    'First go at the layout {kitchen-layout-v1.png}',
    'Appliance sizes {appliance-specifications.pdf}',
  ],
};
const UNUSED_PAGE = 'Kitchen ideas, early';
const UNUSED = ['kitchen-layout-v1.png', 'appliance-specifications.pdf'];
const PLAN = 'kitchen-floor-plan.png';
// the samples uploaded for the looks picture (screenshots.mjs), named here so a leftover of them is removed
const SAMPLE_NAMES = ['meadow.heic', 'tile-order.pdf', 'brief-with-thumbnail.docx', 'quotes.xlsx', 'notes.md', 'budget.json', 'kitchen-plan.pptx', 'meadow.tif', 'paint-guide.html', 'cabinet-sizes.csv', 'shopping-list.txt'];

/** Removes the demo pages, and the uploads their blocks hold, that an earlier run left behind. */
const removeLeftovers = () => evalIn(async ([pages, SAMPLE_NAMES]) => {
  const api = window.roamAlphaAPI; let n = 0;
  for (const title of Object.keys(pages)) {
    const uid = api.data.q('[:find ?u . :in $ ?t :where [?p :node/title ?t] [?p :block/uid ?u]]', title);
    if (!uid) continue;
    const strings = api.data.q('[:find [?s ...] :in $ ?t :where [?p :node/title ?t] [?b :block/page ?p] [?b :block/string ?s]]', title) ?? [];
    for (const url of new Set(strings.flatMap((s) => s.match(/https:\/\/firebasestorage[^\s)}]+/g) ?? []))) { try { await api.file.delete({ url }); n++; } catch { /* gone already */ } }
    await api.data.page.delete({ page: { uid } });
  }
  // Files earlier runs left in the graph, so that the pictures show this run's files only: Real Roam's own
  // test files (fm-ci-…, such as the picture Roam stores for a PDF highlight), and demo or sample files of the
  // names used here that no block holds any more. Runs never overlap (concurrency group real-roam).
  const names = new Set([...Object.values(pages).flat().flatMap((s) => [...s.matchAll(/\{([^}]+)\}/g)].map((m) => m[1])), ...SAMPLE_NAMES]);
  const inBlocks = (api.data.q('[:find [?s ...] :where [?b :block/string ?s] [(clojure.string/includes? ?s "firebasestorage")]]') ?? []).join('\n');
  for (const f of (await api.file.list?.().catch(() => null)) ?? []) {
    const name = f.filename ?? '';
    const ours = /^fm-ci-/.test(name) || names.has(name) || names.has(name.replace(/\.[^.]+$/, ''));
    if (!ours || inBlocks.includes(f.url.replace(/\?.*$/, ''))) continue;
    try { await api.file.delete({ url: f.url }); n++; } catch { /* gone already */ }
  }
  return n;
}, [PAGES, SAMPLE_NAMES]);

/** Uploads the demo files and writes the pages. Returns { urls: {name: url}, blocks: {name: [uid]}, pages: [uid] }. */
const makeDemo = async () => {
  // as an expression, so that Roam's page needs no eval of its own
  await roam.page.evaluate(`window.__rfmDemoFiles = ${buildDemoFiles.toString()}; undefined`);
  return evalIn(makeDemoInPage, PAGES);
};
const makeDemoInPage = async (PAGES) => {
  const api = window.roamAlphaAPI;
  const files = await window.__rfmDemoFiles();
  delete window.__rfmDemoFiles;
  const out = { urls: {}, blocks: {}, pages: [], names: Object.keys(files), sizes: {} };
  const md = {};
  for (const [name, file] of Object.entries(files)) {
    // Roam allows 10 uploads a second, and a local graph's are that quick
    await new Promise((r) => setTimeout(r, 150));
    const text = await api.file.upload({ file, toast: { hide: true } });
    const url = text.match(/(https:\/\/firebasestorage|local-asset:\/\/)[^\s)}]+/)[0];
    out.urls[name] = url; out.sizes[name] = file.size;
    md[name] = text.includes(url) && /^(!\[|\{\{|\[)/.test(text.trim()) ? text.trim() : `[${name}](${url})`;
  }
  const fileOf = (key) => out.names.find((n) => n === key || n.startsWith(`${key}.`));
  for (const [title, lines] of Object.entries(PAGES)) {
    const pageUid = api.util.generateUID();
    await api.data.page.create({ page: { title, uid: pageUid } });
    out.pages.push(pageUid);
    for (const [order, line] of lines.entries()) {
      const uid = api.util.generateUID();
      const string = line.replace(/\{([^}]+)\}/g, (_, key) => { const name = fileOf(key); (out.blocks[name] ??= []).push(uid); return md[name]; });
      await api.data.block.create({ location: { 'parent-uid': pageUid, order }, block: { uid, string } });
    }
  }
  await new Promise((r) => setTimeout(r, 1000));
  return out;
};

const rows = () => evalIn((ROW) => [...document.querySelectorAll(ROW)].map((r) => ({
  name: r.querySelector('.rm-pages-title-text')?.textContent.trim(),
  size: r.querySelector('.rfm-col-size')?.textContent.trim(),
  mentions: r.querySelector('.rfm-col-mentions')?.textContent.trim(),
})), ROW);
const inRow = (name, selector) => evalIn(([ROW, name, selector]) => {
  const row = [...document.querySelectorAll(ROW)].find((r) => r.querySelector('.rm-pages-title-text')?.textContent.trim() === name);
  const b = row?.querySelector(selector)?.getBoundingClientRect();
  return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
}, [ROW, name, selector]);
const picturesLoaded = (scope) => evalIn((scope) => [...document.querySelectorAll(`${scope} img`)].every((i) => i.complete && i.naturalWidth > 0), scope);
const openFilesQuietly = async () => {
  await evalIn(() => window.roamAlphaAPI.ui.leftSidebar.open());
  await waitFor('the Files row', extensionLoaded, 10000);
  await evalIn(() => document.querySelector('.rm-left-sidebar__files').click());
  await waitFor('the Files list', () => evalIn((v) => !!document.querySelector(v), VIEW), 10000);
};
const closeFiles = async () => {
  await evalIn(() => document.querySelector('.rm-left-sidebar__daily-notes').click());
  await waitFor('the list to close', () => evalIn((v) => !document.querySelector(v), VIEW), 10000);
};

let cdp = null, rec = null, demo = null;
async function main() {
  serve(DIST);
  await launchRoam();
  await signIn(EMAIL, PASSWORD);
  await openGraph(GRAPH);
  cdp = await roam.page.context().newCDPSession(roam.page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await sleep(1000);
  await loadDevExtension();
  const left = await removeLeftovers();
  if (left) log('removed', left, 'files of an earlier run');
  demo = await makeDemo();
  log('uploaded', demo.names.length, 'files');
  const VIDEO = demo.names.find((n) => n.startsWith('walkthrough-route.'));
  const mine = (list) => list.filter((r) => demo.names.includes(r.name));

  // Backstage: Files sees every file in a block once, then two files lose their blocks (unused).
  await openFilesQuietly();
  await waitFor('every demo file in the list', async () => mine(await rows()).length === demo.names.length, 60000);
  await waitFor('sizes', async () => mine(await rows()).every((r) => r.size), 60000);
  for (const name of UNUSED) for (const uid of demo.blocks[name]) await evalIn((uid) => window.roamAlphaAPI.data.block.delete({ block: { uid } }), uid);
  await evalIn(async (title) => { const api = window.roamAlphaAPI; const uid = api.data.q('[:find ?u . :in $ ?t :where [?p :node/title ?t] [?p :block/uid ?u]]', title); if (uid) await api.data.page.delete({ page: { uid } }); }, UNUSED_PAGE);
  await sleep(1500);
  await closeFiles();
  await evalIn(() => window.roamAlphaAPI.ui.rightSidebar.close());
  await evalIn(() => document.querySelectorAll('.bp3-toast .bp3-button').forEach((b) => b.click()));
  await openFilesQuietly(); // warm: pictures and stills are cached for the recording
  await waitFor('0 mentions for the unused files', async () => (await rows()).filter((r) => UNUSED.includes(r.name) && r.mentions === '0').length === UNUSED.length, 30000);
  await waitFor('the pictures in the list', () => picturesLoaded(VIEW), 30000);
  await waitFor('the video\'s still', () => inRow(VIDEO, '.rfm-still img'), 30000);
  await closeFiles();
  await sleep(1500);

  rec = new Recorder(path.join(WORK, 'frames'), { width: WIDTH, height: HEIGHT });
  await rec.attach(roam.page, cdp);
  await rec.moveTo(WIDTH * 0.45, HEIGHT * 0.45, 10);
  await rec.resume();

  // 1. Files, from the left sidebar
  await rec.caption('File Manager: every file uploaded to your graph');
  await rec.hold(600);
  await rec.click('.rm-left-sidebar__files');
  await waitFor('the list', async () => mine(await rows()).length === demo.names.length, 15000);
  await waitFor('the pictures in the list', () => picturesLoaded(VIEW), 15000).catch(() => {});
  await rec.hold(1000);

  // 2. Hovering a picture shows it larger
  let at = await inRow('tile-samples.jpg', '.rfm-thumb');
  await rec.moveTo(at.x, at.y, 450);
  await waitFor('the larger picture', () => evalIn(() => { const i = document.querySelector('.rfm-preview img'); return !!i && i.complete && i.naturalWidth > 0; }), 15000);
  await rec.hold(1200);

  // 3. Sort by size, then by mentions
  await rec.caption('Sort by size, mentions, type or date');
  await rec.click(`${VIEW} .rm-pages-row-header [data-col="size"] .sort-button.desc`);
  await rec.hold(1100);
  await rec.click(`${VIEW} .rm-pages-row-header [data-col="mentions"] .sort-button.desc`);
  await rec.hold(1100);

  // 4. Search
  await rec.caption('Search by file or page name');
  await rec.click(`${VIEW} .search-input`);
  await rec.type('paint', 90);
  await rec.hold(1300);
  await roam.page.fill(`${VIEW} .search-input`, '');
  await rec.hold(300);

  // 5. Mentions open in the right sidebar
  await rec.caption('Mentions open in the right sidebar');
  at = await inRow(PLAN, '.rm-clickable-pill');
  await rec.clickAt(at.x, at.y);
  await waitFor('the blocks in the right sidebar', () => evalIn((uids) => { const w = window.roamAlphaAPI.ui.rightSidebar.getWindows().map((x) => x['block-uid']); return uids.every((u) => w.includes(u)); }, demo.blocks[PLAN]), 10000);
  await waitFor('the pictures in the sidebar', () => evalIn(() => [...document.querySelectorAll('#right-sidebar img')].every((i) => i.complete && i.naturalWidth > 0)), 15000).catch(() => {});
  await rec.hold(1800);
  rec.pause();
  await evalIn(async (uids) => { const s = window.roamAlphaAPI.ui.rightSidebar; for (const uid of uids) await s.removeWindow({ window: { type: 'block', 'block-uid': uid } }); await s.close(); }, demo.blocks[PLAN]);
  await roam.page.click(`${VIEW} .rm-pages-row-header [data-col="added"] .sort-button.desc`).catch(() => {});
  await evalIn(() => window.roamAlphaAPI.ui.leftSidebar.close());
  await sleep(1200);
  // the open sidebar can leave the window scrolled sideways
  await evalIn(() => { for (const e of [document.scrollingElement, ...document.querySelectorAll('.roam-app, .roam-main, .roam-body, #app, body')]) if (e && e.scrollLeft) e.scrollLeft = 0; });
  await sleep(300);
  await rec.resume();

  // 6. Unused files, and their delete confirmation (cancelled)
  await rec.caption('Find files no block uses any more');
  await rec.click(`${VIEW} .bp3-icon-filter`);
  await waitFor('the filter', () => evalIn(() => !!document.querySelector('.bp3-popover .bp3-switch')), 5000);
  await sleep(300);
  const unusedSwitch = await evalIn(() => {
    const l = [...document.querySelectorAll('.bp3-popover label')].find((e) => e.textContent.trim() === 'Unused');
    const r = (l.querySelector('.bp3-control-indicator') ?? l).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await rec.clickAt(unusedSwitch.x, unusedSwitch.y);
  await waitFor('only the unused files', async () => { const list = await rows(); return list.length > 0 && list.every((r) => r.mentions === '0'); }, 10000);
  await rec.hold(800);
  await roam.page.keyboard.press('Escape');
  await evalIn(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  await rec.hold(300);
  await rec.caption('Delete, after you confirm');
  for (const name of UNUSED) { const p = await inRow(name, '.bp3-control-indicator'); if (p) await rec.clickAt(p.x, p.y); }
  await rec.click(`${VIEW} .bp3-icon-trash`);
  await waitFor('the confirmation', () => evalIn((d) => !!document.querySelector(d), DIALOG), 5000);
  await waitFor('the pictures in the confirmation', () => picturesLoaded(DIALOG), 15000).catch(() => {});
  await rec.hold(2200);
  await rec.click(`${DIALOG} .cancel-button`);
  await waitFor('the confirmation to close', () => evalIn((d) => !document.querySelector(d), DIALOG), 5000);
  rec.pause();
  for (const name of UNUSED) { const p = await inRow(name, '.bp3-control-indicator'); if (p) await roam.page.mouse.click(p.x, p.y); }
  await roam.page.click(`${VIEW} .bp3-icon-filter`);
  await waitFor('the filter', () => evalIn(() => !!document.querySelector('.bp3-popover .bp3-switch')), 5000);
  await evalIn(() => [...document.querySelectorAll('.bp3-popover label')].find((e) => e.textContent.trim() === 'Unused').querySelector('input').click());
  await evalIn(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
  await waitFor('every file again', async () => mine(await rows()).length === demo.names.length, 10000);
  await sleep(800);
  await roam.page.mouse.move(rec.x, rec.y);
  await rec.resume();

  // 7. A file blocks still use: the confirmation warns
  await rec.caption('Files still in use get a warning first');
  for (const name of [PLAN, 'joinery-quote.pdf']) { const p = await inRow(name, '.bp3-control-indicator'); if (p) await rec.clickAt(p.x, p.y); }
  await rec.click(`${VIEW} .bp3-icon-trash`);
  await waitFor('the confirmation', () => evalIn((d) => !!document.querySelector(d), DIALOG), 5000);
  await waitFor('the pictures in the confirmation', () => picturesLoaded(DIALOG), 15000).catch(() => {});
  await rec.hold(3000);
  await rec.click(`${DIALOG} .cancel-button`);
  await waitFor('the confirmation to close', () => evalIn((d) => !document.querySelector(d), DIALOG), 5000);
  rec.pause();
  for (const name of [PLAN, 'joinery-quote.pdf']) { const p = await inRow(name, '.bp3-control-indicator'); if (p) await roam.page.mouse.click(p.x, p.y); }
  await sleep(600);
  await roam.page.mouse.move(rec.x, rec.y);
  await rec.resume();

  // 8. Thumbnails
  await rec.caption('Or see them all as thumbnails');
  await rec.click(`${VIEW} .rfm-grid-button`);
  await waitFor('the tiles', () => evalIn((v) => document.querySelectorAll(`${v} .rfm-tile`).length, VIEW).then((n) => n >= demo.names.length), 10000);
  await waitFor('the pictures in the tiles', () => picturesLoaded(VIEW), 15000).catch(() => {});
  await rec.moveTo(WIDTH - 40, HEIGHT - 120, 400);
  await rec.hold(3000);
  rec.pause();
  await rec.caption('');
  await roam.page.click(`${VIEW} .rfm-grid-button`).catch(() => {});

  const size = rec.finish(path.join(OUT, 'demo.gif'), { speed: 1.45 });
  log('gif', (size / 1e6).toFixed(1), 'MB');

  const stored = await evalIn((urls) => Promise.all(urls.map((u) => fetch(u.replace(/\?.*$/, '')).then((r) => r.status, () => 0))), Object.values(demo.urls));
  if (!stored.every((s) => s === 200)) throw new Error(`a demo file went missing: ${stored.join(' ')}`);
}

let failure = '';
try { await main(); } catch (e) { failure = e.message.split('\n')[0]; log('ERROR', e.stack ?? e.message); }
try {
  if (roam.page && roam.signedIn) {
    await dismissDialogs();
    await evalIn(async ([urls, pages]) => {
      const api = window.roamAlphaAPI;
      for (const uid of pages) if (api.data.pull('[:block/uid]', [':block/uid', uid])) await api.data.page.delete({ page: { uid } });
      for (const url of urls) { if ((await fetch(url.replace(/\?.*$/, ''))).status !== 200) continue; try { await api.file.delete({ url }); } catch { /* left */ } }
      await api.ui.rightSidebar.close();
    }, [Object.values(demo?.urls ?? {}), demo?.pages ?? []]);
    await removeLeftovers();
    await sleep(1500);
  }
} catch (e) { log('cleanup failed', e.message.split('\n')[0]); }
await killRoam('SIGTERM').catch(() => {});
stopServing();
log(failure ? `FAILED: ${failure}` : 'DONE', '->', OUT);
process.exit(failure ? 1 : 0);
