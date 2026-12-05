// Finds the files uploaded to Roam in a graph's blocks. Roam stores an upload in Firebase Storage
// and writes its download URL into the block that holds it, in one of a few forms:
//   ![](url)  {{[[pdf]]: url}}  {{pdf: url}}  {{[[video]]: url}}  {{[[audio]]: url}}  [name](url)
// A file is keyed by its storage path (imgs/app/<graph>/<id>.<ext>), so the same upload pasted with
// another token or in another form counts once.
// In a local graph, Roam's desktop app keeps an upload on the computer instead and writes
// local-asset://<graph>/<id>.<ext> into the block; such a file is keyed local-asset/<graph>/<id>.<ext>.
// Pure functions, no DOM, so they run under node --test.

export type Kind = 'image' | 'pdf' | 'audio' | 'video' | 'other';

export interface Ref { url: string; label: string | null }

export interface Use {
  uid: string;          // the block that holds the file
  pageUid: string;
  pageTitle: string;
  time: number;         // the block's create time (ms), 0 when Roam has none
  text: string;         // what else the block says, shortened; empty when it holds only the file
}

export interface FileEntry {
  key: string;          // storage path, e.g. imgs/app/my-graph/AbC123xyZ_.png, or local-asset/my-graph/AbC123xyZ_.png
  url: string;          // a download URL as written in the graph
  name: string;         // the label it was uploaded with, else the stored file name
  ext: string;          // lower case, no dot
  kind: Kind;
  added: number;        // earliest create time of a block that holds it (ms), 0 when unknown
  uses: Use[];          // newest first
}

// A stored name keeps the uploaded file's own name, spaces as %20 but parentheses as they are
// ("<id>. Client Package (1).pdf"), so a pair of parentheses belongs to the address; a ")" without
// its "(" ends it, as in ![](url).
const PART = "(?:\\([^\\s()}\\]\"'<>`]*\\)|[^\\s)}\\]\"'<>`])+";
// A hosted address as Roam writes it ends in ?alt=media&token=<uuid>: everything up to that is the address,
// also a ")" without its "(" from an older upload's own name ("<id>.17.2022).pdf"). Without a token, PART.
const HOSTED = 'https://firebasestorage\\.googleapis\\.com/v0/b/[^/\\s]+/o/';
const URL_RE = new RegExp(`${HOSTED}[^\\s?#:\\[\\]{}"'<>\`]+?\\?alt=media&token=[0-9a-fA-F-]{36}|${HOSTED}${PART}|local-asset://[^/\\s()}\\]"'<>\`]+/${PART}`, 'g');

/** What a block holds when it has an upload in it: the part of the address every upload of that kind has. */
export const NEEDLES = { hosted: 'firebasestorage.googleapis.com', local: 'local-asset://' } as const;
export const LOCAL_SCHEME = 'local-asset://';
export const isLocal = (url: string) => url.startsWith(LOCAL_SCHEME);

/** Every Roam-hosted file URL in a block string, with the label of a [label](url) link. */
export function findRefs(text: string): Ref[] {
  const out: Ref[] = [];
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0];
    const before = text.slice(0, m.index);
    // [label](url): the URL starts right after "](" and the matching "[" is on the same line,
    // and it isn't an image's ![](url)
    let label: string | null = null;
    if (before.endsWith('](')) {
      const open = before.lastIndexOf('[', before.length - 3);
      if (open >= 0 && before[open - 1] !== '!' && !before.slice(open, -2).includes('\n')) {
        label = before.slice(open + 1, -2).trim() || null;
      }
    }
    out.push({ url, label });
  }
  return out;
}

/** The storage path of a download URL, decoded (imgs/app/graph/id.ext), or null. A local graph's
 *  file: local-asset/graph/id.ext. */
export function storageKey(url: string): string | null {
  // <graph>/<file> and nothing else: no further folders, no "..", so the address can't point anywhere but a graph's upload
  if (isLocal(url)) { const p = url.slice(LOCAL_SCHEME.length).replace(/[?#].*$/, ''); return /^[^/\\%]+\/[^/\\%]+$/.test(p) && !p.split('/').some((x) => x === '.' || x === '..') ? `local-asset/${p}` : null; }
  const m = url.match(/\/o\/([^?#]+)/);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/** Files in an encrypted graph are stored encrypted, with .enc after their own extension. */
/** Whether `key` is an upload of the hosted graph `graph`: imgs/app/<graph>/<file>, the file right in that folder. */
export const isOwnKey = (key: string, graph: string) => {
  const prefix = `imgs/app/${graph}/`;
  const file = key.slice(prefix.length);
  return key.startsWith(prefix) && file.length > 0 && !file.includes('/') && file !== '.' && file !== '..';
};

/** The same for a local graph `graph`, whose uploads Roam's desktop app keeps on the computer: local-asset/<graph>/<file>. */
export const isOwnLocalKey = (key: string, graph: string) => {
  const prefix = `local-asset/${graph}/`;
  const file = key.slice(prefix.length);
  return key.startsWith(prefix) && file.length > 0 && !/[/\\%]/.test(file) && file !== '.' && file !== '..';
};

export const isEncrypted = (key: string) => key.toLowerCase().endsWith('.enc');

export function extOf(key: string): string {
  let base = key.slice(key.lastIndexOf('/') + 1);
  if (isEncrypted(base)) base = base.slice(0, -4);
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  // "<id>.2 (1", "<id>.17.2022 Overview" or "<id>.17.2022" has no extension: letters and digits, up to 8, at least one letter
  return /^[a-z0-9]{1,8}$/.test(ext) && /[a-z]/.test(ext) ? ext : '';
}

const KINDS: Record<string, Kind> = {};
for (const e of ['png', 'apng', 'jpg', 'jpeg', 'jpe', 'jfif', 'pjpeg', 'pjp', 'gif', 'webp', 'svg', 'bmp', 'dib', 'avif', 'heic', 'heif', 'heics', 'heifs', 'hif', 'avci', 'ico', 'cur', 'tif', 'tiff']) KINDS[e] = 'image';
for (const e of ['mp3', 'wav', 'm4a', 'ogg', 'oga', 'flac', 'aac', 'opus', 'weba']) KINDS[e] = 'audio';
for (const e of ['mp4', 'mov', 'webm', 'm4v', 'mkv', 'avi', 'ogv', 'qt', '3gp']) KINDS[e] = 'video';
KINDS.pdf = 'pdf';

export const kindOf = (ext: string): Kind => KINDS[ext] ?? 'other';

/** A file whose extension says nothing (none, or one not listed above) takes its kind from the type storage gives it. */
export function kindOfType(ext: string, mime: string | null | undefined): Kind {
  const k = kindOf(ext);
  if (k !== 'other' || !mime) return k;
  const m = mime.toLowerCase();
  return m.startsWith('image/') ? 'image' : m.startsWith('video/') ? 'video' : m.startsWith('audio/') ? 'audio' : m === 'application/pdf' ? 'pdf' : 'other';
}

/** An extension for a file stored without one (older uploads are, as "<id>"), from its type: it is what the Type column shows. */
const EXT_OF_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/avif': 'avif',
  'image/svg+xml': 'svg', 'image/tiff': 'tiff', 'image/heic': 'heic', 'image/heif': 'heif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv', 'video/ogg': 'ogv',
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
  'application/pdf': 'pdf', 'application/zip': 'zip',
};
export const extOfType = (mime: string | null | undefined) => EXT_OF_TYPE[(mime ?? '').toLowerCase().split(';')[0].trim()] ?? '';

/** The type of a file from its first bytes, for a file storage gives no type (application/octet-stream). null when they say nothing known. */
export function sniffType(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  const str = (i: number, t: string) => at(i, ...[...t].map((c) => c.charCodeAt(0)));
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (str(0, 'GIF8')) return 'image/gif';
  if (str(0, 'RIFF') && str(8, 'WEBP')) return 'image/webp';
  if (str(0, 'RIFF') && str(8, 'WAVE')) return 'audio/wav';
  if (str(0, '%PDF')) return 'application/pdf';
  if (str(0, 'BM')) return 'image/bmp';
  if (at(0, 0x49, 0x49, 0x2a, 0x00) || at(0, 0x4d, 0x4d, 0x00, 0x2a)) return 'image/tiff';
  if (str(4, 'ftyp')) {
    const brand = String.fromCharCode(...b.slice(8, 12));
    if (/^(heic|heix|heim|heis|hevc|hevx)$/.test(brand)) return 'image/heic';
    if (/^(mif1|msf1)$/.test(brand)) return 'image/heif';
    if (/^avi[fs]$/.test(brand)) return 'image/avif';
    if (brand === 'qt  ') return 'video/quicktime';
    if (/^M4A /.test(brand)) return 'audio/mp4';
    return 'video/mp4';
  }
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return 'video/webm';
  if (str(0, 'OggS')) return 'audio/ogg';
  if (str(0, 'fLaC')) return 'audio/flac';
  if (str(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (at(0, 0x50, 0x4b, 0x03, 0x04)) return 'application/zip';
  return null;
}

/** The address a picture or video is drawn from. Roam's desktop app serves a local graph's files at
 *  http://127.0.0.1:<port>/local-asset/<graph>/<file>, the port being Roam's server-port (3333 unless
 *  the address says otherwise), and Roam's own blocks draw them from there. */
export const srcOf = (url: string, port: string | null = null) =>
  isLocal(url) ? `http://127.0.0.1:${port || '3333'}/local-asset/${url.slice(LOCAL_SCHEME.length)}` : url;

/** A local graph's upload id: the stored file name without its extension. */
export const localId = (key: string) => storedName(key).replace(/\.[^.]*$/, '');

/** The file name Roam stored: the last path segment. Roam prefixes a random 10-character id. */
export const storedName = (key: string) => key.slice(key.lastIndexOf('/') + 1);

/** A block's text without its files: the URLs and the markup Roam wraps them in. */
export function restOf(text: string): string {
  const t = text.replace(URL_RE, '').replace(/!?\[([^\]]*)\]\(\)/g, '$1').replace(/\{\{\[*[\w ]+\]*:\s*\}\}/g, '').replace(/\s+/g, ' ').trim();
  return t.length > 80 ? `${t.slice(0, 79)}…` : t;
}

export interface BlockRow { uid: string; text: string; time: number; pageUid: string; pageTitle: string }

/** Groups the files in `blocks` by storage path. Uses are newest first; files are not sorted. */
export function collect(blocks: Iterable<BlockRow>): Map<string, FileEntry> {
  const files = new Map<string, FileEntry>();
  for (const b of blocks) {
    const seen = new Set<string>();
    for (const r of findRefs(b.text)) {
      const key = storageKey(r.url);
      if (!key) continue;
      let f = files.get(key);
      if (!f) {
        const ext = extOf(key);
        f = { key, url: r.url, name: r.label ?? storedName(key), ext, kind: kindOf(ext), added: 0, uses: [] };
        files.set(key, f);
      } else if (r.label && f.name === storedName(key)) {
        f.name = r.label;
      }
      if (b.time && (!f.added || b.time < f.added)) f.added = b.time;
      if (!seen.has(key)) { seen.add(key); f.uses.push({ uid: b.uid, pageUid: b.pageUid, pageTitle: b.pageTitle, time: b.time, text: restOf(b.text) }); }
    }
  }
  for (const f of files.values()) f.uses.sort((a, b) => b.time - a.time);
  return files;
}

export type SortKey = 'name' | 'kind' | 'size' | 'mentions' | 'added';

/** unused: no block holds it now. own: it is stored under this graph, so it can be deleted from here. */
/** mime: the type storage gives the file (null until its metadata is read). */
export interface Row extends FileEntry { size: number | null; unused: boolean; own: boolean; lastUsed: number; mime?: string | null }

/** What the delete confirmation warns about: the ticked files that are still in blocks, and what kind of hole they leave. */
export function inUse(rows: Row[]): { files: number; blocks: number; images: boolean; others: boolean } {
  const used = rows.filter((r) => r.uses.length > 0);
  return {
    files: used.length,
    blocks: new Set(used.flatMap((r) => r.uses.map((u) => u.uid))).size,
    images: used.some((r) => r.kind === 'image'),
    others: used.some((r) => r.kind !== 'image'),
  };
}

/** The warning's sentence, e.g. "2 of these files are still referenced in 5 blocks, which will be left with broken images."
 *  With one block it reads "a broken image". */
export function inUseWarning(rows: Row[]): string {
  const u = inUse(rows);
  if (!u.files) return '';
  const who = rows.length === 1 ? 'This file is' : u.files === rows.length ? 'These files are' : `${u.files} of these files ${u.files === 1 ? 'is' : 'are'}`;
  const one = u.blocks === 1;
  const what = u.images && u.others ? 'broken images and links' : `${one ? 'a ' : ''}broken ${u.images ? 'image' : 'link'}${one ? '' : 's'}`;
  return `${who} still referenced in ${u.blocks} ${one ? 'block' : 'blocks'}, which will be left with ${what}.`;
}

/** One collator for every comparison of names: String.localeCompare with options sets one up on each call,
 *  which made sorting 5,000 files by name take 200 ms (measured). */
const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function compare(key: SortKey, desc: boolean) {
  const dir = desc ? -1 : 1;
  return (a: Row, b: Row): number => {
    let d = 0;
    switch (key) {
      case 'name': d = byName.compare(a.name, b.name); break;
      case 'kind': d = a.kind.localeCompare(b.kind) || a.ext.localeCompare(b.ext); break;
      case 'size': d = (a.size ?? -1) - (b.size ?? -1); break;
      case 'mentions': d = a.uses.length - b.uses.length; break;
      case 'added': d = a.added - b.added; break;
    }
    return d * dir || (b.added - a.added) || a.key.localeCompare(b.key);
  };
}

export function formatSize(bytes: number | null): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** The count in the list's toolbar: every file ("529 Files"), or how many of them a search or filter
 *  leaves ("12 / 529 Files"). */
export const countText = (shown: number, all: number) =>
  `${shown === all ? '' : `${shown.toLocaleString('en-US')} / `}${all.toLocaleString('en-US')} ${all === 1 ? 'File' : 'Files'}`;
