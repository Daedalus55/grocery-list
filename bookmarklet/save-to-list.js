// "Save to list" bookmark button. Runs on a wholefoodsmarket.com item page,
// reads the item, shows a small panel (quantity, note, sort word) and sends
// the item to the list. `WFM_SEND` / `WFM_LOAD` are provided by the build
// step for the chosen storage service.
(function () {
  if (!/(^|\.)wholefoodsmarket\.com$/.test(location.hostname)) {
    alert('Open a Whole Foods item page first, then click Save to list.');
    return;
  }
  const old = document.getElementById('wfm-save-panel-host');
  if (old) old.remove();

  // ---- read the item from the page ----
  let ld = null;
  document.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
    try {
      const j = JSON.parse(s.textContent);
      (Array.isArray(j) ? j : [j]).forEach(x => { if (x && x['@type'] === 'Product') ld = x; });
    } catch (e) {}
  });
  const h1 = document.querySelector('h1');
  if (!ld && !h1) { alert('This doesn\u2019t look like an item page. Open an item, then click Save to list.'); return; }
  const imgs = ld && ld.image ? (Array.isArray(ld.image) ? ld.image : [ld.image]) : [];
  const offer = ld && ld.offers ? (Array.isArray(ld.offers) ? ld.offers[0] : ld.offers) : null;
  const locEl = document.querySelector('[data-testid="aisle-location"]');
  const aisle = locEl ? locEl.textContent.replace(/^\s*located in\s*/i, '').trim() : '';
  const asin = (ld && ld.asin) || (location.pathname.match(/-([a-z0-9]{10})(?:$|[/?])/i) || [])[1] || location.pathname;
  const priceText = (document.querySelector('main') || document.body).innerText.match(/\$\d+(?:\.\d{2})?/);
  const item = {
    id: String(asin).toUpperCase(),
    name: (ld && ld.name) || (h1 && h1.textContent.trim()) || document.title,
    brand: ld && ld.brand ? (ld.brand.name || String(ld.brand)) : '',
    image: imgs[0] || '',
    price: offer && offer.price ? Number(offer.price) : (priceText ? Number(priceText[0].slice(1)) : null),
    aisle: aisle || 'Other',
    url: location.origin + location.pathname,
  };

  // ---- sort word guess (same rules as the app) ----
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

  // ---- panel (shadow DOM so the page's styles don't leak in) ----
  const host = document.createElement('div');
  host.id = 'wfm-save-panel-host';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
<style>
*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif}
.back{position:absolute;inset:0;background:rgba(20,32,27,.35)}
.panel{position:absolute;top:20px;right:20px;width:320px;background:#fff;color:#14201B;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:0 12px 32px rgba(0,0,0,.25)}
.head{display:flex;gap:12px;align-items:center}
.head img{width:52px;height:52px;object-fit:contain;border-radius:8px;background:#F3F5F4;flex:none}
.title{font-size:14px;font-weight:700;line-height:1.3}
.meta{font-size:12px;color:#4A5A53;margin-top:2px}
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
.msg{font-size:12px;color:#A3261B;min-height:0}
.msg:empty{display:none}
</style>
<div class="back"></div>
<div class="panel" role="dialog" aria-label="Save to list">
  <div class="head"><img alt=""><div><div class="title"></div><div class="meta"></div></div></div>
  <div class="row">Quantity<div class="step"><button class="minus" aria-label="Fewer">\u2212</button><span class="q">1</span><button class="plus" aria-label="More">+</button></div></div>
  <label>Note<input class="note" placeholder="Optional"></label>
  <label>Sort under<input class="sort"><span class="hint">Guessed from the name. Change it if it\u2019s wrong.</span></label>
  <div class="msg" role="status"></div>
  <div class="actions"><button class="cancel">Cancel</button><button class="save">Save to list</button></div>
</div>`;
  const $ = s => root.querySelector(s);
  if (/^https:\/\//.test(item.image)) $('img').src = item.image;
  $('.title').textContent = item.name;
  $('.meta').textContent = [item.aisle, item.price ? '$' + item.price.toFixed(2) : ''].filter(Boolean).join(' \u00b7 ');
  $('.sort').value = guess(item.name, item.brand);
  let qty = 1;
  const setQ = v => { qty = Math.max(1, Math.min(99, v)); $('.q').textContent = qty; };
  $('.minus').onclick = () => setQ(qty - 1);
  $('.plus').onclick = () => setQ(qty + 1);
  const close = () => host.remove();
  $('.back').onclick = close;
  $('.cancel').onclick = close;
  root.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

  // If the item is already saved, start from its saved quantity, note and sort word.
  if (typeof WFM_LOAD === 'function') {
    WFM_LOAD(item.id).then(prev => {
      if (!prev) return;
      if (prev.qty) setQ(prev.qty);
      if (prev.note) $('.note').value = prev.note;
      if (prev.sortAs) $('.sort').value = prev.sortAs;
      $('.save').textContent = prev.onList ? 'Update list' : 'Save to list';
    }).catch(() => {});
  }

  $('.save').onclick = () => {
    const data = Object.assign({}, item, {
      qty, note: $('.note').value.trim(), sortAs: $('.sort').value.trim() || guess(item.name, item.brand),
      onList: true, picked: false, updatedAt: Date.now(),
    });
    if (typeof WFM_SEND !== 'function') { $('.msg').textContent = 'Not connected to your list yet.'; return; }
    $('.save').disabled = true; $('.save').textContent = 'Saving\u2026';
    WFM_SEND(data).then(() => {
      $('.panel').innerHTML = '<div class="title" style="text-align:center;padding:12px 0">\u2713 Added to your list</div>';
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
