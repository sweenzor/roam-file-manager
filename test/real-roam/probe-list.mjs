// TEMPORARY probe (removed again before merge): can a signed-in page list the graph's stored files?
// Logs only status codes, counts and key names, never tokens or account details.
import { evalIn, log } from './roam.mjs';
export async function probe(graph) {
  const r = await evalIn(async (graph) => {
    const out = {};
    const api = window.roamAlphaAPI;
    out.fileApi = Object.keys(api.file || {});
    out.apiTop = Object.keys(api);
    out.backend = Object.keys(api.data?.backend || {});
    out.globals = Object.keys(window).filter((k) => /fire|storage|roam/i.test(k)).slice(0, 40);
    // bucket from a stored file in the graph
    const hit = api.data.q('[:find ?s . :where [?b :block/string ?s] [(clojure.string/includes? ?s "firebasestorage.googleapis.com")]]');
    const m = hit && hit.match(/\/v0\/b\/([^/]+)\/o\//);
    const bucket = m ? m[1] : 'firescript-577a2.appspot.com';
    out.bucket = bucket;
    // Firebase auth token, as the Firebase JS SDK keeps it
    const tokens = [];
    try {
      const dbs = (await indexedDB.databases()).map((d) => d.name);
      out.idbNames = dbs.filter((n) => /fire/i.test(n || ''));
      for (const name of out.idbNames) {
        const db = await new Promise((res, rej) => { const q = indexedDB.open(name); q.onsuccess = () => res(q.result); q.onerror = rej; });
        for (const st of db.objectStoreNames) {
          const all = await new Promise((res) => { const q = db.transaction(st).objectStore(st).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => res([]); });
          for (const v of all) { const t = v?.value?.stsTokenManager?.accessToken; if (t) tokens.push(t); }
        }
      }
    } catch (e) { out.idbErr = String(e).slice(0, 100); }
    for (const k of Object.keys(localStorage)) { try { const t = JSON.parse(localStorage.getItem(k))?.stsTokenManager?.accessToken; if (t) tokens.push(t); } catch {} }
    out.tokens = tokens.length;
    const prefix = encodeURIComponent(`imgs/app/${graph}/`);
    const base = `https://firebasestorage.googleapis.com/v0/b/${bucket}/o?prefix=${prefix}&delimiter=%2F&maxResults=5`;
    const tryList = async (label, headers) => {
      try { const r = await fetch(base, { headers }); const t = await r.text(); let items = null; try { const j = JSON.parse(t); items = j.items?.length ?? null; out[label + 'Sample'] = (j.items || []).slice(0, 2).map((i) => i.name.split('/').pop()); out[label + 'Next'] = !!j.nextPageToken; } catch {} out[label] = `${r.status} items=${items} ${r.ok ? '' : t.slice(0, 160).replace(/\s+/g, ' ')}`; }
      catch (e) { out[label] = 'threw ' + String(e).slice(0, 100); }
    };
    await tryList('noAuth', {});
    if (tokens[0]) { await tryList('firebaseAuth', { Authorization: `Firebase ${tokens[0]}` }); await tryList('bearerAuth', { Authorization: `Bearer ${tokens[0]}` }); }
    // the v1 list form of the GCS JSON API through firebase
    try { const r = await fetch(`https://firebasestorage.googleapis.com/v0/b/${bucket}/o?prefix=${prefix}`, { headers: tokens[0] ? { Authorization: `Firebase ${tokens[0]}` } : {} }); out.noDelim = r.status; } catch (e) { out.noDelim = 'threw'; }
    return out;
  }, graph);
  for (const [k, v] of Object.entries(r)) log('PROBE', k, JSON.stringify(v));
}
