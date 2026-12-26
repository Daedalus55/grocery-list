// Storage layer. The app only talks to `window.store`:
//   store.subscribe(cb)   cb(items[]) now and on every change
//   store.patch(id, fields)
//   store.remove(id)
//   store.ready           false until this device has its list key
//
// Items live in Firestore at lists/{listKey}/items/{itemId}. The list key is a
// long random string that only your devices know; it arrives once per device
// through the setup link (…/#key=…) and is kept in localStorage.
// A local copy is kept so the list opens instantly and works with no signal;
// changes made offline are queued and sent when the connection returns.

(function () {
  // Temporarily disabled while security and policy issues are being addressed.
  window.store = { ready: false, subscribe() {}, patch() {}, remove() {} };
  return;

  const cfg = window.WFM_CONFIG || {};
  const CACHE = 'wfm-list-cache-v1';
  const QUEUE = 'wfm-list-queue-v1';
  const KEYNAME = 'wfm-list-key';
  const POLL_MS = 5000;

  // Pick up the list key from a setup link. The key stays in the address so a
  // home-screen copy of the app (which has its own storage on iPhone) keeps it.
  const m = location.hash.match(/key=([A-Za-z0-9_-]{32,})/);
  if (m) localStorage.setItem(KEYNAME, m[1]);
  const listKey = localStorage.getItem(KEYNAME);
  const base = 'https://firestore.googleapis.com/v1/projects/' + cfg.projectId +
    '/databases/(default)/documents/lists/' + listKey + '/items';

  // ---- Firestore value conversion ----
  function toFs(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    return { stringValue: String(v) };
  }
  function fromFs(f) {
    if ('stringValue' in f) return f.stringValue;
    if ('integerValue' in f) return Number(f.integerValue);
    if ('doubleValue' in f) return f.doubleValue;
    if ('booleanValue' in f) return f.booleanValue;
    return null;
  }
  function docToItem(doc) {
    const it = { id: decodeURIComponent(doc.name.split('/').pop()) };
    for (const k in doc.fields || {}) it[k] = fromFs(doc.fields[k]);
    return it;
  }

  let items = {};
  let queue = [];
  try { items = JSON.parse(localStorage.getItem(CACHE)) || {}; } catch (e) {}
  try { queue = JSON.parse(localStorage.getItem(QUEUE)) || []; } catch (e) {}
  const subs = [];
  const status = { online: true };

  function save() {
    localStorage.setItem(CACHE, JSON.stringify(items));
    localStorage.setItem(QUEUE, JSON.stringify(queue));
  }
  function emit() { save(); const l = Object.values(items); subs.forEach(cb => cb(l, status)); }

  function applyLocal(op) {
    if (op.type === 'patch') items[op.id] = Object.assign({}, items[op.id] || { id: op.id }, op.fields);
    else delete items[op.id];
  }

  async function send(op) {
    const url = base + '/' + encodeURIComponent(op.id);
    if (op.type === 'remove') {
      const r = await fetch(url, { method: 'DELETE' });
      if (!r.ok && r.status !== 404) throw new Error('delete ' + r.status);
      return;
    }
    const fields = {};
    const mask = [];
    for (const k in op.fields) {
      if (k === 'id') continue;
      fields[k] = toFs(op.fields[k]);
      mask.push('updateMask.fieldPaths=' + encodeURIComponent('`' + k + '`'));
    }
    const r = await fetch(url + '?' + mask.join('&'), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }),
    });
    if (!r.ok) throw new Error('save ' + r.status);
  }

  let flushing = false;
  async function flush() {
    if (flushing || !listKey) return;
    flushing = true;
    try {
      while (queue.length) {
        await send(queue[0]);
        queue.shift();
        save();
      }
      status.online = true;
    } catch (e) {
      status.online = false;
    } finally { flushing = false; }
  }

  let pulling = false;
  async function pull() {
    if (!listKey || pulling) return;
    pulling = true;
    try {
      await flush();
      if (queue.length) return; // still offline; keep local copy
      const fresh = {};
      let token = '';
      do {
        const r = await fetch(base + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
        if (!r.ok) throw new Error('load ' + r.status);
        const j = await r.json();
        (j.documents || []).forEach(d => { const it = docToItem(d); fresh[it.id] = it; });
        token = j.nextPageToken || '';
      } while (token);
      // Anything changed locally while we were loading wins.
      queue.forEach(op => { if (op.type === 'patch') fresh[op.id] = Object.assign({}, fresh[op.id] || { id: op.id }, op.fields); else delete fresh[op.id]; });
      const changed = JSON.stringify(fresh) !== JSON.stringify(items);
      items = fresh;
      status.online = true;
      if (changed) emit(); else save();
    } catch (e) {
      if (status.online) { status.online = false; emit(); }
    } finally { pulling = false; }
  }

  function enqueue(op) {
    applyLocal(op);
    // Merge consecutive patches to the same item so a burst of taps sends one request.
    const last = queue[queue.length - 1];
    if (last && last.type === 'patch' && op.type === 'patch' && last.id === op.id && !flushing) {
      Object.assign(last.fields, op.fields);
    } else queue.push(op);
    emit();
    flush();
  }

  window.store = {
    ready: !!(listKey && cfg.projectId),
    subscribe(cb) { subs.push(cb); cb(Object.values(items), status); },
    patch(id, fields) { enqueue({ type: 'patch', id, fields: Object.assign({}, fields, { updatedAt: Date.now() }) }); },
    remove(id) { enqueue({ type: 'remove', id }); },
  };

  if (window.store.ready) {
    pull();
    setInterval(() => { if (document.visibilityState === 'visible') pull(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });
    window.addEventListener('online', pull);
    window.addEventListener('focus', pull);
  }
})();
