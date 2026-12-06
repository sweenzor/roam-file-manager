// Pictures for files the browser can't draw by itself: HEIC/HEIF photos (iPhones), TIFF, and a PDF's
// first page. Each is drawn once into a small JPEG (the file's still, kept on the device like a video's).
// HEIC and TIFF are decoded in a worker built into extension.js (src/worker.ts: libheif as wasm, the largest
// part of the extension, and UTIF), started the first time such a file is drawn; nothing is fetched to run
// it. PDFs use the pdf.js that Roam itself ships for its PDF viewer (window.pdfjsLib), with Roam's own worker
// file. Text files show their first lines.
import type { Row } from './files.ts';
import workerCode from 'decode-worker';

/** Which way a file gets its still. */
export type StillWay = 'video' | 'heif' | 'tiff' | 'pdf';

const HEIF_EXTS = new Set(['heic', 'heif', 'heics', 'heifs', 'hif', 'avci']);
const TIFF_EXTS = new Set(['tif', 'tiff']);
/** Files shown as their first lines of text. */
export const TEXT_EXTS = new Set(['txt', 'text', 'md', 'markdown', 'mdown', 'json', 'jsonl', 'ndjson', 'geojson', 'csv', 'tsv', 'tab', 'log', 'xml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'edn', 'org', 'tex', 'bib', 'srt', 'vtt', 'rst', 'adoc', 'html', 'htm', 'css', 'js', 'mjs', 'ts', 'py', 'rb', 'sh', 'sql', 'r', 'c', 'h', 'cpp', 'java', 'go', 'rs', 'swift', 'kt', 'lua', 'php']);

const mimeOf = (r: Row) => (r.mime ?? '').toLowerCase().split(';')[0].trim();

export function stillWay(r: Row): StillWay | null {
  const m = mimeOf(r);
  if (r.kind === 'video') return 'video';
  if (r.kind === 'pdf') return 'pdf';
  if (HEIF_EXTS.has(r.ext) || /^image\/(heic|heif)(-sequence)?$/.test(m)) return 'heif';
  if (TIFF_EXTS.has(r.ext) || m === 'image/tiff') return 'tiff';
  return null;
}

/** A file shown as its first lines: by its extension, or by the type storage gives it. */
export const isText = (r: Row) => {
  if (r.kind !== 'other') return false;
  if (TEXT_EXTS.has(r.ext)) return true;
  const m = mimeOf(r);
  return m.startsWith('text/') || /^application\/(json|ld\+json|geo\+json|x-ndjson|xml|x-yaml|yaml|toml|x-sh|javascript|sql|edn)$/.test(m);
};

/** The largest side of a still. Videos keep their small ones; a photo's or a page's is also its larger preview. */
export const STILL_SIDE: Record<StillWay, number> = { video: 320, heif: 720, tiff: 720, pdf: 720 };

const fetchBytes = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
};

// ---------- HEIC / HEIF and TIFF: the decoder worker ----------
let worker: Worker | null = null, workerUrl = '';
let nextId = 0;
const waiting = new Map<number, (b: Blob | null) => void>();
function decoder(): Worker {
  if (worker) return worker;
  workerUrl = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
  worker = new Worker(workerUrl);
  worker.onmessage = (e: MessageEvent<{ id: number; jpeg: Blob | null; error?: string }>) => {
    if (e.data.error) console.warn('[roam-file-manager]', e.data.error);
    waiting.get(e.data.id)?.(e.data.jpeg); waiting.delete(e.data.id);
  };
  return worker;
}
const dataUrl = (b: Blob) => new Promise<string>((done, fail) => { const f = new FileReader(); f.onload = () => done(f.result as string); f.onerror = fail; f.readAsDataURL(b); });
async function decodeInWorker(way: 'heif' | 'tiff', url: string, side: number): Promise<string | false> {
  const buf = await fetchBytes(url);
  const id = ++nextId;
  const jpeg = await new Promise<Blob | null>((done) => { waiting.set(id, done); decoder().postMessage({ id, way, buf, side }, [buf]); });
  return jpeg ? dataUrl(jpeg) : false;
}

// ---------- PDF: Roam's own pdf.js ----------
let pdfWorker: any = null;
async function decodePdf(url: string, side: number): Promise<string | false> {
  const lib = (window as any).pdfjsLib;
  if (!lib?.getDocument) return false;
  // Roam's worker file, where Roam's PDF viewer loads it from; one for the extension, ended on unload
  pdfWorker ??= new lib.PDFWorker({ port: new Worker(new URL('pdf.worker.js', document.baseURI), { type: 'module' }) });
  const doc = await lib.getDocument({ url, worker: pdfWorker, wasmUrl: new URL('pdfjs/wasm/', document.baseURI).href, cMapUrl: new URL('pdfjs/cmaps/', document.baseURI).href, cMapPacked: true, isEvalSupported: false }).promise;
  try {
    const page = await doc.getPage(1);
    const v1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: side / Math.max(v1.width, v1.height) });
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvasContext: c.getContext('2d')!, canvas: c, viewport: vp, background: '#fff' }).promise;
    return c.toDataURL('image/jpeg', 0.82);
  } finally { void doc.destroy(); }
}

export function decodeStillOf(way: Exclude<StillWay, 'video'>, url: string): Promise<string | false> {
  const side = STILL_SIDE[way];
  return (way === 'pdf' ? decodePdf(url, side) : decodeInWorker(way, url, side)).catch((e) => { console.warn('[roam-file-manager] no picture for', url.slice(0, 120), e); return false; });
}

/** Ends the workers (unload); a picture still being drawn gets none. */
export function stopDecoders() {
  pdfWorker?.destroy?.(); pdfWorker = null;
  worker?.terminate(); worker = null;
  if (workerUrl) URL.revokeObjectURL(workerUrl); workerUrl = '';
  for (const done of waiting.values()) done(null);
  waiting.clear();
}

// ---------- a web page: the page itself, drawn as a picture ----------
// A saved web page (SingleFile and the like: one HTML file of several MB, its pictures, fonts and styles inside it)
// is drawn as the browser would show it, at a window's width: the page goes into an SVG <foreignObject> drawn as an
// image. An SVG image runs no script and loads nothing from anywhere (what isn't inside the file is left out), and a
// data: URL keeps the canvas readable. Its top is the still. A page that draws as one plain colour (one that
// needs its scripts to show anything) shows its words instead.
const PAGE_W = 1200, PAGE_H = 900;
async function drawPage(doc: Document, side: number): Promise<string | false> {
  const d = doc.cloneNode(true) as Document;
  d.querySelectorAll('script, noscript, template, iframe, frame, object, embed, base').forEach((e) => e.remove());
  d.documentElement.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  const page = new XMLSerializer().serializeToString(d.documentElement);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}"><foreignObject width="100%" height="100%">${page}</foreignObject></svg>`;
  const img = new Image(PAGE_W, PAGE_H);
  const ok = await new Promise<boolean>((done) => { img.onload = () => done(true); img.onerror = () => done(false); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
  if (!ok) return false;
  const k = side / PAGE_W;
  const c = document.createElement('canvas');
  c.width = side; c.height = Math.round(PAGE_H * k);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  // one colour all over: nothing to see
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let plain = true;
  for (let i = 4; i < px.length && plain; i += 4 * 97) plain = px[i] === px[0] && px[i + 1] === px[1] && px[i + 2] === px[2];
  return plain ? false : c.toDataURL('image/webp', 0.8);
}

/** A web page's look: the page drawn as a picture, else its words. Read whole: a saved page keeps its words after
 *  megabytes of styles and pictures. */
export async function htmlLook(url: string): Promise<{ picture: string } | { text: string } | false> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const picture = await drawPage(doc, STILL_SIDE.pdf).catch(() => false as const);
    if (picture) return { picture };
    const text = docText(doc).split('\n', TEXT_LINES).map((l) => l.slice(0, 400)).join('\n');
    return text.trim() ? { text } : false;
  } catch (e) { console.warn('[roam-file-manager] no look for', url.slice(0, 120), e); return false; }
}

// ---------- text: the first lines ----------
function htmlText(html: string): string {
  return docText(new DOMParser().parseFromString(html, 'text/html'));
}
function docText(doc: Document): string {
  doc.querySelectorAll('script, style, noscript, template, head').forEach((e) => e.remove());
  doc.querySelectorAll('br').forEach((e) => e.replaceWith('\n'));
  doc.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6, pre, blockquote, section, article, header, footer, table').forEach((e) => e.append('\n'));
  return (doc.body?.textContent ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** Bytes read from the start of a text file; a small JSON file is read whole so that it can be laid out. */
const TEXT_HEAD = 8 * 1024, JSON_WHOLE = 256 * 1024;
export const TEXT_LINES = 60;

/** The first lines of a text file, as shown in its tile and preview. */
export async function textHead(url: string, ext: string, size: number | null): Promise<string | false> {
  try {
    const whole = ['json', 'geojson', 'html', 'htm'].includes(ext) && size != null && size <= JSON_WHOLE;
    const ctl = new AbortController();
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok || !res.body) return false;
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let n = 0;
    while (whole || n < TEXT_HEAD) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); n += value.length;
    }
    ctl.abort();
    const bytes = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.length; }
    const head = whole ? bytes : bytes.subarray(0, TEXT_HEAD);
    // a file that isn't text (zeros in it) has no lines to show
    if (head.subarray(0, 1024).includes(0)) return false;
    let text = new TextDecoder('utf-8').decode(head).replace(/^﻿/, '');
    if (whole && ext !== 'html' && ext !== 'htm') try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON after all: as it is */ }
    // a web page shows its words, not its markup: DOMParser runs no script and loads nothing
    if (ext === 'html' || ext === 'htm') text = htmlText(text);
    return text.split(/\r\n|\r|\n/, TEXT_LINES).map((l) => l.slice(0, 400)).join('\n');
  } catch { return false; }
}

// ---------- documents that are zip files: Word, Excel, PowerPoint, OpenDocument, Pages, Numbers, Keynote ----------
// Read with the browser's own inflate (DecompressionStream), no library: the picture of the first page the
// app saved in the file when there is one, else the document's first lines of text.
export const ZIP_DOC_EXTS = new Set(['docx', 'docm', 'dotx', 'xlsx', 'xlsm', 'xltx', 'pptx', 'pptm', 'potx', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key']);
const ZIP_MAX = 50 * 1024 * 1024;

type ZipEntry = { name: string; method: number; size: number; at: number; csize: number };
function zipEntries(b: Uint8Array): Map<string, ZipEntry> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip');
  const n = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const out = new Map<string, ZipEntry>();
  const dec = new TextDecoder();
  for (let k = 0; k < n && v.getUint32(p, true) === 0x02014b50; k++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    const at = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out.set(name, { name, method, size, at, csize });
    p += 46 + nl + xl + cl;
  }
  return out;
}
async function unzip(b: Uint8Array, e: ZipEntry): Promise<Uint8Array> {
  const raw = b.subarray(e.at, e.at + e.csize);
  if (e.method === 0) return raw;
  if (e.method !== 8) throw new Error(`zip method ${e.method}`);
  return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}

const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(x?)([0-9a-f]+);/gi, (_, x, d) => String.fromCodePoint(parseInt(d, x ? 16 : 10))).replace(/&amp;/g, '&');
/** The text of each paragraph-like element `para` in XML, the runs `run` inside it joined. */
const paras = (xml: string, para: string, run: string) =>
  [...xml.matchAll(new RegExp(`<${para}[\\s>][\\s\\S]*?</${para}>`, 'g'))]
    .map((m) => [...m[0].matchAll(new RegExp(`<${run}(?:\\s[^>]*)?>([^<]*)</${run}>`, 'g'))].map((r) => xmlText(r[1])).join(''));

/** A zipped document's saved picture (a data URL), or its first lines of text, or false. */
export async function zipDocLook(url: string, ext: string, size: number | null): Promise<{ picture: string } | { text: string } | false> {
  if (size != null && size > ZIP_MAX) return false;
  try {
    const b = new Uint8Array(await fetchBytes(url));
    const z = zipEntries(b);
    const get = async (name: string) => { const e = z.get(name); return e ? new TextDecoder().decode(await unzip(b, e)) : null; };
    // the picture the app saved: Office's docProps/thumbnail, OpenDocument's Thumbnails/, Apple's preview
    const pics = ['preview.jpg', 'QuickLook/Thumbnail.jpg', 'Thumbnails/thumbnail.png', 'docProps/thumbnail.jpeg', 'docProps/thumbnail.jpg', 'docProps/thumbnail.png', 'preview-web.jpg', 'QuickLook/Preview.jpg'];
    for (const name of pics) {
      const e = z.get(name);
      if (!e) continue;
      const type = name.endsWith('.png') ? 'image/png' : 'image/jpeg';
      return { picture: await dataUrl(new Blob([await unzip(b, e)], { type })) };
    }
    let lines: string[] = [];
    if (ext.startsWith('doc') || ext === 'dotx') lines = paras((await get('word/document.xml')) ?? '', 'w:p', 'w:t');
    else if (ext.startsWith('ppt') || ext === 'potx') {
      for (let i = 1; i <= 3 && lines.length < TEXT_LINES; i++) lines.push(...paras((await get(`ppt/slides/slide${i}.xml`)) ?? '', 'a:p', 'a:t'), '');
    } else if (ext.startsWith('xl')) {
      const shared = paras((await get('xl/sharedStrings.xml')) ?? '', 'si', 't');
      const sheet = (await get('xl/worksheets/sheet1.xml')) ?? '';
      for (const row of sheet.matchAll(/<row[\s>][\s\S]*?<\/row>/g)) {
        const cells: string[] = [];
        for (const c of row[0].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const col = /r="([A-Z]+)/.exec(c[1])?.[1] ?? '';
          const idx = [...col].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
          const v = /<v>([^<]*)<\/v>/.exec(c[2] ?? '')?.[1];
          const inline = /<t[^>]*>([^<]*)<\/t>/.exec(c[2] ?? '')?.[1];
          const val = / t="s"/.test(c[1]) && v != null ? shared[+v] ?? '' : inline != null ? xmlText(inline) : v != null ? xmlText(v) : '';
          if (idx >= 0) cells[idx] = val;
        }
        lines.push(Array.from(cells, (x) => x ?? '').join('\t'));
        if (lines.length >= TEXT_LINES) break;
      }
    } else if (ext === 'odt' || ext === 'ods' || ext === 'odp') {
      const xml = ((await get('content.xml')) ?? '').replace(/<text:tab\/>/g, '\t').replace(/<text:s(?: text:c="(\d+)")?\/>/g, (_, n) => ' '.repeat(+n || 1));
      lines = [...xml.matchAll(/<text:(p|h)[\s>][\s\S]*?<\/text:\1>/g)].map((m) => xmlText(m[0].replace(/<[^>]+>/g, '')));
    }
    const text = lines.slice(0, TEXT_LINES).map((l) => l.slice(0, 400)).join('\n').trim();
    return text ? { text } : false;
  } catch (e) { console.warn('[roam-file-manager] no picture for', url.slice(0, 120), e); return false; }
}
