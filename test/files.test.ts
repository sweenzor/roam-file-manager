import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRefs, storageKey, extOf, extOfType, sniffType, srcOf, localId, isOwnKey, isOwnLocalKey, collect, compare, formatSize, kindOf, restOf, type Row, inUseWarning, countText } from '../src/files.ts';

const U = (id: string, g = 'g') => `https://firebasestorage.googleapis.com/v0/b/firescript-577a2.appspot.com/o/imgs%2Fapp%2F${g}%2F${id}?alt=media&token=t-${id}`;

test('finds files in every form Roam writes', () => {
  const s = `![](${U('a.png')}) and {{[[pdf]]: ${U('b.pdf')}}} {{pdf: ${U('c.pdf')}}}\n{{[[audio]]: ${U('d.mp3')}}} [Report Q3.xlsx](${U('e.xlsx')}) <${U('f.txt')}>`;
  const r = findRefs(s);
  assert.deepEqual(r.map((x) => storageKey(x.url)), ['a.png', 'b.pdf', 'c.pdf', 'd.mp3', 'e.xlsx', 'f.txt'].map((f) => `imgs/app/g/${f}`));
  assert.deepEqual(r.map((x) => x.label), [null, null, null, null, 'Report Q3.xlsx', null]);
});

test('keeps encoded spaces and decodes the storage path', () => {
  const url = U('buk9okKVv0.06.37%20PM.png');
  assert.equal(findRefs(`![](${url})`)[0].url, url);
  assert.equal(storageKey(url), 'imgs/app/g/buk9okKVv0.06.37 PM.png');
});

test('an image in a label is not a label', () => {
  assert.equal(findRefs(`![alt](${U('a.png')})`)[0].label, null);
});

test('ignores other links', () => {
  assert.deepEqual(findRefs('see https://example.com/x.png and [a](https://roamresearch.com)'), []);
});

test('groups by storage path across tokens and blocks', () => {
  const files = collect([
    { uid: 'b1', text: `![](${U('a.png')})`, time: 200, pageUid: 'p1', pageTitle: 'One' },
    { uid: 'b2', text: `![](${U('a.png').replace('t-a.png', 'other')}) ![](${U('a.png')})`, time: 100, pageUid: 'p2', pageTitle: 'Two' },
    { uid: 'b3', text: `[notes.txt](${U('XyZ1234567notes.txt')})`, time: 300, pageUid: 'p2', pageTitle: 'Two' },
  ]);
  assert.equal(files.size, 2);
  const a = files.get('imgs/app/g/a.png')!;
  assert.equal(a.added, 100);
  assert.deepEqual(a.uses.map((u) => u.uid), ['b1', 'b2']);
  assert.equal(a.kind, 'image');
  assert.equal(files.get('imgs/app/g/XyZ1234567notes.txt')!.name, 'notes.txt');
});

test('kinds', () => {
  assert.equal(kindOf('jpeg'), 'image');
  assert.equal(kindOf('pdf'), 'pdf');
  assert.equal(kindOf('m4a'), 'audio');
  assert.equal(kindOf('mov'), 'video');
  assert.equal(kindOf('zip'), 'other');
});

test('sorts by date, newest first, and by size with unknown sizes last', () => {
  const row = (key: string, added: number, size: number | null): Row => ({ key, url: '', name: key, ext: 'png', kind: 'image', added, uses: [], size, unused: false, own: true, lastUsed: 0 });
  const rows = [row('a', 1, 10), row('b', 3, null), row('c', 2, 30)];
  assert.deepEqual([...rows].sort(compare('added', true)).map((r) => r.key), ['b', 'c', 'a']);
  assert.deepEqual([...rows].sort(compare('size', true)).map((r) => r.key), ['c', 'a', 'b']);
});

test('sizes', () => {
  assert.equal(formatSize(512), '512 B');
  assert.equal(formatSize(1536), '1.5 KB');
  assert.equal(formatSize(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatSize(null), '');
});

test('what else a block says, without its files', () => {
  assert.equal(restOf(`![](${U('a.png')})`), '');
  assert.equal(restOf(`{{[[pdf]]: ${U('b.pdf')}}} #Deck`), '#Deck');
  assert.equal(restOf(`Logo: ![](${U('a.png')}) for the site`), 'Logo: for the site');
  assert.equal(restOf(`[Report Q3.xlsx](${U('e.xlsx')})`), 'Report Q3.xlsx');
  assert.equal(restOf('x'.repeat(200)).length, 80);
});

test('the delete warning counts the files still in blocks and the blocks they break', () => {
  const use = (uid: string) => ({ uid, pageUid: 'p', pageTitle: 'P', time: 0, text: '' });
  const row = (key: string, kind: Row['kind'], uids: string[]): Row => ({ key, url: '', name: key, ext: 'x', kind, added: 0, uses: uids.map(use), size: 1, unused: !uids.length, own: true, lastUsed: 0 });
  assert.equal(inUseWarning([row('a', 'image', [])]), '');
  assert.equal(inUseWarning([row('a', 'image', ['b1'])]), 'This file is still referenced in 1 block, which will be left with a broken image.');
  assert.equal(inUseWarning([row('a', 'pdf', ['b1', 'b2'])]), 'This file is still referenced in 2 blocks, which will be left with broken links.');
  assert.equal(inUseWarning([row('a', 'image', ['b1']), row('b', 'video', ['b1', 'b2'])]), 'These files are still referenced in 2 blocks, which will be left with broken images and links.');
  assert.equal(inUseWarning([row('a', 'image', ['b1']), row('b', 'image', []), row('c', 'image', [])]), '1 of these files is still referenced in 1 block, which will be left with a broken image.');
  assert.equal(inUseWarning([row('a', 'image', ['b1']), row('b', 'image', ['b2']), row('c', 'image', [])]), '2 of these files are still referenced in 2 blocks, which will be left with broken images.');
});

test('the count in the toolbar', () => {
  assert.equal(countText(529, 529), '529 Files');
  assert.equal(countText(1, 1), '1 File');
  assert.equal(countText(0, 0), '0 Files');
  assert.equal(countText(12, 529), '12 / 529 Files');
  assert.equal(countText(0, 1), '0 / 1 File');
  assert.equal(countText(1200, 12345), '1,200 / 12,345 Files');
});

// ---------- local graphs ----------
const L = (file: string, g = 'my-local') => `local-asset://${g}/${file}`;

test('finds a local graph\'s files in every form Roam writes', () => {
  const s = `![](${L('fWGmbK9_OS.png')}) {{[[pdf]]: ${L('Ab12345678.pdf')}}} [notes.txt](${L('Cd12345678.txt')}) {{[[video]]: ${L('Ef12345678.webm')}}}`;
  const r = findRefs(s);
  assert.deepEqual(r.map((x) => storageKey(x.url)), ['fWGmbK9_OS.png', 'Ab12345678.pdf', 'Cd12345678.txt', 'Ef12345678.webm'].map((f) => `local-asset/my-local/${f}`));
  assert.deepEqual(r.map((x) => x.label), [null, null, 'notes.txt', null]);
  assert.equal(restOf(`look ![](${L('a.png')}) here`), 'look here');
});

test('hosted and local files side by side are kept apart', () => {
  const files = collect([{ uid: 'b', text: `![](${U('a.png')}) ![](${L('a.png')})`, time: 1, pageUid: 'p', pageTitle: 'P' }]);
  assert.deepEqual([...files.keys()], ['imgs/app/g/a.png', 'local-asset/my-local/a.png']);
});

test('a local file is drawn from Roam\'s desktop app server', () => {
  assert.equal(srcOf(L('x.png')), 'http://127.0.0.1:3333/local-asset/my-local/x.png');
  assert.equal(srcOf(L('x.png'), '4444'), 'http://127.0.0.1:4444/local-asset/my-local/x.png');
  assert.equal(srcOf(U('a.png')), U('a.png'));
  assert.equal(localId('local-asset/my-local/fWGmbK9_OS.png'), 'fWGmbK9_OS');
});

test('a local address names a graph and a file, nothing else', () => {
  assert.equal(storageKey('local-asset://g/a.png'), 'local-asset/g/a.png');
  for (const bad of ['local-asset://g/../x.png', 'local-asset://../x.png', 'local-asset://g/sub/x.png', 'local-asset://g/%2e%2e', 'local-asset://g/a\\b.png']) assert.equal(storageKey(bad), null, bad);
});

test('own files are the ones right in the graph\'s folder', () => {
  assert.equal(isOwnKey('imgs/app/g/a.png', 'g'), true);
  for (const k of ['imgs/app/g2/a.png', 'imgs/app/g/../h/a.png', 'imgs/app/g/sub/a.png', 'imgs/app/g/', 'imgs/app/g/..', 'x/imgs/app/g/a.png']) assert.equal(isOwnKey(k, 'g'), false, k);
});

test('a local graph\'s own files are local-asset files of that graph, never a hosted graph\'s of the same name', () => {
  assert.equal(isOwnLocalKey('local-asset/g/a.png', 'g'), true);
  for (const k of ['imgs/app/g/a.png', 'local-asset/g2/a.png', 'local-asset/g/sub/a.png', 'local-asset/g/..', 'local-asset/g/', 'local-asset/g/a%2Fb.png', 'x/local-asset/g/a.png']) assert.equal(isOwnLocalKey(k, 'g'), false, k);
  assert.equal(isOwnKey('local-asset/g/a.png', 'g'), false);
});

// Roam keeps the uploaded file's own name after the id: periods, spaces (%20) and parentheses as they are
const ODD = [
  ['Xq4Lm8TzPa.%20Two%20Pager-%20Sample%20Pack%20(1).pdf', 'Xq4Lm8TzPa. Two Pager- Sample Pack (1).pdf', 'pdf'],
  ['Rt5Yu7IoPk.8.%20ABC%20-%20Wind%20Farm%20Costs%20(2021%20Review).pdf', 'Rt5Yu7IoPk.8. ABC - Wind Farm Costs (2021 Review).pdf', 'pdf'],
  ['Hj3Kl9MnBv.2%20(1).jpg', 'Hj3Kl9MnBv.2 (1).jpg', 'jpg'],
  ['Z-W2e4R6tY.17.2023%20Summary%20(2023).PNG', 'Z-W2e4R6tY.17.2023 Summary (2023).PNG', 'png'],
] as const;

test('a file name with periods, spaces and parentheses is read whole, in every form Roam writes', () => {
  for (const [stored, name, ext] of ODD) {
    const url = U(stored);
    for (const s of [`![](${url})`, `{{[[pdf]]: ${url}}}`, `{{pdf: ${url}}} after`, `[x](${url}) after`, `text ${url} text`]) {
      const r = findRefs(s);
      assert.equal(r.length, 1, s);
      assert.equal(r[0].url, url, s);
      assert.equal(storageKey(r[0].url), `imgs/app/g/${name}`);
    }
    assert.equal(extOf(`imgs/app/g/${name}`), ext);
    assert.equal(restOf(`![](${url}) caption`), 'caption');
  }
});

test('a ")" without its "(" still ends the address', () => {
  const url = U('a.png');
  assert.equal(findRefs(`(see ![](${url}))`)[0].url, url);
});

test('the type is the text after the last period, only when it looks like an extension', () => {
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.2 (1'), '');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G. Two Pager- Sample Pack (1'), '');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.17.2023 Summary'), '');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G'), '');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.17.2022'), '');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.2022'), '');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.3gp'), '3gp');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.tar.gz'), 'gz');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.xlsx'), 'xlsx');
  assert.equal(extOf('imgs/app/g/Ab1Cd2Ef3G.HEIC.enc'), 'heic');
});

const T = (stored: string) => `${U(stored).replace(/\?.*$/, '')}?alt=media&token=2a3ea0ca-131b-4634-918b-a1836b6be4ef`;

test('an older upload whose own name had a ")" without its "(" is read up to its token', () => {
  // "Report (6.17.2022).pdf" was stored as "<id>.17.2022).pdf"
  const url = T('I-H0FO1fPK.17.2022).pdf');
  for (const s of [`{{[[pdf]]: ${url}}}`, `![](${url})`, `[x](${url}) after`, `text ${url} text`]) {
    const r = findRefs(s);
    assert.equal(r.length, 1, s);
    assert.equal(r[0].url, url, s);
    assert.equal(storageKey(url), 'imgs/app/g/I-H0FO1fPK.17.2022).pdf');
  }
  assert.equal(extOf('imgs/app/g/I-H0FO1fPK.17.2022).pdf'), 'pdf');
  // two addresses side by side stay two
  const a = U('a.png'), b = T('b.png');
  assert.deepEqual(findRefs(`![](${a})![](${b})`).map((x) => x.url), [a, b]);
  assert.deepEqual(findRefs(`![](${b})![](${b})`).map((x) => x.url), [b, b]);
  assert.equal(findRefs(`(see ![](${b}))`)[0].url, b);
});

test('a file stored without an extension gets one from its first bytes', () => {
  const b = (...v: (number | string)[]) => new Uint8Array(v.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));
  assert.equal(sniffType(b(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg');
  assert.equal(sniffType(b(0x89, 'PNG', 13, 10)), 'image/png');
  assert.equal(sniffType(b('GIF89a')), 'image/gif');
  assert.equal(sniffType(b('RIFF', 0, 0, 0, 0, 'WEBPVP8 ')), 'image/webp');
  assert.equal(sniffType(b('%PDF-1.7')), 'application/pdf');
  assert.equal(sniffType(b(0, 0, 0, 0x18, 'ftypheic')), 'image/heic');
  assert.equal(sniffType(b(0, 0, 0, 0x14, 'ftypqt  ')), 'video/quicktime');
  assert.equal(sniffType(b(0, 0, 0, 0x20, 'ftypisom')), 'video/mp4');
  assert.equal(sniffType(b('hello')), null);
  assert.equal(extOfType('image/jpeg'), 'jpg');
  assert.equal(extOfType('video/quicktime'), 'mov');
  assert.equal(extOfType('application/octet-stream'), '');
  assert.equal(extOfType(null), '');
});
