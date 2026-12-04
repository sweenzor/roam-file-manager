// src/files.ts
var PART = "(?:\\([^\\s()}\\]\"'<>`]*\\)|[^\\s)}\\]\"'<>`])+";
var URL_RE = new RegExp(`https://firebasestorage\\.googleapis\\.com/v0/b/[^/\\s]+/o/${PART}|local-asset://[^/\\s()}\\]"'<>\`]+/${PART}`, "g");
var NEEDLES = { hosted: "firebasestorage.googleapis.com", local: "local-asset://" };
var LOCAL_SCHEME = "local-asset://";
var isLocal = (url) => url.startsWith(LOCAL_SCHEME);
function findRefs(text) {
  const out = [];
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0];
    const before = text.slice(0, m.index);
    let label = null;
    if (before.endsWith("](")) {
      const open2 = before.lastIndexOf("[", before.length - 3);
      if (open2 >= 0 && before[open2 - 1] !== "!" && !before.slice(open2, -2).includes("\n")) {
        label = before.slice(open2 + 1, -2).trim() || null;
      }
    }
    out.push({ url, label });
  }
  return out;
}
function storageKey(url) {
  if (isLocal(url)) {
    const p = url.slice(LOCAL_SCHEME.length).replace(/[?#].*$/, "");
    return /^[^/\\%]+\/[^/\\%]+$/.test(p) && !p.split("/").some((x) => x === "." || x === "..") ? `local-asset/${p}` : null;
  }
  const m = url.match(/\/o\/([^?#]+)/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}
var isOwnKey = (key, graph) => {
  const prefix = `imgs/app/${graph}/`;
  const file = key.slice(prefix.length);
  return key.startsWith(prefix) && file.length > 0 && !file.includes("/") && file !== "." && file !== "..";
};
var isOwnLocalKey = (key, graph) => {
  const prefix = `local-asset/${graph}/`;
  const file = key.slice(prefix.length);
  return key.startsWith(prefix) && file.length > 0 && !/[/\\%]/.test(file) && file !== "." && file !== "..";
};
var isEncrypted = (key) => key.toLowerCase().endsWith(".enc");
function extOf(key) {
  let base = key.slice(key.lastIndexOf("/") + 1);
  if (isEncrypted(base)) base = base.slice(0, -4);
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : "";
}
var KINDS = {};
for (const e of ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "heic", "heif", "ico", "tif", "tiff"]) KINDS[e] = "image";
for (const e of ["mp3", "wav", "m4a", "ogg", "oga", "flac", "aac", "opus", "weba"]) KINDS[e] = "audio";
for (const e of ["mp4", "mov", "webm", "m4v", "mkv", "avi", "ogv"]) KINDS[e] = "video";
KINDS.pdf = "pdf";
var kindOf = (ext) => KINDS[ext] ?? "other";
var srcOf = (url, port = null) => isLocal(url) ? `http://127.0.0.1:${port || "3333"}/local-asset/${url.slice(LOCAL_SCHEME.length)}` : url;
var storedName = (key) => key.slice(key.lastIndexOf("/") + 1);
function restOf(text) {
  const t = text.replace(URL_RE, "").replace(/!?\[([^\]]*)\]\(\)/g, "$1").replace(/\{\{\[*[\w ]+\]*:\s*\}\}/g, "").replace(/\s+/g, " ").trim();
  return t.length > 80 ? `${t.slice(0, 79)}\u2026` : t;
}
function collect(blocks) {
  const files = /* @__PURE__ */ new Map();
  for (const b of blocks) {
    const seen = /* @__PURE__ */ new Set();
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
      if (!seen.has(key)) {
        seen.add(key);
        f.uses.push({ uid: b.uid, pageUid: b.pageUid, pageTitle: b.pageTitle, time: b.time, text: restOf(b.text) });
      }
    }
  }
  for (const f of files.values()) f.uses.sort((a, b) => b.time - a.time);
  return files;
}
function inUse(rows) {
  const used = rows.filter((r) => r.uses.length > 0);
  return {
    files: used.length,
    blocks: new Set(used.flatMap((r) => r.uses.map((u) => u.uid))).size,
    images: used.some((r) => r.kind === "image"),
    others: used.some((r) => r.kind !== "image")
  };
}
function inUseWarning(rows) {
  const u = inUse(rows);
  if (!u.files) return "";
  const who = rows.length === 1 ? "This file is" : u.files === rows.length ? "These files are" : `${u.files} of these files ${u.files === 1 ? "is" : "are"}`;
  const one = u.blocks === 1;
  const what = u.images && u.others ? "broken images and links" : `${one ? "a " : ""}broken ${u.images ? "image" : "link"}${one ? "" : "s"}`;
  return `${who} still referenced in ${u.blocks} ${one ? "block" : "blocks"}, which will be left with ${what}.`;
}
var byName = new Intl.Collator(void 0, { sensitivity: "base", numeric: true });
function compare(key, desc) {
  const dir = desc ? -1 : 1;
  return (a, b) => {
    let d = 0;
    switch (key) {
      case "name":
        d = byName.compare(a.name, b.name);
        break;
      case "kind":
        d = a.kind.localeCompare(b.kind) || a.ext.localeCompare(b.ext);
        break;
      case "size":
        d = (a.size ?? -1) - (b.size ?? -1);
        break;
      case "mentions":
        d = a.uses.length - b.uses.length;
        break;
      case "added":
        d = a.added - b.added;
        break;
    }
    return d * dir || b.added - a.added || a.key.localeCompare(b.key);
  };
}
function formatSize(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
var countText = (shown, all) => `${shown === all ? "" : `${shown.toLocaleString("en-US")} / `}${all.toLocaleString("en-US")} ${all === 1 ? "File" : "Files"}`;

// src/scan.ts
var isLocalGraph = () => window.roamAlphaAPI.graph?.type === "offline";
var holds = (v) => isLocalGraph() ? `(or [(clojure.string/includes? ${v} "${NEEDLES.hosted}")] [(clojure.string/includes? ${v} "${NEEDLES.local}")])` : `[(clojure.string/includes? ${v} "${NEEDLES.hosted}")]`;
var find = () => `[:find [?uid ...]
  :where [?b :block/string ?s]
         ${holds("?s")}
         [?b :block/uid ?uid]]`;
var BLOCK = "[:block/uid :block/string :create/time {:block/page [:block/uid :node/title]}]";
var CHUNK = 100;
var pause = () => new Promise((r) => setTimeout(r));
async function scanGraph() {
  const d = window.roamAlphaAPI.data;
  const FIND = find();
  const uids = (d.async?.q ? await d.async.q(FIND) : d.q(FIND)) ?? [];
  const rows = [];
  for (let i = 0; i < uids.length; i += CHUNK) {
    if (i) await pause();
    for (const b of d.pull_many(BLOCK, uids.slice(i, i + CHUNK).map((u) => [":block/uid", u])) ?? []) {
      const page = b?.[":block/page"];
      if (typeof b?.[":block/string"] !== "string" || !page?.[":block/uid"] || page[":node/title"] == null) continue;
      rows.push({ uid: b[":block/uid"], text: b[":block/string"], time: b[":create/time"] ?? 0, pageUid: page[":block/uid"], pageTitle: page[":node/title"] });
    }
  }
  return collect(rows);
}
function propStrings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
    if (k === ":image-size" || k === "image-size") continue;
    out.push(k);
    propStrings(x, out);
  }
  return out;
}
var run = async (query) => {
  const d = window.roamAlphaAPI.data;
  return (d.async?.q ? await d.async.q(query) : d.q(query)) ?? [];
};
var keysOf = (text, into) => {
  if (typeof text !== "string") return;
  for (const r of findRefs(text)) {
    const k = storageKey(r.url);
    if (k) into.add(k);
  }
};
async function pdfKeys() {
  const keys = /* @__PURE__ */ new Set();
  for (const u of await run("[:find [?u ...] :where [_ :pdf/url ?u]]")) keysOf(u, keys);
  return keys;
}
async function propKeys() {
  const d = window.roamAlphaAPI.data;
  const keys = /* @__PURE__ */ new Set();
  const uids = await run(`[:find [?uid ...]
  :where [?b :block/props ?p] [(str ?p) ?s] ${holds("?s")} [?b :block/uid ?uid]]`);
  for (let i = 0; i < uids.length; i += CHUNK) {
    await pause();
    const blocks = d.pull_many("[:block/props]", uids.slice(i, i + CHUNK).map((u) => [":block/uid", u])) ?? [];
    for (const b of blocks) for (const text of propStrings(b?.[":block/props"])) keysOf(text, keys);
  }
  return keys;
}
async function keysInUse(thorough) {
  const text = new Set((await scanGraph()).keys());
  const other = /* @__PURE__ */ new Set();
  if (thorough) for (const k of [...await pdfKeys(), ...await propKeys()]) other.add(k);
  return { text, other };
}

// src/store.ts
var DB = "roam-file-manager";
var dbp = null;
var closed = false;
function open() {
  if (closed) return Promise.reject(new Error("roam-file-manager is unloaded"));
  return dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      if (!db.objectStoreNames.contains("seen")) db.createObjectStore("seen", { keyPath: "id" }).createIndex("graph", "graph");
    };
    r.onsuccess = () => {
      if (closed) {
        r.result.close();
        rej(new Error("roam-file-manager is unloaded"));
      } else res(r.result);
    };
    r.onerror = () => {
      dbp = null;
      rej(r.error);
    };
  });
}
function openStore() {
  closed = false;
}
function closeStore() {
  closed = true;
  dbp?.then((db) => db.close(), () => {
  });
  dbp = null;
}
var done = (t) => new Promise((res, rej) => {
  t.oncomplete = () => res();
  t.onerror = t.onabort = () => rej(t.error);
});
var req = (r) => new Promise((res, rej) => {
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function getMeta(keys) {
  const db = await open();
  const s = db.transaction("meta").objectStore("meta");
  const out = /* @__PURE__ */ new Map();
  await Promise.all(keys.map(async (k) => {
    const v = await req(s.get(k));
    if (v) out.set(k, v);
  }));
  return out;
}
async function putMeta(entries) {
  if (!entries.length) return;
  const db = await open();
  const t = db.transaction("meta", "readwrite");
  for (const [k, v] of entries) t.objectStore("meta").put(v, k);
  await done(t);
}
var stillKey = (key) => `still|${key}`;
async function getStill(key) {
  const db = await open();
  return req(db.transaction("meta").objectStore("meta").get(stillKey(key)));
}
async function putStill(key, dataUrl) {
  const db = await open();
  const t = db.transaction("meta", "readwrite");
  t.objectStore("meta").put(dataUrl, stillKey(key));
  await done(t);
}
async function getSeen(graph) {
  const db = await open();
  return req(db.transaction("seen").objectStore("seen").index("graph").getAll(graph));
}
async function putSeen(rows) {
  if (!rows.length) return;
  const db = await open();
  const t = db.transaction("seen", "readwrite");
  for (const r of rows) t.objectStore("seen").put(r);
  await done(t);
}
async function forget(graph, keys) {
  const db = await open();
  const t = db.transaction(["seen", "meta"], "readwrite");
  for (const k of keys) {
    t.objectStore("seen").delete(`${graph}|${k}`);
    t.objectStore("meta").delete(k);
    t.objectStore("meta").delete(stillKey(k));
  }
  await done(t);
}
async function listStored() {
  const list = window.roamAlphaAPI?.file?.list;
  if (typeof list !== "function") return null;
  try {
    const all = await list();
    if (!Array.isArray(all)) return null;
    return all.filter((f) => typeof f?.url === "string").map((f) => ({
      url: f.url,
      meta: { size: +f.size || 0, created: +f.uploadTime || 0, fileName: typeof f.filename === "string" && f.filename ? f.filename : null, type: typeof f.mimetype === "string" ? f.mimetype : null }
    }));
  } catch {
    return null;
  }
}
async function fetchMeta(url, signal) {
  const r = await fetch(url.replace(/[?#].*$/, ""), { signal });
  if (r.status === 403 || r.status === 404) return "gone";
  if (!r.ok) return null;
  const m = await r.json();
  return { size: +m.size || 0, created: Date.parse(m.timeCreated) || 0, fileName: m.metadata?.["file-name"] ?? null, type: m.contentType ?? null };
}
async function localMeta(src, signal) {
  const r = await fetch(src, { signal });
  if (r.status === 404) return "gone";
  if (!r.ok || !r.body) return null;
  let size = 0;
  const reader = r.body.getReader();
  for (let c = await reader.read(); !c.done; c = await reader.read()) size += c.value.byteLength;
  return { size, created: 0, fileName: null, type: r.headers.get("content-type") };
}

// src/dom.ts
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids) if (c != null && c !== false) el.append(c);
  return el;
}
var icon = (name, cls = "") => h("span", { class: `bp3-icon bp3-icon-${name} ${cls}`.trim() });

// src/view.ts
var srcOfRow = (r) => srcOf(r.url, new URLSearchParams(location.search).get("server-port"));
var ROW_H = 39;
var NARROW = 1e3;
var SLOW_SORT_MS = 250;
var afterPaint = (fn) => {
  let ran = false;
  const run2 = () => {
    if (!ran) {
      ran = true;
      fn();
    }
  };
  requestAnimationFrame(() => setTimeout(run2));
  setTimeout(run2, 150);
};
var OVERSCAN = 8;
var THUMB_MAX = 1.5 * 1024 * 1024;
var DIALOG_THUMB_MAX = 10 * 1024 * 1024;
var GRID_THUMB_MAX = 10 * 1024 * 1024;
var TILE_MIN = 168;
var TILE_GAP = 16;
var TILE_CAPTION = 56;
var COLS = [
  { key: "kind", label: "TYPE", cls: "rfm-col-type", sortable: true, hideable: true },
  { key: "size", label: "SIZE", cls: "rfm-col-size", sortable: true, hideable: true },
  { key: "mentions", label: "MENTIONS", cls: "rfm-col-mentions", sortable: true, hideable: true },
  { key: "added", label: "ADDED", cls: "rfm-col-added", sortable: true, hideable: true }
];
var COL_NAMES = { kind: "Type", size: "Size", mentions: "Mentions", added: "Added" };
var SORT_MENU = [
  [["added", true, "Added (newest first)"], ["added", false, "Added (oldest first)"]],
  [["size", true, "Size (high to low)"], ["size", false, "Size (low to high)"]],
  [["mentions", true, "Mentions (high to low)"], ["mentions", false, "Mentions (low to high)"]],
  [["kind", false, "Type (A to Z)"], ["kind", true, "Type (Z to A)"]],
  [["name", false, "Alphabetical (A to Z)"], ["name", true, "Alphabetical (Z to A)"]]
];
var KIND_LABELS = [["image", "Images"], ["pdf", "PDFs"], ["audio", "Audio"], ["video", "Video"], ["other", "Other files"]];
var KIND_ICON = { image: "media", pdf: "document", audio: "music", video: "video", other: "paperclip" };
var STYLES = `
.rfm-toasts{position:fixed;inset:0;z-index:40;pointer-events:none}
.rfm-view .rfm-scroller .rm-pages-row{height:${ROW_H}px;box-sizing:border-box}
.rfm-view .rfm-scroller .rm-pages-row .rm-pages-title-col{display:flex;align-items:center;gap:10px;min-width:0;white-space:nowrap;overflow:hidden;padding-top:6px;padding-bottom:6px}
.rfm-view .rfm-thumb{flex:0 0 26px;width:26px;height:26px;border-radius:3px;object-fit:cover;background:#f5f8fa}
.rfm-view .rfm-thumb-icon{flex:0 0 26px;width:26px;height:26px;display:flex;align-items:center;justify-content:center;color:#8a9ba8}
.rfm-view .rm-pages-title-text{flex:0 1 auto;min-width:40px;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
.rfm-view .title-children-text{flex:0 9999 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.rfm-view .rfm-scroller .rm-pages-row .rm-pages-col{line-height:22px}
.rm-all-pages.rfm-narrow .table .rm-pages-row .rfm-col-type{flex-basis:72px}
.rm-all-pages.rfm-narrow .table .rm-pages-row .rfm-col-size{flex-basis:70px}
.rm-all-pages.rfm-narrow .table .rm-pages-row .rfm-col-mentions{flex-basis:112px}
.rfm-view .rm-pages-row-header [data-col]{white-space:nowrap}
.rm-all-pages.rfm-narrow .table .rm-pages-row .rfm-col-added{flex-basis:146px;white-space:nowrap}
.rfm-view .rfm-scroller{position:relative;overflow:auto;will-change:transform}
.rfm-view .rfm-count{align-self:center;margin-left:8px;white-space:nowrap}
.rfm-view{position:relative}
.rfm-view.rfm-loading>.rm-pages-toolbar,.rfm-view.rfm-loading>.table{opacity:.35;pointer-events:none;user-select:none}
.rfm-loader{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;justify-content:center;cursor:progress;z-index:5}
.rfm-loader-box{display:flex;align-items:center;gap:12px;width:300px;box-sizing:border-box;padding:16px;border-radius:3px;background:#fff;color:#5c7080;box-shadow:0 0 0 1px rgba(16,22,26,.1),0 2px 4px rgba(16,22,26,.2),0 8px 24px rgba(16,22,26,.2)}
.bp3-dark .rfm-loader-box{background:#394b59;color:#a7b6c2}
.rfm-view .rm-pages-row:not(.rm-pages-row-header):hover{background:rgb(245,248,250)}
.rfm-view .rfm-thumb,.rfm-view .rfm-thumb-icon{cursor:default}
.rfm-delete-content{display:flex;flex-direction:column;max-height:min(440px,60vh) !important}
.rfm-delete-content .delete-all-dialog-list{flex:1 1 auto;min-height:0;overflow-y:auto}
.rfm-delete-warning{flex:0 0 auto;margin-bottom:12px}
.rfm-delete-item{display:grid;grid-template-columns:48px minmax(0,1fr) auto;column-gap:10px;align-items:center}
.rfm-delete-item .rm-clickable-pill{grid-column:3;grid-row:1 / span 2;margin-right:6px}
.rfm-delete-item .rfm-delete-thumb{grid-row:1 / span 2;width:48px;height:48px;border-radius:3px;object-fit:cover;display:flex;align-items:center;justify-content:center;color:#8a9ba8}
.rfm-delete-warning>.bp3-icon{position:absolute;left:10px;top:10px}
.rfm-still{overflow:hidden}
.rfm-still>img{width:100%;height:100%;object-fit:cover;border-radius:3px;display:block}
.rfm-preview{padding:6px;line-height:0}
.rfm-preview-img{max-width:360px;max-height:360px;border-radius:3px;display:block}
.rfm-preview-video{max-width:480px;background:#000}
.rfm-view .rfm-tile{box-sizing:border-box;border-radius:3px}
.rfm-view .rfm-tile-pic{position:relative;border-radius:3px;overflow:hidden;background:#f5f8fa;display:flex;align-items:center;justify-content:center;color:#8a9ba8;cursor:pointer}
.rfm-view .rfm-tile-pic img,.rfm-view .rfm-tile-pic video{width:100%;height:100%;object-fit:cover;display:block}
.rfm-view .rfm-tile-pic .bp3-icon::before{font-size:32px}
.rfm-view .rfm-tile-check{position:absolute;left:8px;top:8px;margin:0}
.rfm-view .rfm-tile-name{display:block;margin-top:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}
.rfm-view .rfm-tile-meta{display:flex;align-items:center;gap:8px;height:22px;color:#8a9ba8;white-space:nowrap}
.rfm-view .rfm-tile-meta>*{flex:0 0 auto}
.rfm-view .rfm-tile-meta .rfm-col-mentions{margin-left:auto}
.rfm-view.rfm-grid .rm-pages-row-header{display:none}
.rfm-view .rfm-grid-only{display:none}
.rfm-view.rfm-grid .rfm-grid-only{display:inline-flex}
.rfm-view .toolbar-action-button-group{display:flex;align-items:center}
.rfm-view .rfm-grid-all{margin:0 6px 0 12px}
.rfm-hide-kind .rfm-col-type,.rfm-hide-size .rfm-col-size,.rfm-hide-mentions .rfm-col-mentions,.rfm-hide-added .rfm-col-added{display:none}
.bp3-dark .rfm-view .rm-pages-title-text{color:inherit}
.bp3-dark .rfm-view .rm-pages-row:not(.rm-pages-row-header):hover{background:rgba(255,255,255,.04)}
.bp3-dark .rfm-view .rfm-tile-pic{background:rgba(255,255,255,.06)}
`;
var pillLevel = (n) => n === 0 ? " empty-pill" : n > 50 ? " level3-pill" : n > 25 ? " level2-pill" : n > 5 ? " level1-pill" : "";
function pagesOf(r) {
  const out = [];
  for (const u of r.uses) if (!out.includes(u.pageTitle)) out.push(u.pageTitle);
  return out;
}
var previewable = (r) => (r.kind === "image" || r.kind === "video") && !isEncrypted(r.key);
var STILL_MAX = 320;
var STILL_WAIT = 15e3;
var STILLS_AT_ONCE = 3;
var stills = /* @__PURE__ */ new Map();
var stillsPending = /* @__PURE__ */ new Map();
var stillsWanted = /* @__PURE__ */ new Map();
var stillsRunning = 0;
var stillsWaiting = [];
function decodeStill(url) {
  return new Promise((done2) => {
    const v = document.createElement("video");
    let over = false;
    const end = (s) => {
      if (over) return;
      over = true;
      clearTimeout(t);
      v.removeAttribute("src");
      v.load();
      done2(s);
    };
    const t = setTimeout(() => end(false), STILL_WAIT);
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.preload = "metadata";
    v.playsInline = true;
    v.addEventListener("error", () => end(false));
    v.addEventListener("loadeddata", () => {
      if (!v.videoWidth) return end(false);
      try {
        const k = Math.min(1, STILL_MAX / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(v.videoWidth * k));
        c.height = Math.max(1, Math.round(v.videoHeight * k));
        c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
        end(c.toDataURL("image/jpeg", 0.75));
      } catch {
        end(false);
      }
    });
    v.src = `${url}#t=0.1`;
  });
}
function videoStillUrl(r, wanted = () => true) {
  const known = stills.get(r.key);
  if (known !== void 0) return Promise.resolve(known);
  let p = stillsPending.get(r.key);
  stillsWanted.set(r.key, [...stillsWanted.get(r.key) ?? [], wanted]);
  if (!p) {
    p = (async () => {
      try {
        const saved = await getStill(r.key).catch(() => void 0);
        if (saved) {
          stills.set(r.key, saved);
          return saved;
        }
        if (stillsRunning >= STILLS_AT_ONCE) await new Promise((go) => stillsWaiting.push(go));
        stillsRunning++;
        try {
          if (!(stillsWanted.get(r.key) ?? []).some((w) => w())) return void 0;
          const s = await decodeStill(srcOfRow(r));
          stills.set(r.key, s);
          if (s) putStill(r.key, s).catch(() => {
          });
          return s;
        } finally {
          stillsRunning--;
          stillsWaiting.pop()?.();
        }
      } finally {
        stillsPending.delete(r.key);
        stillsWanted.delete(r.key);
      }
    })();
    stillsPending.set(r.key, p);
  }
  return p;
}
function videoStill(r, cls) {
  const box = h("span", { class: `${cls} rfm-still` }, icon(KIND_ICON.video));
  if (isEncrypted(r.key)) return box;
  const show = (s) => {
    if (s) box.replaceChildren(h("img", { src: s, alt: "" }));
  };
  const known = stills.get(r.key);
  if (known !== void 0) show(known);
  else videoStillUrl(r, () => box.isConnected).then(show);
  return box;
}
function drop(el) {
  const img = el.querySelector("img");
  if (img && !img.complete) img.src = "";
  const video = el.querySelector("video");
  if (video) {
    video.removeAttribute("src");
    video.load();
  }
  el.remove();
}
var defaultState = () => ({ sort: "added", desc: true, query: "", kinds: /* @__PURE__ */ new Set(), unusedOnly: false, hidden: /* @__PURE__ */ new Set(), grid: false });
var FilesView = class {
  constructor(actions, state = defaultState()) {
    this.actions = actions;
    this.state = state;
    const search = h("input", {
      class: "bp3-input bp3-round bp3-minimal search-input",
      placeholder: "Search Files",
      value: state.query,
      onInput: (e) => {
        this.state.query = e.target.value;
        this.refresh();
      }
    });
    this.trash = h("button", { class: "bp3-button bp3-minimal bp3-icon-trash button-disabled-strong", tabindex: 0, disabled: true, onClick: () => this.confirmDelete() });
    this.count = h("span", { class: "rfm-count bp3-text-muted" });
    this.filterIcon = icon("filter", "filter-icon");
    const filterBtn = h("span", { class: "bp3-button bp3-minimal filter-button", tabindex: 0, onClick: (e) => this.toggleFilter(e.currentTarget) }, this.filterIcon);
    this.gridIcon = icon("grid-view", "filter-icon");
    const gridBtn = h("span", { class: "bp3-button bp3-minimal filter-button rfm-grid-button", tabindex: 0, onClick: () => this.setGrid(!this.state.grid) }, this.gridIcon);
    const eyeBtn = h("span", { class: "bp3-button bp3-minimal filter-button", tabindex: 0, onClick: (e) => this.toggleColumns(e.currentTarget) }, icon("eye-open", "filter-icon"));
    this.gridAll = h("input", { type: "checkbox", tabindex: 0, onChange: () => this.selectAll(this.gridAll.checked) });
    const gridAllBox = h("label", { class: "bp3-control bp3-checkbox rfm-grid-only rfm-grid-all" }, this.gridAll, h("span", { class: "bp3-control-indicator" }));
    const sortBtn = h("button", { class: "bp3-button bp3-icon-standard bp3-minimal bp3-icon-sort rfm-grid-only rfm-sort-button", onClick: (e) => this.toggleSort(e.currentTarget) });
    const toolbar = h(
      "div",
      { class: "flex-h-box rm-pages-toolbar" },
      h("div", { class: "toolbar-action-button-group" }, gridAllBox, this.trash, this.count),
      h(
        "div",
        { class: "toolbar-search-group" },
        h("div", { class: "bp3-input-group" }, icon("search", "search-icon"), search),
        sortBtn,
        filterBtn,
        gridBtn,
        eyeBtn
      )
    );
    this.headAll = h("input", { type: "checkbox", tabindex: 0, onChange: () => this.selectAll(this.headAll.checked) });
    this.header = h(
      "div",
      { class: "rm-pages-row rm-pages-row-header" },
      h("div", { class: "rm-pages-checkbox-col" }, h("label", { class: "bp3-control bp3-checkbox checkbox-header" }, this.headAll, h("span", { class: "bp3-control-indicator" }))),
      this.headCell({ key: "name", label: "NAME", cls: "", sortable: true, hideable: false }, true),
      ...COLS.map((c) => this.headCell(c))
    );
    this.spacer = h("div", { style: { position: "relative", width: "100%" } });
    this.scroller = h("div", { class: "rfm-scroller", onScroll: () => {
      this.hidePreview();
      this.draw();
    } }, this.spacer);
    this.parts = [toolbar, h("div", { class: "table" }, this.header, this.scroller)];
    this.el = h("div", { class: "rm-all-pages rfm-view" }, ...this.parts);
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.el);
    this.applyHidden();
    this.applyGrid();
  }
  el;
  rows = [];
  shown = [];
  selected = /* @__PURE__ */ new Set();
  scroller;
  spacer;
  header;
  trash;
  filterIcon;
  gridIcon;
  gridAll;
  /** How the rows are laid out now: files per line, the height of a line, the width of a tile. */
  per = 1;
  lineH = ROW_H;
  tileW = 0;
  headAll;
  drawn = /* @__PURE__ */ new Map();
  ro;
  popover = null;
  /** How many files the graph has, next to the trash: "529 Files", or "12 / 529 Files" while a search or filter narrows the list. */
  count;
  counted = false;
  parts;
  loader = null;
  loading = null;
  sorting = false;
  sortRun = 0;
  /** ms per n*log2(n) for a sort by each column. Measured on 100,000 files: by name 400 ms, the others
   *  under 100 ms. Every sort that ran long enough to time corrects it. */
  sortCost = { name: 24e-5, kind: 6e-5, size: 6e-5, mentions: 6e-5, added: 6e-5 };
  /** Closes the delete confirmation, if it is open (on leaving the view and on unload). */
  closeDialog = null;
  destroy() {
    this.closeDialog?.();
    this.sortRun++;
    this.sorting = false;
    this.ro.disconnect();
    this.closePopover();
    this.hidePreview();
    this.progress(null);
    this.el.remove();
  }
  setRows(rows) {
    this.rows = rows;
    this.counted = true;
    const keys = new Set(rows.map((r) => r.key));
    for (const k of this.selected) if (!keys.has(k)) this.selected.delete(k);
    this.refresh();
  }
  /** Sizes, names or upload dates arrived for some rows: sort again and redraw, staying in place. */
  updated() {
    this.refresh();
  }
  /**
   * How far the first fetch of sizes and dates has got (0 to 1): a box with a striped bar in the
   * middle of the view. While it shows, the list underneath is dimmed and takes no clicks or keys,
   * since sorting or deleting on half the sizes would mislead. null when there is nothing to wait for.
   */
  progress(done2) {
    this.loading = done2 == null || done2 >= 1 ? null : done2;
    this.syncLoader();
  }
  /** The box shows while sizes are being fetched (with how far that is) and while a long sort runs (a full, moving bar). */
  syncLoader() {
    if (this.loading == null && !this.sorting) {
      if (!this.loader) return;
      this.loader.remove();
      this.loader = null;
      this.el.classList.remove("rfm-loading");
      for (const p of this.parts) p.removeAttribute("inert");
      return;
    }
    if (!this.loader) {
      this.closePopover();
      this.hidePreview();
      this.loader = h(
        "div",
        { class: "rfm-loader" },
        h(
          "div",
          { class: "rfm-loader-box" },
          icon("folder-close"),
          h("div", { class: "bp3-progress-bar bp3-intent-primary" }, h("div", { class: "bp3-progress-meter" }))
        )
      );
      this.el.append(this.loader);
      this.el.classList.add("rfm-loading");
      this.fitLoader();
    }
    for (const p of this.parts) p.toggleAttribute("inert", this.loading != null);
    this.loader.querySelector(".bp3-progress-meter").style.width = `${this.loading == null ? 100 : Math.round(this.loading * 100)}%`;
  }
  /** The progress box sits in the middle of what is on screen of the view: from its top to the bottom of the window. */
  fitLoader() {
    if (this.loader) this.loader.style.height = `${Math.max(120, window.innerHeight - this.el.getBoundingClientRect().top)}px`;
  }
  /** The rows as listed, and the keys of those on screen now. */
  order() {
    return this.shown;
  }
  inView() {
    const first = Math.floor(this.scroller.scrollTop / this.lineH), n = Math.ceil(Math.min(this.scroller.clientHeight || 0, window.innerHeight) / this.lineH) + 1;
    return this.shown.slice(first * this.per, (first + n) * this.per).map((r) => r.key);
  }
  refresh() {
    const q = this.state.query.trim().toLowerCase();
    const { kinds, unusedOnly } = this.state;
    const next = this.rows.filter((r) => (!kinds.size || kinds.has(r.kind)) && (!unusedOnly || r.unused) && (!q || r.name.toLowerCase().includes(q) || r.ext === q || r.uses.some((u) => u.pageTitle.toLowerCase().includes(q))));
    this.filterIcon.classList.toggle("filtered", kinds.size > 0 || unusedOnly);
    this.count.textContent = this.counted ? countText(next.length, this.rows.length) : "";
    const key = this.state.sort, desc = this.state.desc, run2 = ++this.sortRun;
    const work = next.length > 1 ? next.length * Math.log2(next.length) : 0;
    const slow = this.sortCost[key] * work > SLOW_SORT_MS;
    const sort = () => {
      if (run2 !== this.sortRun) return;
      const t = performance.now();
      next.sort(compare(key, desc));
      const ms = performance.now() - t;
      if (work && (ms >= 5 || slow)) this.sortCost[key] = Math.max(ms, 0.5) / work;
      this.shown = next;
      this.measure();
      this.updateHeader();
      this.redraw();
      this.sorting = false;
      this.syncLoader();
    };
    if (slow) {
      this.sorting = true;
      this.updateHeader();
      this.syncLoader();
      afterPaint(sort);
    } else sort();
  }
  layout() {
    this.el.classList.toggle("rfm-narrow", this.el.clientWidth < NARROW);
    const top = this.scroller.getBoundingClientRect().top;
    const room = window.innerHeight - top - 16;
    this.scroller.style.height = `${Math.max(ROW_H * 4, room)}px`;
    this.fitLoader();
    if (this.measure()) this.redraw();
    else this.draw();
  }
  /** Works out the layout for the width there is; true when it changed. */
  measure() {
    const { per, lineH, tileW } = this;
    if (this.state.grid) {
      const w = this.scroller.clientWidth || this.el.clientWidth || TILE_MIN;
      this.per = Math.max(1, Math.floor((w + TILE_GAP) / (TILE_MIN + TILE_GAP)));
      this.tileW = Math.floor((w - TILE_GAP * (this.per - 1)) / this.per);
      this.lineH = Math.round(this.tileW * 0.75) + TILE_CAPTION + TILE_GAP;
    } else {
      this.per = 1;
      this.lineH = ROW_H;
      this.tileW = 0;
    }
    this.spacer.style.height = `${Math.ceil(this.shown.length / this.per) * this.lineH}px`;
    return per !== this.per || lineH !== this.lineH || tileW !== this.tileW;
  }
  setGrid(on) {
    this.state.grid = on;
    this.hidePreview();
    this.applyGrid();
    this.scroller.scrollTop = 0;
    this.layout();
    this.redraw();
    this.actions.stateChanged();
  }
  applyGrid() {
    this.el.classList.toggle("rfm-grid", this.state.grid);
    this.gridIcon.parentElement.classList.toggle("bp3-active", this.state.grid);
  }
  redraw() {
    for (const el of this.drawn.values()) drop(el);
    this.drawn.clear();
    this.draw();
  }
  draw() {
    const top = this.scroller.scrollTop, height = Math.min(this.scroller.clientHeight || window.innerHeight, window.innerHeight);
    const over = this.state.grid ? 2 : OVERSCAN;
    const first = Math.max(0, (Math.floor(top / this.lineH) - over) * this.per);
    const last = Math.min(this.shown.length - 1, (Math.ceil((top + height) / this.lineH) + over) * this.per - 1);
    for (const [i, el] of this.drawn) if (i < first || i > last) {
      drop(el);
      this.drawn.delete(i);
    }
    for (let i = first; i <= last; i++) {
      if (this.drawn.has(i)) continue;
      const el = this.state.grid ? this.tileEl(this.shown[i]) : this.rowEl(this.shown[i]);
      el.style.cssText = this.state.grid ? `position:absolute;left:${i % this.per * (this.tileW + TILE_GAP)}px;top:${Math.floor(i / this.per) * this.lineH}px;width:${this.tileW}px` : `position:absolute;left:0;top:${i * ROW_H}px;width:100%`;
      this.spacer.append(el);
      this.drawn.set(i, el);
    }
  }
  rowEl(r) {
    const cb = h("input", { type: "checkbox", checked: this.selected.has(r.key), disabled: !r.own, onChange: () => {
      cb.checked ? this.selected.add(r.key) : this.selected.delete(r.key);
      this.updateHeader();
    } });
    const thumb = r.kind === "image" && r.size != null && r.size <= THUMB_MAX && !isEncrypted(r.key) ? h("img", { class: "rfm-thumb", src: srcOfRow(r), loading: "lazy", decoding: "async", alt: "" }) : r.kind === "video" ? videoStill(r, "rfm-thumb-icon") : h("span", { class: "rfm-thumb-icon" }, icon(KIND_ICON[r.kind]));
    if (previewable(r)) this.previewOn(thumb, r);
    const n = r.uses.length;
    return h(
      "div",
      { class: "rm-pages-row" },
      h("div", { class: "rm-pages-checkbox-col" }, h("label", { class: `bp3-control bp3-checkbox${r.own ? "" : " bp3-disabled"}`, style: { marginBottom: "0" } }, cb, h("span", { class: "bp3-control-indicator" }))),
      h(
        "div",
        { class: "rm-pages-title-col bp3-text-overflow-ellipsis" },
        thumb,
        h("a", { class: "rm-pages-title-text", onClick: () => this.actions.openFile(r) }, h("strong", {}, r.name)),
        // where All Pages shows the start of a page in grey, the page (or pages) the file is on
        n > 0 && h("span", { class: "title-children-text" }, pagesOf(r).join(", "))
      ),
      h("div", { class: "rm-pages-col bp3-text-small bp3-text-overflow-ellipsis rfm-col-type" }, r.ext.toUpperCase()),
      h("div", { class: "rm-pages-col bp3-text-small rfm-col-size" }, formatSize(r.size)),
      h(
        "div",
        { class: "rm-pages-col rfm-col-mentions" },
        h("div", { class: `rm-clickable-pill${pillLevel(n)}`, onClick: () => {
          if (n) this.actions.openMentions(r);
        } }, String(n))
      ),
      h("div", { class: "rm-pages-col bp3-text-small rfm-col-added" }, r.added ? this.actions.dateTitle(r.added) : "")
    );
  }
  /** A file in the thumbnail view: its picture, then what the list's columns say about it. */
  tileEl(r) {
    const cb = h("input", { type: "checkbox", checked: this.selected.has(r.key), disabled: !r.own, onChange: () => {
      cb.checked ? this.selected.add(r.key) : this.selected.delete(r.key);
      this.updateHeader();
    } });
    const open2 = !isEncrypted(r.key) && r.size != null && r.size <= GRID_THUMB_MAX;
    const pic = r.kind === "image" && open2 ? h("img", { src: srcOfRow(r), loading: "lazy", decoding: "async", alt: "" }) : r.kind === "video" && previewable(r) ? h("video", { src: srcOfRow(r), preload: "none", playsinline: true }) : icon(KIND_ICON[r.kind]);
    if (pic instanceof HTMLVideoElement) videoStillUrl(r, () => pic.isConnected).then((s) => {
      if (s) pic.poster = s;
      else if (s === false) pic.replaceWith(icon(KIND_ICON[r.kind]));
    });
    if (pic instanceof HTMLVideoElement) pic.addEventListener("error", () => pic.replaceWith(icon(KIND_ICON[r.kind])));
    const n = r.uses.length;
    const arm = () => {
      if (pic instanceof HTMLVideoElement && pic.isConnected) pic.controls = true;
    };
    if (pic instanceof HTMLVideoElement) pic.addEventListener("click", () => {
      if (!pic.controls) {
        arm();
        void pic.play().catch(() => {
        });
      }
    });
    return h(
      "div",
      { class: "rfm-tile", onPointerenter: arm },
      h(
        "div",
        { class: "rfm-tile-pic", style: { height: `${Math.round(this.tileW * 0.75)}px` }, onClick: (e) => {
          if (!e.target.closest("label, video")) this.actions.openFile(r);
        } },
        pic,
        h("label", { class: `bp3-control bp3-checkbox rfm-tile-check${r.own ? "" : " bp3-disabled"}` }, cb, h("span", { class: "bp3-control-indicator" }))
      ),
      h("a", { class: "rm-pages-title-text rfm-tile-name", onClick: () => this.actions.openFile(r) }, h("strong", {}, r.name)),
      h(
        "div",
        { class: "rfm-tile-meta bp3-text-small" },
        h("span", { class: "rfm-col-type" }, r.ext.toUpperCase()),
        h("span", { class: "rfm-col-size" }, formatSize(r.size)),
        h("div", { class: `rm-clickable-pill rfm-col-mentions${pillLevel(n)}`, onClick: () => {
          if (n) this.actions.openMentions(r);
        } }, String(n))
      )
    );
  }
  headCell(c, title = false) {
    const cell = h(
      "div",
      { class: title ? "rm-pages-title-col bp3-text-overflow-ellipsis" : `rm-pages-col ${c.cls}`, "data-col": c.key },
      h("span", {}, c.label)
    );
    if (c.sortable) {
      const up = icon("chevron-up", "sort-button"), down = icon("chevron-down", "sort-button desc");
      up.addEventListener("click", () => this.sortBy(c.key, false));
      down.addEventListener("click", () => this.sortBy(c.key, true));
      cell.append(h("span", { class: "sorting-button-group" }, up, down));
      cell.firstElementChild.addEventListener("click", () => this.sortBy(c.key, this.state.sort === c.key ? !this.state.desc : c.key !== "name"));
      cell.firstElementChild.style.cursor = "pointer";
    }
    return cell;
  }
  sortBy(key, desc) {
    this.state.sort = key;
    this.state.desc = desc;
    this.scroller.scrollTop = 0;
    this.refresh();
    this.actions.stateChanged();
  }
  updateHeader() {
    for (const cell of this.header.querySelectorAll("[data-col]")) {
      const on = cell.dataset.col === this.state.sort;
      cell.firstElementChild.classList.toggle("sorted-header-text", on);
      cell.querySelector(".sort-button:not(.desc)")?.classList.toggle("focused", on && !this.state.desc);
      cell.querySelector(".sort-button.desc")?.classList.toggle("focused", on && this.state.desc);
    }
    const sel = this.selectedRows();
    this.headAll.checked = this.gridAll.checked = sel.length > 0 && sel.length === this.shown.filter((r) => r.own).length;
    const ok = sel.length > 0;
    this.trash.disabled = !ok;
    this.trash.classList.toggle("button-disabled-strong", !ok);
  }
  selectedRows() {
    return this.shown.filter((r) => this.selected.has(r.key));
  }
  selectAll(on) {
    this.selected.clear();
    if (on) {
      for (const r of this.shown) if (r.own) this.selected.add(r.key);
    }
    this.updateHeader();
    this.redraw();
  }
  applyHidden() {
    for (const c of COLS) this.el.classList.toggle(`rfm-hide-${c.key}`, this.state.hidden.has(c.key));
  }
  // ---------- popovers (Blueprint markup, like All Pages' column switches) ----------
  closePopover() {
    this.popover?.remove();
    this.popover = null;
    document.removeEventListener("mousedown", this.outside, true);
  }
  outside = (e) => {
    if (this.popover && !this.popover.contains(e.target)) this.closePopover();
  };
  openPopover(anchor, body, width = 220, left = false) {
    this.closePopover();
    const r = anchor.getBoundingClientRect();
    this.popover = h("div", { class: "bp3-portal" }, h(
      "div",
      { class: "bp3-transition-container bp3-popover-enter-done", style: { position: "fixed", top: `${r.bottom + 4}px`, left: `${Math.max(8, Math.min(left ? r.left : r.right - width, window.innerWidth - width - 8))}px`, zIndex: "20" } },
      h("div", { class: "bp3-popover bp3-minimal" }, h("div", { class: "bp3-popover-content" }, body))
    ));
    document.body.append(this.popover);
    const opened = this.popover;
    setTimeout(() => {
      if (this.popover === opened) document.addEventListener("mousedown", this.outside, true);
    });
  }
  // ---------- preview on hover: a picture, or a video that plays ----------
  preview = null;
  previewTimer = 0;
  previewOn(el, r) {
    el.addEventListener("mouseenter", () => {
      clearTimeout(this.previewTimer);
      this.previewTimer = window.setTimeout(() => this.showPreview(el, r), 150);
    });
    el.addEventListener("mouseleave", () => r.kind === "video" && this.preview ? this.hidePreviewSoon() : this.hidePreview());
  }
  hidePreviewSoon() {
    clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => this.hidePreview(), 300);
  }
  hidePreview() {
    clearTimeout(this.previewTimer);
    const media = this.preview?.querySelector("img, video");
    if (media instanceof HTMLVideoElement) {
      media.pause();
      media.removeAttribute("src");
      media.load();
    } else if (media && !media.complete) media.src = "";
    this.preview?.remove();
    this.preview = null;
  }
  showPreview(el, r) {
    this.hidePreview();
    if (!el.isConnected) return;
    const a = el.getBoundingClientRect();
    const video = r.kind === "video";
    if (video && stills.get(r.key) === false) return;
    const box = h("div", { class: "bp3-transition-container bp3-popover-enter-done", style: { position: "fixed", left: `${a.right + 10}px`, top: `${a.top}px`, zIndex: "30", visibility: "hidden" } });
    const place = () => {
      const b = box.getBoundingClientRect();
      box.style.top = `${Math.max(8, Math.min(a.top + a.height / 2 - b.height / 2, window.innerHeight - b.height - 8))}px`;
      box.style.visibility = "";
    };
    const media = video ? h("video", { class: "rfm-preview-img rfm-preview-video", src: srcOfRow(r), autoplay: true, loop: true, playsinline: true, controls: true }) : h("img", { class: "rfm-preview-img", src: srcOfRow(r), alt: "" });
    if (media instanceof HTMLVideoElement) media.muted = true;
    media.addEventListener(video ? "loadeddata" : "load", () => {
      if (media instanceof HTMLVideoElement && !media.videoWidth) {
        if (this.preview?.contains(media)) this.hidePreview();
        return;
      }
      place();
    });
    media.addEventListener("error", () => {
      if (this.preview?.contains(media)) this.hidePreview();
    });
    box.append(h("div", { class: "bp3-popover bp3-minimal" }, h("div", { class: "bp3-popover-content rfm-preview" }, media)));
    this.preview = h("div", { class: "bp3-portal", style: { pointerEvents: "none" } }, box);
    if (video) {
      box.style.pointerEvents = "auto";
      box.addEventListener("mouseenter", () => clearTimeout(this.previewTimer));
      box.addEventListener("mouseleave", () => this.hidePreview());
    }
    document.body.append(this.preview);
  }
  switchEl(label, on, change) {
    const input = h("input", { type: "checkbox", checked: on, onChange: () => change(input.checked) });
    return h("label", { class: "bp3-control bp3-switch bp3-align-right" }, input, h("span", { class: "bp3-control-indicator" }), h("span", { style: { fontWeight: "400" } }, label));
  }
  /** Thumbnail view's sort menu, with the markup of the one in Roam's extension browser. */
  toggleSort(anchor) {
    if (this.popover) return this.closePopover();
    const item = ([k, desc, label]) => h(
      "li",
      {},
      h(
        "a",
        {
          class: `bp3-menu-item${k === this.state.sort && desc === this.state.desc ? " bp3-active bp3-intent-primary" : ""} bp3-popover-dismiss`,
          tabindex: 0,
          "data-sort": `${k}-${desc ? "desc" : "asc"}`,
          onClick: () => {
            this.closePopover();
            this.sortBy(k, desc);
          }
        },
        h("div", { class: "bp3-fill bp3-text-overflow-ellipsis" }, label)
      )
    );
    this.openPopover(anchor, h(
      "ul",
      { class: "bp3-menu rfm-sort-menu" },
      ...SORT_MENU.flatMap((pair, i) => [i > 0 && h("li", { class: "bp3-menu-divider" }), ...pair.map(item)])
    ), 200);
  }
  toggleColumns(anchor) {
    if (this.popover) return this.closePopover();
    this.openPopover(anchor, h(
      "div",
      { style: { padding: "8px", width: "204px" } },
      h("div", { style: { paddingBottom: "8px", fontWeight: "600" } }, "Show or Hide Columns"),
      ...COLS.map((c) => this.switchEl(COL_NAMES[c.key], !this.state.hidden.has(c.key), (on) => {
        on ? this.state.hidden.delete(c.key) : this.state.hidden.add(c.key);
        this.applyHidden();
        this.actions.stateChanged();
      }))
    ));
  }
  toggleFilter(anchor) {
    if (this.popover) return this.closePopover();
    this.openPopover(anchor, h(
      "div",
      { style: { padding: "8px", width: "204px" } },
      h("div", { style: { paddingBottom: "8px", fontWeight: "600" } }, "Filter Files"),
      ...KIND_LABELS.map(([k, label]) => this.switchEl(label, this.state.kinds.has(k), (on) => {
        on ? this.state.kinds.add(k) : this.state.kinds.delete(k);
        this.refresh();
      })),
      h("div", { style: { height: "1px", background: "rgba(16,22,26,.15)", margin: "4px 0 10px" } }),
      this.switchEl("Unused", this.state.unusedOnly, (on) => {
        this.state.unusedOnly = on;
        this.refresh();
      })
    ));
  }
  /** What is about to go: the picture itself, a video's still, or the file's icon. Hovering shows it larger, as in the list. */
  dialogThumb(r) {
    const iconEl = () => h("span", { class: "rfm-delete-thumb rfm-thumb-icon" }, icon(KIND_ICON[r.kind]));
    let el;
    if (isEncrypted(r.key)) el = iconEl();
    else if (r.kind === "image" && (r.size ?? Infinity) <= DIALOG_THUMB_MAX) el = h("img", { class: "rfm-delete-thumb", src: srcOfRow(r), loading: "lazy", decoding: "async", alt: "" });
    else if (r.kind === "video") el = videoStill(r, "rfm-delete-thumb rfm-thumb-icon");
    else el = iconEl();
    if (previewable(r)) this.previewOn(el, r);
    return el;
  }
  // ---------- delete: Roam's own confirmation dialog markup ----------
  confirmDelete() {
    const rows = this.selectedRows().filter((r) => r.own);
    if (!rows.length) return;
    const warning = inUseWarning(rows);
    const n = rows.length, noun = n === 1 ? "file" : "files";
    let overlay, going = false;
    const close = () => {
      if (this.closeDialog === close) this.closeDialog = null;
      this.el.removeAttribute("inert");
      this.hidePreview();
      overlay.remove();
      document.removeEventListener("keydown", key, true);
    };
    const cancel = () => {
      if (!going) close();
    };
    const go = async () => {
      if (going || !overlay.isConnected) return;
      going = true;
      confirm.disabled = true;
      cancelBtn.disabled = true;
      try {
        await this.actions.deleteFiles(rows);
      } finally {
        for (const r of rows) this.selected.delete(r.key);
        this.refresh();
        close();
      }
    };
    const key = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        cancel();
        return;
      }
      if (e.key !== "Enter") return;
      if (e.repeat || going) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const t = e.target;
      if (t && overlay.contains(t) && t.closest("button, a, input") && !(warning && t.closest(".confirm-button"))) return;
      e.preventDefault();
      e.stopPropagation();
      if (!warning) go();
    };
    const confirm = h("button", { class: "bp3-button confirm-button bp3-intent-danger", onClick: go }, h("span", {}, `Yes, delete ${noun}`), !warning && icon("key-enter"));
    const cancelBtn = h("button", { class: "bp3-button bp3-minimal cancel-button", onClick: cancel }, h("span", {}, "Cancel"), icon("key-escape"));
    overlay = h("div", { class: "bp3-portal" }, h(
      "div",
      { class: "bp3-overlay bp3-overlay-open bp3-overlay-scroll-container" },
      h("div", { class: "bp3-overlay-backdrop", onClick: cancel }),
      h(
        "div",
        { class: "bp3-dialog-container bp3-overlay-content" },
        h(
          "div",
          { class: "bp3-dialog rm-modal-dialog rm-modal-dialog--confirmation-with-content", role: "dialog" },
          h(
            "div",
            { class: "confirmation-content-dialog" },
            h("h3", { class: "bp3-heading confirmation-content-header" }, `Are you sure you want to permanently delete ${n} ${noun}?`),
            h(
              "div",
              { class: "confirmation-content rfm-delete-content" },
              warning && h(
                "div",
                { class: "bp3-callout bp3-intent-danger bp3-callout-icon rfm-delete-warning" },
                icon("warning-sign"),
                h("h4", { class: "bp3-heading" }, "Deleting can't be undone"),
                warning
              ),
              h(
                "div",
                { class: "delete-all-dialog-list" },
                ...rows.map((r, i) => {
                  const m = r.uses.length;
                  return h(
                    "div",
                    { class: `delete-all-dialog-items rfm-delete-item${i === n - 1 ? " last-item" : ""}` },
                    this.dialogThumb(r),
                    h("div", { class: "bp3-text-overflow-ellipsis" }, r.name),
                    h("div", { class: "bp3-text-small delete-all-dialog-secondary-text" }, [r.ext.toUpperCase(), formatSize(r.size)].filter(Boolean).join(", ")),
                    // the same count as in the list. A click shows the blocks: the dialog goes away, the ticks stay
                    h("div", { class: `rm-clickable-pill${pillLevel(m)}`, onClick: () => {
                      if (m && !going) {
                        close();
                        this.actions.openMentions(r);
                      }
                    } }, String(m))
                  );
                })
              )
            ),
            h(
              "div",
              { class: "flex-h-box confirmation-content-buttons" },
              cancelBtn,
              confirm
            )
          )
        )
      )
    ));
    this.closeDialog?.();
    this.closeDialog = close;
    document.activeElement?.blur?.();
    this.el.setAttribute("inert", "");
    document.body.append(overlay);
    document.addEventListener("keydown", key, true);
  }
};

// src/app.ts
var VIEW_ID = "roam-file-manager";
var api = () => window.roamAlphaAPI;
var graphName = () => api().graph.name;
var isLocalGraph2 = () => api().graph.type === "offline";
var isDesktop = () => navigator.userAgent.includes("Electron");
var ownKey = (key, graph) => isLocalGraph2() ? isDesktop() && isOwnLocalKey(key, graph) : isOwnKey(key, graph);
var PROGRESS_AT_ONCE = 50;
var PROGRESS_AFTER = 1e3;
var STATE_KEY = "roam-file-manager:view";
function loadState() {
  const s = defaultState();
  try {
    const v = JSON.parse(localStorage.getItem(STATE_KEY) ?? "{}");
    if (["name", "kind", "size", "mentions", "added"].includes(v.sort)) s.sort = v.sort;
    if (typeof v.desc === "boolean") s.desc = v.desc;
    if (Array.isArray(v.hidden)) s.hidden = new Set(v.hidden);
    s.grid = v.grid === true;
  } catch {
  }
  return s;
}
function saveState(s) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({ sort: s.sort, desc: s.desc, hidden: [...s.hidden], grid: s.grid }));
  } catch {
  }
}
var sameMeta = (a, b) => !!a && a.size === b.size && a.created === b.created && a.fileName === b.fileName && a.type === b.type;
var App = class {
  meta = /* @__PURE__ */ new Map();
  view = null;
  rows = [];
  fetching = null;
  scanning = null;
  stopped = false;
  toasts = null;
  /** Unload: nothing is read, fetched or deleted after this, and nothing of the extension stays on the page. */
  stop() {
    this.stopped = true;
    this.unmount();
    this.toasts?.remove();
    this.toasts = null;
    this.toaster = null;
  }
  /** Scans the graph, records what it found as seen, and builds the rows. */
  scan() {
    if (this.stopped) return Promise.resolve();
    return this.scanning ??= this.doScan().finally(() => {
      this.scanning = null;
    });
  }
  async doScan() {
    const graph = graphName(), now = Date.now();
    const own = (key) => ownKey(key, graph);
    const files = await scanGraph();
    const inPdf = await pdfKeys().catch(() => /* @__PURE__ */ new Set());
    const seen = await getSeen(graph).catch(() => []);
    const seenBy = new Map(seen.map((s) => [s.key, s]));
    const stored = /* @__PURE__ */ new Map();
    for (const s of await listStored() ?? []) {
      const k = storageKey(s.url);
      if (k && own(k)) stored.set(k, s);
    }
    const all0 = [...files.keys(), ...seen.map((s) => s.key)];
    const missing = all0.filter((k) => !this.meta.has(k));
    if (missing.length) for (const [k, v] of await getMeta(missing).catch(() => /* @__PURE__ */ new Map())) this.meta.set(k, v);
    const listed = [];
    for (const [k, s] of stored) {
      const prev = this.meta.get(k);
      if (prev?.gone) continue;
      const m = { size: s.meta.size || prev?.size || 0, created: s.meta.created || prev?.created || 0, fileName: s.meta.fileName ?? prev?.fileName ?? null, type: s.meta.type ?? prev?.type ?? null };
      if (!sameMeta(prev, m)) {
        this.meta.set(k, m);
        listed.push([k, m]);
      }
    }
    if (listed.length) await putMeta(listed).catch(() => {
    });
    for (const k of [...files.keys()]) if (this.meta.get(k)?.gone) files.delete(k);
    const updates = [];
    for (const f of files.values()) {
      if (!own(f.key)) continue;
      const prev = seenBy.get(f.key);
      updates.push({ id: `${graph}|${f.key}`, graph, key: f.key, url: f.url, name: f.name, added: prev?.added || f.added, lastUsed: now, lastPage: f.uses[0]?.pageTitle ?? "" });
    }
    await putSeen(updates).catch(() => {
    });
    const unused = seen.filter((s) => !files.has(s.key) && own(s.key)).map((s) => {
      const ext = extOf(s.key);
      return { key: s.key, url: s.url, name: s.name, ext, kind: kindOf(ext), added: s.added, uses: [] };
    });
    const known = /* @__PURE__ */ new Set([...files.keys(), ...unused.map((f) => f.key)]);
    for (const [k, s] of stored) {
      if (known.has(k) || this.meta.get(k)?.gone) continue;
      const ext = extOf(k);
      unused.push({ key: k, url: s.url, name: storedName(k), ext, kind: kindOf(ext), added: s.meta.created, uses: [] });
    }
    const all = [...files.values(), ...unused];
    const lastUsed = new Map(seen.map((s) => [s.key, s.lastUsed]));
    this.rows = all.map((f) => this.toRow(f, !files.has(f.key) && !inPdf.has(f.key), own(f.key), lastUsed.get(f.key) ?? 0));
  }
  toRow(f, unused, own, lastUsed) {
    const r = { ...f, size: null, unused, own, lastUsed };
    this.applyMeta(r);
    return r;
  }
  applyMeta(r) {
    const m = this.meta.get(r.key);
    if (!m) return;
    r.size = m.size;
    if (m.created) r.added = m.created;
    if (m.fileName && r.name === storedName(r.key)) r.name = m.fileName;
  }
  /** Fetches storage metadata for rows that have none, a few at a time, updating the view as it goes. */
  async fillMeta() {
    this.fetching?.abort();
    const ctl = this.fetching = new AbortController();
    const todo = new Map((this.view?.order() ?? this.rows).filter((r) => !this.meta.has(r.key) && (!isLocal(r.url) || isDesktop())).map((r) => [r.key, r]));
    const total = todo.size;
    let done2 = 0, shown = total >= PROGRESS_AT_ONCE;
    const progress = () => {
      if (shown && !ctl.signal.aborted) this.view?.progress(done2 / total);
    };
    const late = window.setTimeout(() => {
      shown = done2 < total;
      progress();
    }, PROGRESS_AFTER);
    progress();
    const next = () => {
      for (const k of this.view?.inView() ?? []) {
        const r = todo.get(k);
        if (r) {
          todo.delete(k);
          return r;
        }
      }
      for (const [k, r] of todo) {
        todo.delete(k);
        return r;
      }
    };
    const gone = [];
    let pending = [], last = Date.now();
    const flush = async (force = false) => {
      if (!pending.length || !force && Date.now() - last < 400) return;
      const batch = pending;
      pending = [];
      last = Date.now();
      const keys = new Set(batch.map(([k]) => k));
      for (const r of this.rows) if (keys.has(r.key)) this.applyMeta(r);
      this.view?.updated();
      await putMeta(batch).catch(() => {
      });
    };
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let r = next(); r && !ctl.signal.aborted; r = next()) {
        try {
          const m = isLocal(r.url) ? await localMeta(srcOfRow(r), ctl.signal) : await fetchMeta(r.url, ctl.signal);
          if (m === "gone") {
            if (r.unused) gone.push(r.key);
          } else if (m) {
            this.meta.set(r.key, m);
            pending.push([r.key, m]);
          }
        } catch {
        }
        done2++;
        progress();
        await flush();
      }
    }));
    window.clearTimeout(late);
    await flush(true);
    if (ctl.signal.aborted) return;
    this.view?.progress(null);
    if (gone.length) {
      await forget(graphName(), gone).catch(() => {
      });
      this.rows = this.rows.filter((r) => !gone.includes(r.key));
      this.view?.setRows(this.rows);
    }
  }
  /** Builds the view for the main window and starts filling it. */
  mount(host) {
    const state = loadState();
    this.view = new FilesView({
      openFile: (r) => window.open(srcOfRow(r), "_blank", "noopener"),
      openMentions: (r) => this.openMentions(r),
      deleteFiles: (rows) => this.deleteFiles(rows),
      dateTitle: (ms) => api().util.dateToPageTitle(new Date(ms)),
      stateChanged: () => saveState(state)
    }, state);
    host.append(this.view.el);
    if (this.rows.length) this.view.setRows(this.rows);
    const view = this.view;
    this.scan().then(() => {
      if (this.view !== view) return;
      view.setRows(this.rows);
      return this.fillMeta();
    }).catch((e) => console.warn("[roam-file-manager]", e));
  }
  get mounted() {
    return !!this.view;
  }
  unmount() {
    this.fetching?.abort();
    this.fetching = null;
    this.view?.destroy();
    this.view = null;
  }
  /** All Pages opens a page's mentions in the right sidebar and stays where it is. For a file, the blocks that hold it. */
  async openMentions(row) {
    const side = api().ui.rightSidebar;
    for (const use of [...row.uses].reverse()) await side.addWindow({ window: { type: "block", "block-uid": use.uid } });
    await side.open();
  }
  async deleteFiles(rows) {
    const graph = graphName(), view = this.view;
    let current;
    try {
      current = await keysInUse(rows.some((r) => r.uses.length === 0));
    } catch (e) {
      console.warn("[roam-file-manager]", e);
      this.errorToast("Couldn't check the graph. Nothing was deleted.");
      return;
    }
    const gone = [], mentioned = [], used = [], failed = [];
    for (const r of rows) {
      if (this.stopped || this.view !== view || graphName() !== graph) break;
      if (!r.own || !ownKey(r.key, graph) || storageKey(r.url) !== r.key) continue;
      if (r.uses.length === 0 && current.other.has(r.key)) {
        used.push(r);
        continue;
      }
      if (r.uses.length === 0 && current.text.has(r.key)) {
        mentioned.push(r);
        continue;
      }
      let answered = true;
      try {
        await api().file.delete({ url: r.url });
      } catch (e) {
        answered = false;
        console.warn("[roam-file-manager] delete failed", r.key, e);
      }
      const m = await (isLocal(r.url) ? localMeta(srcOfRow(r)) : fetchMeta(r.url)).catch(() => null);
      if (m === "gone" || answered && m === null) gone.push(r.key);
      else failed.push(r);
    }
    await forget(graph, gone).catch(() => {
    });
    for (const k of gone) this.meta.delete(k);
    const dead = gone.filter((k) => current.text.has(k)).map((k) => [k, { size: 0, created: 0, fileName: null, type: null, gone: true }]);
    for (const [k, m] of dead) this.meta.set(k, m);
    await putMeta(dead).catch(() => {
    });
    if (this.stopped || this.view !== view) return;
    await this.scan().catch(() => {
    });
    this.view?.setRows(this.rows);
    const names = (list) => list.map((r) => r.name).join(", ");
    if (used.length) this.errorToast(`Still used in a PDF page or drawing: ${names(used)}`);
    if (mentioned.length) this.errorToast(`Still mentioned in a block: ${names(mentioned)}`);
    if (failed.length) this.errorToast(`Couldn't delete ${names(failed)}`);
  }
  /** Roam's toast, in a container of the extension's own, so that unload can take it away. */
  toaster = null;
  errorToast(message) {
    const T = window.Blueprint?.Core?.Toaster;
    if (!T || this.stopped) return;
    if (!this.toasts?.isConnected) {
      this.toasts = document.createElement("div");
      this.toasts.className = "rfm-toasts";
      document.body.append(this.toasts);
      this.toaster = T.create({ position: "top" }, this.toasts);
    }
    this.toaster.show({ message, intent: "danger", timeout: 6e3 });
  }
};

// src/index.ts
var RESCAN_MS = 10 * 60 * 1e3;
var QUIET_MS = 3e3;
var cleanup = [];
function onload() {
  const api2 = window.roamAlphaAPI;
  const React = window.React;
  openStore();
  const app = new App();
  const style = h("style", { "data-roam-file-manager": "style" }, STYLES);
  document.head.append(style);
  cleanup.push(() => style.remove());
  const AllFiles = () => {
    const ref = React.useRef(null);
    React.useEffect(() => {
      app.mount(ref.current);
      return () => app.unmount();
    }, []);
    return React.createElement("div", { ref, style: { height: "100%" } });
  };
  api2.ui.mainWindow.registerComponent(VIEW_ID, AllFiles);
  cleanup.push(() => {
    if (app.mounted) api2.ui.mainWindow.closeComponent(VIEW_ID);
    api2.ui.mainWindow.unregisterComponent(VIEW_ID);
    app.stop();
  });
  const row = h(
    "div",
    { class: "log-button rm-left-sidebar__files", onClick: () => api2.ui.mainWindow.openComponent(VIEW_ID) },
    h(
      "div",
      { class: "flex-h-box", style: { alignItems: "center", justifyContent: "space-between" } },
      h("span", { class: "bp3-icon bp3-icon-folder-close icon bp3-icon-small" }),
      "Files"
    )
  );
  const place = () => {
    if (row.isConnected) return;
    document.querySelector(".roam-sidebar-content .rm-left-sidebar__all-pages")?.after(row);
  };
  place();
  const obs = new MutationObserver(place);
  obs.observe(document.querySelector(".roam-app") ?? document.body, { childList: true, subtree: true });
  cleanup.push(() => {
    obs.disconnect();
    row.remove();
  });
  const leave = (e) => {
    if (!app.mounted) return;
    const t = e.target;
    if (!t?.closest || t.closest(".rm-left-sidebar__files")) return;
    const nav = e.type === "keydown" ? e.key === "Enter" && !!t.closest(".rm-find-or-create-wrapper") : !!t.closest(".roam-sidebar-content .log-button, .roam-sidebar-content .starred-pages, .rm-find-or-create-wrapper .rm-menu-item, .rm-find-or-create-wrapper .rm-search-list-item");
    if (nav) api2.ui.mainWindow.closeComponent(VIEW_ID);
  };
  document.addEventListener("click", leave, true);
  document.addEventListener("keydown", leave, true);
  cleanup.push(() => {
    document.removeEventListener("click", leave, true);
    document.removeEventListener("keydown", leave, true);
  });
  let lastInput = Date.now(), waiting = 0;
  const input = () => {
    lastInput = Date.now();
  };
  for (const type of ["keydown", "pointerdown", "wheel"]) document.addEventListener(type, input, { capture: true, passive: true });
  const quietScan = () => {
    clearTimeout(waiting);
    const busy = QUIET_MS - (Date.now() - lastInput);
    if (busy > 0) {
      waiting = window.setTimeout(quietScan, busy);
      return;
    }
    if (!document.hidden) app.scan().catch(() => {
    });
  };
  const first = setTimeout(quietScan, 8e3);
  const timer = setInterval(quietScan, RESCAN_MS);
  cleanup.push(() => {
    clearTimeout(first);
    clearInterval(timer);
    clearTimeout(waiting);
    for (const type of ["keydown", "pointerdown", "wheel"]) document.removeEventListener(type, input, { capture: true });
    closeStore();
  });
}
function onunload() {
  for (const f of cleanup.splice(0).reverse()) {
    try {
      f();
    } catch (e) {
      console.warn("[roam-file-manager]", e);
    }
  }
}
var src_default = { onload, onunload };
export {
  src_default as default
};
