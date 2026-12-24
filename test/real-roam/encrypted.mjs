// End-to-end run of the built extension in an ENCRYPTED hosted graph of Roam's real desktop app (the
// Linux build, under Xvfb), signed in to the test account (issue #19). An encrypted graph's storage holds
// every upload encrypted (`<id>.<ext>.enc`), so its address gives nothing to draw; Files reads the
// decrypted file through roamAlphaAPI.file.get.
//
//   DISPLAY=:99 ROAM_EMAIL=… ROAM_PASSWORD=… node test/real-roam/encrypted.mjs
//
// Opens the account's encrypted test graph (and makes it the first time: see openEncryptedGraph in
// roam.mjs), uploads a picture, a HEIC photo, a PDF and a text file to a test page, and checks: they are
// listed with their own names and sizes; their thumbnails, the hover preview, the tiles and the delete
// confirmation show the decrypted file (a pixel of the picture is compared); the small copies are kept
// while Roam is open (never on the device), so opening Files again decrypts nothing. Then it removes its
// files and page again.
// Writes RESULTS.md and PNG screenshots to $OUT/encrypted.
//
// Credentials as in run.mjs: from the environment only, never logged, no picture before the graph is open.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  roam, log, sleep, evalIn, serve, stopServing, launchRoam, killRoam, waitFor, shot, signIn,
  loadDevExtension, extensionLoaded, openEncryptedGraph, encryptionPassword, ENCRYPTED_GRAPH,
} from './roam.mjs';

const EMAIL = process.env.ROAM_EMAIL, PASSWORD = process.env.ROAM_PASSWORD;
delete process.env.ROAM_EMAIL; delete process.env.ROAM_PASSWORD;

const RUN = Date.now().toString(36);
const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.resolve(process.env.OUT || 'real-roam-out', 'encrypted');
const TEST_PAGE = 'File Manager encrypted test';
const PREFIX = 'rfm-enc-';
const NAMES = { picture: `${PREFIX}${RUN}-swatch.png`, heic: `${PREFIX}${RUN}-meadow.heic`, pdf: `${PREFIX}${RUN}-tile-order.pdf`, text: `${PREFIX}${RUN}-shopping-list.txt` };
fs.mkdirSync(OUT, { recursive: true });
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'real-roam-enc-'));
roam.out = OUT; roam.logDir = WORK;
const DIST = path.join(WORK, 'dist');
fs.mkdirSync(DIST);
for (const f of ['extension.js', 'README.md']) fs.copyFileSync(path.join(ROOT, f), path.join(DIST, f));

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); log(ok ? 'PASS' : 'FAIL', name, detail); };
function writeResults(extra = '') {
  const pass = checks.length > 0 && checks.every((c) => c.ok) && !extra;
  const roamVersion = (() => { try { return execFileSync('dpkg-query', ['-W', '-f=${Version}', 'roam-research'], { encoding: 'utf8' }); } catch { return '?'; } })();
  fs.writeFileSync(path.join(OUT, 'RESULTS.md'), [
    `# Real Roam, encrypted graph: ${pass ? 'PASS' : 'FAIL'}`, '',
    `Roam desktop ${roamVersion} (Linux, Xvfb), encrypted hosted graph \`${ENCRYPTED_GRAPH}\`. Commit ${(process.env.COMMIT || process.env.GITHUB_SHA || 'local').slice(0, 7)}.`, '',
    extra ? `**Stopped early:** ${extra}\n` : '',
    '| Check | Result |', '|---|---|',
    ...checks.map((c) => `| ${c.name}${c.detail ? ` (${c.detail})` : ''} | ${c.ok ? 'PASS' : '**FAIL**'} |`), '',
  ].join('\n'));
  return pass;
}

const VIEW = '.rfm-view', ROW = `${VIEW} .rm-pages-row:not(.rm-pages-row-header)`, DIALOG = '.confirmation-content-dialog';
const openAllFiles = async () => {
  await evalIn(() => window.roamAlphaAPI.ui.leftSidebar.open());
  await waitFor('the Files row', extensionLoaded, 10000);
  await evalIn(() => document.querySelector('.rm-left-sidebar__files').click());
  await waitFor('the Files list', () => evalIn((v) => !!document.querySelector(v), VIEW), 10000);
};
const closeAllFiles = async () => {
  await evalIn(() => document.querySelector('.rm-left-sidebar__daily-notes').click());
  await waitFor('the list to close', () => evalIn((v) => !document.querySelector(v), VIEW), 10000);
};
const rows = () => evalIn((ROW) => [...document.querySelectorAll(ROW)].map((r) => ({
  name: r.querySelector('.rm-pages-title-text')?.textContent.trim(),
  type: r.querySelector('.rfm-col-type')?.textContent.trim(),
  size: r.querySelector('.rfm-col-size')?.textContent.trim(),
  mentions: r.querySelector('.rfm-col-mentions')?.textContent.trim(),
})), ROW);
const mine = (list) => list.filter((r) => r.name?.startsWith(`${PREFIX}${RUN}`));
/** What the thumbnail of `name` shows, in its list row or its tile: a drawn picture, lines of text, or its icon. */
const thumbOf = (name, grid = false) => evalIn(([VIEW, name, grid]) => {
  const items = grid ? [...document.querySelectorAll(`${VIEW} .rfm-tile`)] : [...document.querySelectorAll(`${VIEW} .rm-pages-row:not(.rm-pages-row-header)`)];
  const el = items.find((r) => r.querySelector('.rm-pages-title-text')?.textContent.trim() === name);
  if (!el) return 'no such file';
  const text = el.querySelector('.rfm-text');
  if (text) return `text: ${text.textContent.slice(0, 40)}`;
  const img = el.querySelector(grid ? '.rfm-tile-pic img' : 'img');
  if (img) return img.complete && img.naturalWidth > 0 ? `picture ${img.naturalWidth}x${img.naturalHeight} ${img.src.slice(0, 5)}` : 'picture not drawn';
  return 'icon';
}, [VIEW, name, grid]);
/** The colour (r,g,b) an eighth of the way into the picture `selector`: the swatch's red there. */
const pixelOf = (selector) => evalIn((selector) => {
  const img = document.querySelector(selector);
  if (!img?.naturalWidth) return null;
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  return [...x.getImageData(Math.floor(c.width / 8), Math.floor(c.height / 8), 1, 1).data.slice(0, 3)];
}, selector);
const isRed = (p) => !!p && p[0] > 180 && p[1] < 90 && p[2] < 90;
const rowSel = (name) => evalIn(([ROW, name]) => {
  const all = [...document.querySelectorAll(ROW)];
  const i = all.findIndex((r) => r.querySelector('.rm-pages-title-text')?.textContent.trim() === name);
  if (i >= 0) all[i].setAttribute('data-rfm-test', name);
  return i >= 0;
}, [ROW, name]).then(() => `${ROW}[data-rfm-test="${name}"]`);
/** How many times roamAlphaAPI.file.get has been called since it was first watched (null when it can't be watched). */
const countGets = () => evalIn(() => {
  const f = window.roamAlphaAPI.file;
  if (!f.__rfmGets) {
    const get = f.get;
    try { f.get = (...a) => { f.__rfmGets.n++; return get.apply(f, a); }; f.__rfmGets = { n: 0 }; } catch { return null; }
    if (f.get === get) return null;
  }
  return f.__rfmGets.n;
});

/** Deletes this test's page and every rfm-enc- upload of the graph, this run's and any an earlier run left. */
const cleanUp = () => evalIn(async ([title, prefix]) => {
  const api = window.roamAlphaAPI; let n = 0;
  const uid = api.data.q('[:find ?u . :in $ ?t :where [?p :node/title ?t] [?p :block/uid ?u]]', title);
  if (uid) await api.data.page.delete({ page: { uid } });
  for (const f of await api.file.list().catch(() => [])) {
    if (!(f.filename ?? '').startsWith(prefix)) continue;
    try { await api.file.delete({ url: f.url }); n++; } catch { /* gone already */ }
  }
  return n;
}, [TEST_PAGE, PREFIX]);

let failed = '';
try {
  serve(DIST);
  await launchRoam();
  await signIn(EMAIL, PASSWORD);
  const how = await openEncryptedGraph(encryptionPassword(PASSWORD), { make: true });
  check('the encrypted test graph opens with its password', true, how);
  check('Roam says the graph is encrypted', await evalIn(() => window.roamAlphaAPI.graph?.isEncrypted === true));
  await loadDevExtension();
  check('loads through Roam Depot developer mode', await extensionLoaded());
  log('earlier runs\' files removed:', await cleanUp());

  // ---- the test files on a test page ----
  const dir = path.join(import.meta.dirname, 'samples');
  const samples = { [NAMES.heic]: 'meadow.heic', [NAMES.pdf]: 'tile-order.pdf', [NAMES.text]: 'shopping-list.txt' };
  const made = await evalIn(async ([title, picture, samples]) => {
    const api = window.roamAlphaAPI;
    const pageUid = api.util.generateUID();
    await api.data.page.create({ page: { title, uid: pageUid } });
    // a swatch: red with a blue square in the middle
    const c = document.createElement('canvas'); c.width = 320; c.height = 240;
    const x = c.getContext('2d'); x.fillStyle = '#cc3333'; x.fillRect(0, 0, 320, 240); x.fillStyle = '#3366cc'; x.fillRect(80, 60, 160, 120);
    const files = [new File([await new Promise((r) => c.toBlob(r, 'image/png'))], picture, { type: 'image/png' }),
      ...samples.map(([name, b64]) => new File([Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))], name))];
    const urls = {};
    for (const [order, file] of files.entries()) {
      const md = await api.file.upload({ file, toast: { hide: true } });
      urls[file.name] = md.match(/https:\/\/firebasestorage[^\s)}]+/)[0];
      await api.data.block.create({ location: { 'parent-uid': pageUid, order }, block: { string: md.trim() } });
    }
    return { pageUid, urls };
  }, [TEST_PAGE, NAMES.picture, Object.entries(samples).map(([name, f]) => [name, fs.readFileSync(path.join(dir, f)).toString('base64')])]);
  const stored = Object.values(made.urls).map((u) => decodeURIComponent(u.split('/o/')[1].split('?')[0]).split('/').pop());
  check('uploads to an encrypted graph are stored encrypted (.enc)', stored.every((n) => n.endsWith('.enc')), stored.join(', '));
  const raw = await evalIn((url) => fetch(url).then((r) => r.arrayBuffer()).then((b) => [...new Uint8Array(b).slice(0, 4)].map((n) => n.toString(16)).join(' ')), made.urls[NAMES.picture]);
  check('what storage gives for the picture is not a PNG', raw !== '89 50 4e 47', raw);
  const watched = (await countGets()) !== null;

  // ---- the list ----
  await openAllFiles();
  await waitFor('the test files in the list', async () => mine(await rows()).length === 4, 30000);
  const list = mine(await rows());
  check('listed with their own names, sizes and mentions', list.length === 4 && list.every((r) => r.size && r.mentions === '1'), JSON.stringify(list));
  check('types come from the name, not .enc', list.find((r) => r.name === NAMES.pdf)?.type === 'PDF' && list.find((r) => r.name === NAMES.picture)?.type === 'PNG', list.map((r) => r.type).join(' '));
  for (const [what, name] of [['the picture', NAMES.picture], ['the HEIC photo', NAMES.heic], ['the PDF', NAMES.pdf]]) {
    await waitFor(`the thumbnail of ${what}`, async () => /^picture \d/.test(await thumbOf(name)), 60000).catch(() => {});
    const t = await thumbOf(name);
    check(`the list shows ${what} decrypted`, /^picture \d/.test(t), t);
  }
  const pictureRow = await rowSel(NAMES.picture);
  const thumbPixel = await pixelOf(`${pictureRow} img`);
  check('the picture\'s thumbnail has its colours (decrypted, not noise)', isRed(thumbPixel), JSON.stringify(thumbPixel));
  // hover: the picture larger, from the decrypted file
  const at = await evalIn((sel) => { const b = document.querySelector(sel)?.getBoundingClientRect(); return b && { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, `${pictureRow} .rfm-still`);
  if (at) await roam.page.mouse.move(at.x, at.y);
  await waitFor('the preview', () => evalIn(() => { const i = document.querySelector('.rfm-preview img'); return !!(i?.complete && i.naturalWidth); }), 20000).catch(() => {});
  const preview = await evalIn(() => { const i = document.querySelector('.rfm-preview img'); return i ? { w: i.naturalWidth, h: i.naturalHeight, src: i.src.slice(0, 5) } : null; });
  check('the hover preview shows the whole picture, decrypted', preview?.w === 320 && preview.src === 'blob:', JSON.stringify(preview));
  check('the preview has the picture\'s colours', isRed(await pixelOf('.rfm-preview img')));
  await shot('encrypted-list-preview');
  await roam.page.mouse.move(1190, 760);
  await sleep(500);

  // ---- tiles ----
  await roam.page.click(`${VIEW} .rfm-grid-button`);
  await waitFor('every test file drawn in its tile', async () => {
    const t = await Promise.all(Object.values(NAMES).map((n) => thumbOf(n, true)));
    return t.every((x) => x.startsWith('text:') || /^picture \d/.test(x));
  }, 60000).catch(() => {});
  const tiles = {}; for (const n of Object.values(NAMES)) tiles[n.slice(PREFIX.length + RUN.length + 1)] = await thumbOf(n, true);
  check('the tiles show every file decrypted (the text file its lines)', Object.entries(tiles).every(([n, t]) => (n.endsWith('.txt') ? t.startsWith('text: Hardware store') : /^picture \d/.test(t))), JSON.stringify(tiles));
  await shot('encrypted-tiles');
  await roam.page.click(`${VIEW} .rfm-grid-button`);
  await sleep(800);

  // ---- the delete confirmation: cancelled ----
  await evalIn((sel) => document.querySelector(`${sel} input[type=checkbox]`)?.click(), await rowSel(NAMES.picture));
  await roam.page.click(`${VIEW} .bp3-icon-trash`);
  await waitFor('the confirmation', () => evalIn((d) => !!document.querySelector(d), DIALOG), 5000);
  await waitFor('the picture in the confirmation', () => evalIn((d) => { const i = document.querySelector(`${d} img`); return !!(i?.complete && i.naturalWidth); }, DIALOG), 20000).catch(() => {});
  check('the confirmation shows the picture decrypted', isRed(await pixelOf(`${DIALOG} img`)));
  await shot('encrypted-confirm');
  await evalIn((d) => document.querySelector(`${d} .cancel-button`).click(), DIALOG);
  await sleep(1000);

  // ---- PROBE (temporary): what opening a file does in Roam's desktop app ----
  {
    const targets = async () => (await (await fetch('http://127.0.0.1:9222/json')).json()).map((t) => `${t.type} ${t.url.slice(0, 40)}`);
    const procs = () => execFileSync('sh', ['-c', 'ps -eo comm,args | grep -iE "xdg-open|gio|firefox|chrom|sensible" | grep -v grep | cut -c1-120 || true'], { encoding: 'utf8' });
    log('PROBE targets before', JSON.stringify(await targets()));
    await evalIn(([ROW, name]) => [...document.querySelectorAll(ROW)].find((r) => r.querySelector('.rm-pages-title-text')?.textContent.trim() === name)?.querySelector('.rm-pages-title-text').click(), [ROW, NAMES.picture]);
    await sleep(3000);
    log('PROBE targets after clicking the name (https)', JSON.stringify(await targets()), procs());
    const r1 = await evalIn(async (url) => {
      const f = await window.roamAlphaAPI.file.get({ url });
      const u = URL.createObjectURL(f);
      const w = window.open(u, '_blank');
      return { opened: !!w, closed: w ? w.closed : null };
    }, made.urls[NAMES.picture]);
    await sleep(3000);
    log('PROBE window.open(blob) ->', JSON.stringify(r1), JSON.stringify(await targets()), procs());
    const r2 = await evalIn(async (url) => {
      const f = await window.roamAlphaAPI.file.get({ url });
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove();
      return true;
    }, made.urls[NAMES.pdf]);
    await sleep(3000);
    log('PROBE <a target=_blank> blob pdf ->', JSON.stringify(r2), JSON.stringify(await targets()), procs());
    // how Roam itself opens a picture in a block: what does a click on it do?
    log('PROBE electron', JSON.stringify(await evalIn(() => ({ ua: navigator.userAgent.slice(-80), keys: Object.keys(window).filter((k) => /electron|roamElectron|ipc|desktop/i.test(k)).slice(0, 20) }))));
    // what Roam itself does with an encrypted file in a block: the text file's link, the picture, the PDF
    const dl = () => execFileSync('sh', ['-c', 'ls -la ~/Downloads 2>/dev/null | tail -n +4 | cut -c30- || true; ls -t ~/.config/"Roam Research"/ 2>/dev/null | head -3'], { encoding: 'utf8' });
    await closeAllFiles();
    await evalIn((t) => window.roamAlphaAPI.ui.mainWindow.openPage({ page: { title: t } }), TEST_PAGE);
    await sleep(4000);
    log('PROBE page blocks', JSON.stringify(await evalIn(() => [...document.querySelectorAll('.roam-article .rm-block-text, .roam-article .rm-block__input')].map((b) => b.innerHTML.replace(/https:\/\/[^"]+/g, 'URL').slice(0, 260)))));
    await evalIn(() => { const a = [...document.querySelectorAll('.roam-article a')].find((a) => /shopping/.test(a.textContent) || /txt/.test(a.href)); a?.click(); return a?.outerHTML.slice(0, 200); }).then((h) => log('PROBE clicked link', h?.replace(/https:\/\/[^"]+/g, 'URL')));
    await sleep(4000);
    log('PROBE after link click', JSON.stringify(await targets()), procs(), dl(), JSON.stringify(await evalIn(() => [...document.querySelectorAll('.bp3-overlay, .bp3-dialog, .bp3-toast')].map((e) => e.className + ' ' + e.innerText.slice(0, 80)))));
    await roam.page.keyboard.press('Escape');
    const img = await evalIn(() => { const i = document.querySelector('.roam-article img.rm-inline-img, .roam-article .rm-inline-img img, .roam-article img'); return i ? { src: i.src.slice(0, 30), cls: i.className } : null; });
    log('PROBE block picture', JSON.stringify(img));
    await evalIn(() => document.querySelector('.roam-article img.rm-inline-img, .roam-article img')?.click());
    await sleep(3000);
    log('PROBE after picture click', JSON.stringify(await evalIn(() => [...document.querySelectorAll('.bp3-overlay, .bp3-dialog, .rm-image-zoom, [class*="zoom"], [class*="lightbox"]')].map((e) => `${e.className} imgs:${[...e.querySelectorAll('img')].map((i) => i.src.slice(0, 20)).join(',')}`))), procs(), dl());
    await roam.page.keyboard.press('Escape');
    log('PROBE pdf', JSON.stringify(await evalIn(() => [...document.querySelectorAll('.roam-article iframe, .roam-article .rm-pdf, .roam-article [class*="pdf"]')].map((e) => `${e.tagName} ${e.className} ${(e.src || '').slice(0, 30)}`).slice(0, 6))));
    await openAllFiles();
    for (const p of roam.browser.contexts()[0].pages()) if (p !== roam.page) { log('PROBE other page', p.url().slice(0, 60)); await p.close().catch(() => {}); }
  }

  // ---- kept on the device ----
  if (watched) {
    const before = await countGets();
    await closeAllFiles();
    await openAllFiles();
    await waitFor('the thumbnails again', async () => /^picture \d/.test(await thumbOf(NAMES.picture)) && /^picture \d/.test(await thumbOf(NAMES.pdf)), 20000).catch(() => {});
    await sleep(1500);
    const n = (await countGets()) - before;
    check('opening Files again decrypts nothing: the small copies are kept while Roam is open', /^picture \d/.test(await thumbOf(NAMES.picture)) && n === 0, `file.get called ${n} times`);
  } else log('note: roamAlphaAPI.file.get could not be watched; the device copy check is skipped');
  await closeAllFiles();
} catch (e) {
  failed = e.message.split('\n')[0];
  log('ERROR', e.message);
  await shot('encrypted-error');
} finally {
  try { if (roam.page && roam.signedIn) log('files removed:', await cleanUp()); } catch (e) { log('cleanup failed', e.message.split('\n')[0]); }
  await killRoam('SIGTERM').catch(() => {});
  stopServing();
}
const pass = writeResults(failed);
log(pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
