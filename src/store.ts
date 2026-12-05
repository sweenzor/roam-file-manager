// What the extension keeps on this device, in IndexedDB (database "roam-file-manager"):
//  - meta: each file's Firebase Storage metadata (size, upload time, original name). It never
//    changes for a stored file, so it is fetched once. A file deleted from here while blocks still
//    held its link stays as a `gone` entry, so the dead links don't bring it back into the list.
//    A video's still (its first frame, as a small JPEG) is kept there too, under `still|<key>`.
//  - seen: every file of this graph the extension has found in a block, with when it last saw it in
//    use. Where Roam has no `roamAlphaAPI.file.list`, this is how a file that no block uses any more
//    is found: it was seen before and isn't in any block now.
import { sniffType } from './files.ts';
/** gone: the file was deleted from here while blocks still held its link, so it is no longer listed. */
export interface Meta { size: number; created: number; fileName: string | null; type: string | null; gone?: true }
export interface Seen { id: string; graph: string; key: string; url: string; name: string; added: number; lastUsed: number; lastPage: string }

const DB = 'roam-file-manager';
let dbp: Promise<IDBDatabase> | null = null;
/** Set on unload: nothing opens the database again until the extension is loaded again. */
let closed = false;

function open(): Promise<IDBDatabase> {
  if (closed) return Promise.reject(new Error('roam-file-manager is unloaded'));
  return dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('seen')) db.createObjectStore('seen', { keyPath: 'id' }).createIndex('graph', 'graph');
    };
    r.onsuccess = () => { if (closed) { r.result.close(); rej(new Error('roam-file-manager is unloaded')); } else res(r.result); };
    r.onerror = () => { dbp = null; rej(r.error); };
  });
}

export function openStore() { closed = false; }
export function closeStore() { closed = true; dbp?.then((db) => db.close(), () => {}); dbp = null; }

const done = (t: IDBTransaction) => new Promise<void>((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });
const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function getMeta(keys: string[]): Promise<Map<string, Meta>> {
  const db = await open();
  const s = db.transaction('meta').objectStore('meta');
  const out = new Map<string, Meta>();
  await Promise.all(keys.map(async (k) => { const v = await req(s.get(k)); if (v) out.set(k, v as Meta); }));
  return out;
}

export async function putMeta(entries: [string, Meta][]) {
  if (!entries.length) return;
  const db = await open();
  const t = db.transaction('meta', 'readwrite');
  for (const [k, v] of entries) t.objectStore('meta').put(v, k);
  await done(t);
}

/** A video's still (a small JPEG data URL), kept beside its metadata so the video is only decoded once. */
const stillKey = (key: string) => `still|${key}`;
export async function getStill(key: string): Promise<string | undefined> {
  const db = await open();
  return req(db.transaction('meta').objectStore('meta').get(stillKey(key))) as Promise<string | undefined>;
}
export async function putStill(key: string, dataUrl: string) {
  const db = await open();
  const t = db.transaction('meta', 'readwrite');
  t.objectStore('meta').put(dataUrl, stillKey(key));
  await done(t);
}

export async function getSeen(graph: string): Promise<Seen[]> {
  const db = await open();
  return req(db.transaction('seen').objectStore('seen').index('graph').getAll(graph)) as Promise<Seen[]>;
}

export async function putSeen(rows: Seen[]) {
  if (!rows.length) return;
  const db = await open();
  const t = db.transaction('seen', 'readwrite');
  for (const r of rows) t.objectStore('seen').put(r);
  await done(t);
}

export async function forget(graph: string, keys: string[]) {
  const db = await open();
  const t = db.transaction(['seen', 'meta'], 'readwrite');
  for (const k of keys) { t.objectStore('seen').delete(`${graph}|${k}`); t.objectStore('meta').delete(k); t.objectStore('meta').delete(stillKey(k)); }
  await done(t);
}

/** Firebase Storage metadata for a download URL. The JSON endpoint is the URL without ?alt=media.
 *  'gone' when storage no longer has the file (it answers 403 for a deleted file, or 404). */
/** A file the graph stores, as `roamAlphaAPI.file.list()` gives it: every upload of the graph, also
 *  the ones no block holds any more. */
export interface Stored { url: string; meta: Meta }
/** The graph's stored files, or null where Roam has no `file.list` or it fails (then only files seen in blocks are known). */
export async function listStored(): Promise<Stored[] | null> {
  const list = (window as any).roamAlphaAPI?.file?.list;
  if (typeof list !== 'function') return null;
  try {
    const all = await list();
    if (!Array.isArray(all)) return null;
    return all.filter((f) => typeof f?.url === 'string').map((f) => ({
      url: f.url,
      meta: { size: +f.size || 0, created: +f.uploadTime || 0, fileName: typeof f.filename === 'string' && f.filename ? f.filename : null, type: typeof f.mimetype === 'string' ? f.mimetype : null },
    }));
  } catch { return null; }
}

export async function fetchMeta(url: string, signal?: AbortSignal): Promise<Meta | 'gone' | null> {
  const r = await fetch(url.replace(/[?#].*$/, ''), { signal });
  // storage keeps the metadata of an older upload stored without an extension ("<id>") to itself (403,
  // measured 2026-12-05), but gives the file with its token: then its first bytes say what it is
  if (r.status === 403 && /[?&]token=/.test(url)) return fileHead(url, signal);
  if (r.status === 403 || r.status === 404) return 'gone';
  if (!r.ok) return null;
  const m = await r.json();
  return { size: +m.size || 0, created: Date.parse(m.timeCreated) || 0, fileName: m.metadata?.['file-name'] ?? null, type: m.contentType ?? null };
}

/** A file read from its download address: its size and, where storage gives no type, the type its first bytes say. 'gone' as fetchMeta. */
async function fileHead(url: string, signal?: AbortSignal): Promise<Meta | 'gone' | null> {
  const r = await fetch(url, { signal, headers: { Range: 'bytes=0-63' } });
  if (r.status === 403 || r.status === 404) return 'gone';
  if (!r.ok) return null;
  const total = +(r.headers.get('content-range')?.split('/')[1] ?? '') || (r.status === 200 ? +(r.headers.get('content-length') ?? 0) : 0);
  const head = new Uint8Array(r.status === 206 ? await r.arrayBuffer() : await firstBytes(r));
  const given = (r.headers.get('content-type') ?? '').split(';')[0].trim();
  const type = given && given !== 'application/octet-stream' ? given : sniffType(head) ?? (given || null);
  return { size: total, created: 0, fileName: null, type };
}
/** The first chunk of a response, the rest not read. */
async function firstBytes(r: Response): Promise<ArrayBuffer> {
  const reader = r.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  const c = await reader.read();
  void reader.cancel().catch(() => {});
  return c.value ? c.value.buffer.slice(c.value.byteOffset, c.value.byteOffset + Math.min(64, c.value.byteLength)) as ArrayBuffer : new ArrayBuffer(0);
}

/** A local graph's file, read where Roam's desktop app serves it to the page: its size, counted as it
 *  streams by (the app sends no Content-Length), and its type. Nothing of it is kept. 'gone' when the app
 *  no longer has the file (it answers 404). */
export async function localMeta(src: string, signal?: AbortSignal): Promise<Meta | 'gone' | null> {
  const r = await fetch(src, { signal });
  if (r.status === 404) return 'gone';
  if (!r.ok || !r.body) return null;
  let size = 0;
  const reader = r.body.getReader();
  for (let c = await reader.read(); !c.done; c = await reader.read()) size += c.value.byteLength;
  return { size, created: 0, fileName: null, type: r.headers.get('content-type') };
}
