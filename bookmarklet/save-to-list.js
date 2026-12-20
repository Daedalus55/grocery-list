// "Save to list" bookmark button. The bookmark itself is a tiny loader (built
// by setup.html) that sets WFM_P (Firebase project) and WFM_K (list key) and
// then runs this file, so updates here reach the button without re-installing.
//
// On a Whole Foods item page: shows the save panel (quantity, note, sort word).
// Saving also refreshes that item's price, aisle and stock.
// On any other Whole Foods page, or via the panel's "Refresh all" link:
// re-reads every saved item's page and updates price, aisle and stock.
(function () {
  if (!/(^|\.)wholefoodsmarket\.com$/.test(location.hostname)) {
    alert('Open a Whole Foods page first, then click Save to list.');
    return;
  }
  if (!window.WFM_P || !window.WFM_K) {
    alert('Save to list isn\u2019t set up. Open your setup link and drag the button to your Favorites bar again.');
    return;
  }
  const old = document.getElementById('wfm-save-panel-host');
  if (old) old.remove();

  // ---------- Firestore helpers ----------
  const B = 'https://firestore.googleapis.com/v1/projects/' + WFM_P + '/databases/(default)/documents/lists/' + WFM_K + '/items';
  const fromFs = f => 'stringValue' in f ? f.stringValue : 'integerValue' in f ? +f.integerValue :
    'doubleValue' in f ? f.doubleValue : 'booleanValue' in f ? f.booleanValue : null;
  const toFs = x => x === null || x === undefined ? { nullValue: null } : typeof x === 'boolean' ? { booleanValue: x } :
    typeof x === 'number' ? (Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x }) : { stringValue: String(x) };
  const docToItem = d => { const o = { id: decodeURIComponent(d.name.split('/').pop()) }; for (const k in d.fields || {}) o[k] = fromFs(d.fields[k]); return o; };
  async function load(id) {
    const r = await fetch(B + '/' + encodeURIComponent(id));
    return r.ok ? docToItem(await r.json()) : null;
  }
  async function listAll() {
    const out = []; let token = '';
    do {
      const r = await fetch(B + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
      if (!r.ok) throw new Error('load ' + r.status);
      const j = await r.json();
      (j.documents || []).forEach(d => out.push(docToItem(d)));
      token = j.nextPageToken || '';
    } while (token);
    return out;
  }
  async function patch(id, data) {
    const f = {}, m = [];
    for (const k in data) { if (k === 'id') continue; f[k] = toFs(data[k]); m.push('updateMask.fieldPaths=' + encodeURIComponent('`' + k + '`')); }
    const r = await fetch(B + '/' + encodeURIComponent(id) + '?' + m.join('&'), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) });
    if (!r.ok) throw new Error('save ' + r.status);
  }

  // ---------- reading an item page (this page, or one fetched in the background) ----------
  function readItem(doc, pageUrl) {
    let ld = null;
    doc.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
      try {
        const j = JSON.parse(s.textContent);
        (Array.isArray(j) ? j : [j]).forEach(x => { if (x && x['@type'] === 'Product') ld = x; });
      } catch (e) {}
    });
    if (!ld) return null;
    const imgs = ld.image ? (Array.isArray(ld.image) ? ld.image : [ld.image]) : [];
    const offer = ld.offers ? (Array.isArray(ld.offers) ? ld.offers[0] : ld.offers) : null;
    const locEl = doc.querySelector('[data-testid="aisle-location"]');
    const aisle = locEl ? locEl.textContent.replace(/^\s*located in\s*/i, '').trim() : '';
    const avail = offer && offer.availability ? String(offer.availability) : '';
    const u = new URL(pageUrl);
    return {
      id: String(ld.asin || (u.pathname.match(/-([a-z0-9]{10})$/i) || [])[1] || u.pathname).toUpperCase(),
      name: ld.name || '',
      brand: ld.brand ? (ld.brand.name || String(ld.brand)) : '',
      image: imgs[0] || '',
      price: offer && offer.price ? Number(offer.price) : null,
      aisle: aisle || 'Other',
      // No offer on the page means it can't be bought right now; an offer without
      // an availability value is treated as unknown.
      inStock: avail ? !/OutOfStock|SoldOut|Discontinued/i.test(avail) : (offer ? null : false),
      url: productUrl(doc, ld, u),
    };
  }
  // The page's own product address. The address bar can show another form
  // (e.g. /Some-Name/dp/ASIN) that doesn't open later, so prefer the one the
  // page declares, and only fall back to the address bar.
  function productUrl(doc, ld, u) {
    const canon = doc.querySelector('link[rel="canonical"]');
    const og = doc.querySelector('meta[property="og:url"]');
    const cands = [ld.url, ld.offers && !Array.isArray(ld.offers) && ld.offers.url,
      canon && canon.getAttribute('href'), og && og.getAttribute('content')];
    for (const c of cands) {
      try {
        const x = new URL(c, u.origin);
        if (/(^|\.)wholefoodsmarket\.com$/.test(x.hostname) && /^\/grocery\/product\//.test(x.pathname)) return x.origin + x.pathname;
      } catch (e) {}
    }
    return u.origin + u.pathname;
  }
  // Older saves could store an address that doesn't open; WFM serves every
  // item at /grocery/product/<ASIN>, so use that instead.
  function fetchUrl(it) {
    return /\/grocery\/product\//.test(it.url || '') ? it.url : 'https://www.wholefoodsmarket.com/grocery/product/' + String(it.id).toLowerCase();
  }
  // Fields a refresh updates, plus the previous price when it changed.
  function refreshFields(prev, now) {
    const f = { aisle: now.aisle, priceCheckedAt: Date.now() };
    if (now.url && /\/grocery\/product\//.test(now.url)) f.url = now.url;
    if (now.image) f.image = now.image;
    if (now.inStock !== null) f.inStock = now.inStock;
    if (now.price) {
      f.price = now.price;
      f.prevPrice = prev && prev.price && Math.abs(prev.price - now.price) > 0.001 ? prev.price : null;
    }
    return f;
  }

  // ---------- sort word guess (same rules as the app) ----------
  const DESC = new Set(('organic large small medium extra jumbo brown white fresh frozen natural sweetest sweet batch ' +
    'unscented original classic homemade premium whole raw unsweetened sweetened plain low fat nonfat free reduced sodium ' +
    'gluten non gmo grass fed wild caught pasture raised cage conventional each pack family size value new mini baby lightly ' +
    'salted unsalted roasted the of and with by brands may vary produce traditional imported authentic pure simply style').split(' '));
  function guess(name, brand) {
    let n = String(name || '');
    if (brand) n = n.replace(new RegExp('^' + brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s,:-]*', 'i'), '');
    n = n.replace(/^365 by whole foods market[\s,]*/i, '').replace(/whole foods market/ig, '').split(',')[0];
    const w = n.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean).filter(x => {
      const l = x.toLowerCase().replace(/[^a-z0-9'-]/g, '');
      return l && !/^[0-9]/.test(l) && !/^(oz|ct|lb|lbs|fl|count|g|ml|l|kg)$/.test(l) && !DESC.has(l);
    });
    const r = (w[0] || n.trim() || 'Item').replace(/[^A-Za-z0-9'-]/g, '');
    return r.charAt(0).toUpperCase() + r.slice(1);
  }
  const money = v => '$' + Number(v).toFixed(2);
  const shortName = it => it.sortAs || guess(it.name, it.brand);

  // ---------- panel shell (shadow DOM so the page's styles don't leak in) ----------
  const host = document.createElement('div');
  host.id = 'wfm-save-panel-host';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
<style>
*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif}
.back{position:absolute;inset:0;background:rgba(20,32,27,.35)}
.panel{position:absolute;top:20px;right:20px;width:330px;max-height:calc(100vh - 40px);overflow:auto;background:#fff;color:#14201B;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:0 12px 32px rgba(0,0,0,.25)}
.head{display:flex;gap:12px;align-items:center}
.head img{width:52px;height:52px;object-fit:contain;border-radius:8px;background:#F3F5F4;flex:none}
.title{font-size:14px;font-weight:700;line-height:1.3}
.meta{font-size:12px;color:#4A5A53;margin-top:2px}
.info{background:#FFF4E5;border-radius:10px;padding:8px 10px;font-size:12px;line-height:1.45}
.info:empty{display:none}
.row{display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:600}
.step{display:flex;align-items:center;gap:10px}
.step button{width:36px;height:36px;border-radius:50%;border:1px solid #CBD5D0;background:#fff;font-size:18px;cursor:pointer;color:#14201B}
.step span{min-width:20px;text-align:center;font-size:15px;font-weight:700}
label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600}
input{height:36px;border:1px solid #CBD5D0;border-radius:8px;padding:0 10px;font-size:13px;color:#14201B}
.hint{font-size:11px;font-weight:400;color:#4A5A53}
.actions{display:flex;gap:8px;justify-content:flex-end}
.actions button{height:40px;padding:0 14px;border-radius:10px;font-size:13px;font-weight:600;cursor:pointer}
.cancel{border:1px solid #CBD5D0;background:#fff;color:#14201B}
.save{border:0;background:#00674B;color:#fff}
.save:disabled{opacity:.6}
.actions .refresh{width:40px;padding:0;border:1px solid #CBD5D0;background:#fff;color:#00674B;display:flex;align-items:center;justify-content:center}
.msg{font-size:12px;color:#A3261B}
.msg:empty{display:none}
.bar{height:8px;border-radius:4px;background:#EEF1EF;overflow:hidden}
.bar div{height:8px;width:0;background:#00674B;transition:width .2s}
.sub{font-size:13px;color:#4A5A53}
.sect{display:flex;flex-direction:column;gap:6px;border-top:1px solid #EEF1EF;padding-top:10px}
.sect h3{margin:0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;color:#00674B}
.sect h3.red{color:#A3261B}
.line{display:flex;justify-content:space-between;gap:8px;font-size:13px}
.line span:last-child{white-space:nowrap}
@media (prefers-reduced-motion: reduce){.bar div{transition:none}}
</style>
<div class="back"></div>
<div class="panel" role="dialog" aria-label="Save to list"></div>`;
  const $ = s => root.querySelector(s);
  const panel = $('.panel');
  const close = () => host.remove();
  $('.back').onclick = close;
  root.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  // ---------- refresh every saved item ----------
  async function refreshAll() {
    panel.replaceChildren();
    panel.setAttribute('aria-label', 'Refreshing prices');
    panel.append(el('div', 'title', 'Refreshing prices'));
    const bar = el('div', 'bar'); const fill = el('div'); bar.append(fill); panel.append(bar);
    const sub = el('div', 'sub', 'Loading your saved items\u2026'); sub.setAttribute('role', 'status'); panel.append(sub);
    const results = el('div'); results.style.cssText = 'display:flex;flex-direction:column;gap:10px'; panel.append(results);
    const done = el('div', 'actions'); const closeBtn = el('button', 'cancel', 'Close'); closeBtn.onclick = close;
    const cartBtn = el('button', 'save', 'Add list to cart'); cartBtn.onclick = addListToCart;
    done.append(closeBtn, cartBtn); panel.append(done);
    closeBtn.focus();

    let items;
    try { items = (await listAll()).filter(i => /^https:\/\/(www\.)?wholefoodsmarket\.com\//.test(i.url || '')); }
    catch (e) { sub.textContent = 'Couldn\u2019t load your list. Check your connection and try again.'; return; }
    if (!items.length) { sub.textContent = 'No saved items to check yet.'; return; }

    const changed = [], outOfStock = [], backInStock = [], failed = [];
    let checked = 0, next = 0;
    async function worker() {
      while (next < items.length) {
        const prev = items[next++];
        try {
          const r = await fetch(fetchUrl(prev), { credentials: 'include' });
          if (!r.ok) throw new Error(r.status);
          const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
          const now = readItem(doc, fetchUrl(prev));
          if (!now) throw new Error('no item data');
          const f = refreshFields(prev, now);
          await patch(prev.id, f);
          if (f.prevPrice) changed.push([prev, f.prevPrice, f.price]);
          if (f.inStock === false) outOfStock.push(prev);
          else if (f.inStock === true && prev.inStock === false) backInStock.push(prev);
        } catch (e) { failed.push(prev); }
        checked++;
        fill.style.width = Math.round(checked / items.length * 100) + '%';
        sub.textContent = 'Checked ' + checked + ' of ' + items.length + ' saved items';
      }
    }
    await Promise.all([worker(), worker(), worker()]);

    sub.textContent = 'Checked ' + items.length + ' saved items' + (changed.length || outOfStock.length || failed.length ? '.' : '. Nothing changed.');
    const section = (title, red, rows) => {
      const s = el('div', 'sect'); s.append(el('h3', red ? 'red' : '', title));
      rows.forEach(([a, b]) => { const l = el('div', 'line'); l.append(el('span', '', a), el('span', '', b)); s.append(l); });
      results.append(s);
    };
    if (changed.length) section(changed.length + (changed.length === 1 ? ' price changed' : ' prices changed'), false,
      changed.map(([it, was, now]) => [shortName(it), money(was) + ' \u2192 ' + money(now)]));
    if (outOfStock.length) section(outOfStock.length + ' out of stock', true,
      outOfStock.map(it => [shortName(it), it.onList ? 'on your list' : '']));
    if (backInStock.length) section(backInStock.length + ' back in stock', false, backInStock.map(it => [shortName(it), '']));
    if (failed.length) section('Couldn\u2019t check ' + failed.length, true, failed.map(it => [shortName(it), 'page not found']));
  }

  // ---------- add every item on the shopping list to the Whole Foods cart ----------
  // Opens each item's page in a hidden frame on this site and presses Whole Foods'
  // own Add to Cart button, then raises the quantity with the page's own + button.
  // It never goes near checkout.
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = b => b && !b.disabled && b.getClientRects().length > 0;
  async function waitFor(fn, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(250); }
    return null;
  }
  function loadFrame(frame, url) {
    return new Promise(res => {
      const t = setTimeout(() => res(false), 20000);
      frame.onload = () => { clearTimeout(t); res(true); };
      frame.src = url;
    });
  }
  const needsLogin = d => /please log ?in to add/i.test(d.body ? d.body.innerText : '');
  function plusButton(d) {
    return [...d.querySelectorAll('button')].find(b => visible(b) &&
      (/increase|increment|add one|plus/i.test(b.getAttribute('aria-label') || '') || /^\s*\+\s*$/.test(b.textContent)));
  }
  async function addListToCart() {
    panel.replaceChildren();
    panel.setAttribute('aria-label', 'Adding your list to the cart');
    panel.append(el('div', 'title', 'Adding your list to the cart'));
    const bar = el('div', 'bar'); const fill = el('div'); bar.append(fill); panel.append(bar);
    const sub = el('div', 'sub', 'Loading your list\u2026'); sub.setAttribute('role', 'status'); panel.append(sub);
    const results = el('div'); results.style.cssText = 'display:flex;flex-direction:column;gap:10px'; panel.append(results);
    const done = el('div', 'actions'); const stopBtn = el('button', 'cancel', 'Stop'); done.append(stopBtn); panel.append(done);
    let stopped = false;
    stopBtn.onclick = () => { stopped = true; stopBtn.textContent = 'Stopping\u2026'; };
    stopBtn.focus();

    let items;
    try { items = (await listAll()).filter(i => i.onList && !i.picked); }
    catch (e) { sub.textContent = 'Couldn\u2019t load your list. Check your connection and try again.'; stopBtn.textContent = 'Close'; stopBtn.onclick = close; return; }
    if (!items.length) { sub.textContent = 'Your shopping list is empty.'; stopBtn.textContent = 'Close'; stopBtn.onclick = close; return; }

    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-12000px;top:0;width:1200px;height:900px;border:0;visibility:hidden';
    document.body.appendChild(frame);

    const added = [], partial = [], failed = [], skipped = [];
    let signIn = false;
    for (let n = 0; n < items.length && !stopped; n++) {
      const it = items[n], want = Math.max(1, it.qty || 1);
      sub.textContent = 'Adding ' + (n + 1) + ' of ' + items.length + ': ' + shortName(it);
      try {
        if (!await loadFrame(frame, fetchUrl(it))) throw new Error('page did not load');
        const d = frame.contentDocument;
        const add = await waitFor(() => { const b = d.querySelector('button[data-csa-c-type="addToCart"]'); return visible(b) ? b : null; }, 15000);
        if (!add) {
          const info = readItem(d, fetchUrl(it));
          if (info && info.inStock === false) skipped.push([it, 'out of stock']); else failed.push([it, 'no Add to Cart button']);
        } else {
          add.click();
          const plus = await waitFor(() => needsLogin(d) ? 'login' : plusButton(d), 8000);
          if (plus === 'login') { signIn = true; break; }
          let got = 1;
          if (want > 1 && plus) {
            for (; got < want; got++) {
              const b = await waitFor(() => plusButton(d), 4000);
              if (!b) break;
              b.click(); await sleep(900);
            }
          }
          if (got >= want) added.push([it, want]); else partial.push([it, got, want]);
          await sleep(800);
        }
      } catch (e) { failed.push([it, 'page didn\u2019t load']); }
      fill.style.width = Math.round((n + 1) / items.length * 100) + '%';
    }
    frame.remove();
    stopBtn.textContent = 'Close'; stopBtn.onclick = close;

    if (signIn) {
      sub.textContent = 'Whole Foods asked you to sign in. Sign in on this site, then click Save to list and try again.';
      sub.style.color = '#A3261B';
    } else {
      sub.textContent = (stopped ? 'Stopped. ' : '') + 'Added ' + (added.length + partial.length) + ' of ' + items.length + ' items. Open your cart to review before checkout.';
    }
    const section = (title, red, rows) => {
      if (!rows.length) return;
      const s = el('div', 'sect'); s.append(el('h3', red ? 'red' : '', title));
      rows.forEach(([a, b]) => { const l = el('div', 'line'); l.append(el('span', '', a), el('span', '', b)); s.append(l); });
      results.append(s);
    };
    section('Added', false, added.map(([it, q]) => [shortName(it), '\u00d7' + q]));
    section('Check quantity', true, partial.map(([it, got, want]) => [shortName(it), 'added ' + got + ', wanted ' + want]));
    section('Skipped', true, skipped.map(([it, why]) => [shortName(it), why]));
    section('Couldn\u2019t add', true, failed.map(([it, why]) => [shortName(it), why]));
    const cart = el('button', 'save', 'Open cart');
    cart.onclick = () => { location.href = 'https://www.wholefoodsmarket.com/cart'; };
    if (added.length || partial.length) done.append(cart);
  }

  // ---------- not an item page: refresh everything ----------
  const item = readItem(document, location.href);
  if (!item) {
    document.body.appendChild(host);
    refreshAll();
    return;
  }

  // ---------- item page: save panel ----------
  panel.innerHTML = `
  <div class="head"><img alt=""><div><div class="title"></div><div class="meta"></div></div></div>
  <div class="info"></div>
  <div class="row">Quantity<div class="step"><button class="minus" aria-label="Fewer">\u2212</button><span class="q">1</span><button class="plus" aria-label="More">+</button></div></div>
  <label>Note<input class="note" placeholder="Optional"></label>
  <label>Sort under<input class="sort"><span class="hint">Guessed from the name. Change it if it\u2019s wrong.</span></label>
  <div class="msg" role="status"></div>
  <div class="actions"><button class="refresh" aria-label="Refresh all saved prices" title="Refresh all saved prices"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg></button><button class="refresh tocart" aria-label="Add list to Whole Foods cart" title="Add list to Whole Foods cart"><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/></svg></button><span style="flex:1"></span><button class="cancel">Cancel</button><button class="save">Save to list</button></div>`;
  if (/^https:\/\//.test(item.image)) $('img').src = item.image;
  $('.title').textContent = item.name;
  $('.meta').textContent = [item.aisle, item.price ? money(item.price) : ''].filter(Boolean).join(' \u00b7 ');
  $('.sort').value = guess(item.name, item.brand);
  if (item.inStock === false) $('.info').textContent = 'Out of stock at your store right now.';
  let qty = 1, prev = null;
  const setQ = v => { qty = Math.max(1, Math.min(99, v)); $('.q').textContent = qty; };
  $('.minus').onclick = () => setQ(qty - 1);
  $('.plus').onclick = () => setQ(qty + 1);
  $('.cancel').onclick = close;
  $('.refresh').onclick = refreshAll;
  $('.tocart').onclick = addListToCart;

  // Already saved: start from its saved quantity, note and sort word, and show what changed.
  load(item.id).then(p => {
    if (!p) return;
    prev = p;
    if (p.qty) setQ(p.qty);
    if (p.note) $('.note').value = p.note;
    if (p.sortAs) $('.sort').value = p.sortAs;
    const lines = [p.onList ? 'Already on your list.' : 'Already in Saved items, not on your list.'];
    if (p.price && item.price && Math.abs(p.price - item.price) > 0.001) lines.push('Price changed: ' + money(p.price) + ' \u2192 ' + money(item.price) + '.');
    if (item.inStock === false) lines.push('Out of stock at your store right now.');
    $('.info').textContent = lines.join(' ');
    $('.save').textContent = p.onList ? 'Update list' : 'Save to list';
  }).catch(() => {});

  $('.save').onclick = () => {
    const data = Object.assign({}, item, refreshFields(prev, item), {
      qty, note: $('.note').value.trim(), sortAs: $('.sort').value.trim() || guess(item.name, item.brand),
      onList: true, picked: false, updatedAt: Date.now(),
    });
    if (data.inStock === null) delete data.inStock;
    $('.save').disabled = true; $('.save').textContent = 'Saving\u2026';
    patch(item.id, data).then(() => {
      panel.innerHTML = '<div class="title" style="text-align:center;padding:12px 0">\u2713 Added to your list</div>';
      setTimeout(close, 1200);
    }).catch(err => {
      $('.save').disabled = false; $('.save').textContent = 'Save to list';
      $('.msg').textContent = 'Couldn\u2019t save. Check your connection and try again.';
      console.error('Save to list failed', err);
    });
  };
  document.body.appendChild(host);
  $('.save').focus();
})();
