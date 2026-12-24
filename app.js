(function () {
  const $ = id => document.getElementById(id);
  let items = [];
  let tab = 'list';
  let showPicked = false;
  let query = '';
  let online = true;

  // ---------- sorting helpers ----------
  const DESCRIPTORS = new Set(('organic large small medium extra jumbo brown white fresh frozen natural ' +
    'sweetest sweet batch unscented original classic homemade premium whole raw unsweetened sweetened ' +
    'plain low fat nonfat free reduced sodium gluten non gmo grass fed wild caught pasture raised cage ' +
    'conventional each pack family size value new mini baby lightly salted unsalted roasted the of and ' +
    'with by brands may vary produce traditional imported authentic pure simply style').split(' '));

  function guessSortWord(name, brand) {
    let n = String(name || '');
    const b = String(brand || '').trim();
    if (b) {
      const re = new RegExp('^' + b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s,:-]*', 'i');
      n = n.replace(re, '');
    }
    n = n.replace(/^365 by whole foods market[\s,]*/i, '').replace(/whole foods market/ig, '');
    n = n.split(',')[0];
    const words = n.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean).filter(w => {
      const lw = w.toLowerCase().replace(/[^a-z0-9'-]/g, '');
      if (!lw) return false;
      if (/^[0-9]/.test(lw)) return false;
      if (/^(oz|ct|lb|lbs|fl|count|g|ml|l|kg)$/.test(lw)) return false;
      return !DESCRIPTORS.has(lw);
    });
    const w = (words[0] || n.trim() || 'Item').replace(/[^A-Za-z0-9'-]/g, '');
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  window.guessSortWord = guessSortWord;

  // Whole Foods often starts the name with the brand ("365 by Whole Foods Market, Organic Spaghetti").
  function displayName(it) {
    const n = String(it.name || ''), b = String(it.brand || '').trim();
    if (b && n.toLowerCase().startsWith(b.toLowerCase())) {
      const rest = n.slice(b.length).replace(/^[\s,:-]+/, '');
      if (rest) return rest;
    }
    return n;
  }

  const sortWord = it => (it.sortAs || guessSortWord(it.name, it.brand)).toLowerCase();
  const byWord = (a, b) => sortWord(a).localeCompare(sortWord(b)) || String(a.name).localeCompare(String(b.name));

  function aisleNumber(aisle) {
    const m = String(aisle || '').match(/aisle\s*(\d+)/i);
    return m ? parseInt(m[1], 10) : null;
  }
  function aisleOrder(a, b) {
    const na = aisleNumber(a), nb = aisleNumber(b);
    if (na !== null && nb !== null) return na - nb;
    if (na !== null) return -1;
    if (nb !== null) return 1;
    return String(a).localeCompare(String(b));
  }
  function money(v) {
    const n = Number(v);
    return isFinite(n) && n > 0 ? '$' + n.toFixed(2) : '';
  }

  // ---------- small DOM helpers ----------
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach(c => c && e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return e;
  }
  function svg(path, color, size, width) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', color); s.setAttribute('stroke-width', width);
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', path); s.appendChild(p);
    return s;
  }
  const CHECK = 'M5 12l5 5L20 7', PLUS = 'M12 5v14M5 12h14', UP = 'M6 15l6-6 6 6', DOWN = 'M6 9l6 6 6-6';

  function thumb(it, small) {
    const img = el('img', { class: 'thumb', alt: '', loading: 'lazy' });
    if (/^https:\/\//.test(it.image || '')) img.src = it.image;
    return img;
  }
  // List rows lead with the "Sort under" word: "Avocado - Large Hass Avocado".
  function savedName(it) {
    const word = String(it.sortAs || guessSortWord(it.name, it.brand)).trim();
    return word ? word + ' - ' + displayName(it) : displayName(it);
  }
  function info(it) {
    return el('button', { class: 'info', 'aria-label': 'Details for ' + it.name, onclick: () => openSheet(it) },
      el('span', { class: 'name', text: savedName(it) }),
      priceLine(it),
      it.note ? el('span', { class: 'note', text: it.note }) : null);
  }
  function priceLine(it) {
    const line = el('span', { class: 'price', text: money(it.price) });
    const was = Number(it.prevPrice), now = Number(it.price);
    if (was > 0 && now > 0 && Math.abs(was - now) > 0.001) {
      line.append(' ', el('span', { class: 'was', text: money(was) }), ' ',
        el('span', { class: now > was ? 'tag up' : 'tag down', text: now > was ? 'UP' : 'DOWN' }));
    }
    if (it.inStock === false) line.append(' ', el('span', { class: 'oos', text: 'Out of stock' }));
    return line;
  }
  function qtyPicker(it) {
    const q = Math.max(1, it.qty || 1);
    return el('div', { class: 'qty' },
      el('button', { 'aria-label': 'More ' + it.name, onclick: () => store.patch(it.id, { qty: Math.min(99, q + 1) }) }, svg(UP, '#4A5A53', 20, 2.5)),
      el('span', { text: String(q), 'aria-label': 'Quantity ' + q }),
      el('button', { 'aria-label': 'Fewer ' + it.name, disabled: q <= 1, onclick: () => store.patch(it.id, { qty: Math.max(1, q - 1) }) }, svg(DOWN, '#4A5A53', 20, 2.5)));
  }

  // Add to cart, step by step: opens each unchecked item's Whole Foods page in turn,
  // and you press Add to Cart there yourself. Nothing is automated on their site.
  // The queue is kept so it survives the app reloading while you're in Safari.
  const CART_KEY = 'wfm-cart-steps';
  let cartQueue = JSON.parse(localStorage.getItem(CART_KEY) || 'null');
  const itemUrl = it => /\/grocery\/product\//.test(it.url || '') ? it.url
    : 'https://www.wholefoodsmarket.com/grocery/product/' + String(it.id).toLowerCase();
  function listOrder(list) {
    const groups = {};
    list.forEach(i => { const a = i.aisle || 'Other'; (groups[a] = groups[a] || []).push(i); });
    return Object.keys(groups).sort(aisleOrder).flatMap(a => groups[a].sort(byWord));
  }
  function saveCart() {
    if (cartQueue) localStorage.setItem(CART_KEY, JSON.stringify(cartQueue)); else localStorage.removeItem(CART_KEY);
    renderCartStep();
  }
  function renderCartStep() {
    const box = $('cart-step');
    const ids = cartQueue ? cartQueue.ids : [];
    const it = cartQueue && items.find(i => i.id === ids[cartQueue.at]);
    box.hidden = !it;
    $('to-cart').hidden = !!it || !items.some(i => i.onList && !i.picked);
    if (!it) return;
    const q = Math.max(1, it.qty || 1);
    $('cart-step-text').textContent = (cartQueue.blocked
      ? 'If Safari opened only some of the tabs, open the rest here, or tap Done if they all opened. To open them all with one tap next time, allow pop-ups for this site: Safari menu, Settings, Websites, Pop-up Windows, then set daedalus55.github.io to Allow. '
      : '') + 'Item ' + (cartQueue.at + 1) + ' of ' + ids.length + ': ' + savedName(it) +
      (q > 1 ? '. Set the quantity to ' + q + ' after you press Add to Cart.' : '. Press Add to Cart on its page.');
  }
  // One tap opens every item in its own tab. Safari lets a page open only one tab
  // per tap unless pop-ups are allowed for this site; whatever it blocks falls back
  // to the one-at-a-time card, with a note on how to allow them.
  $('to-cart').addEventListener('click', () => {
    // Safari doesn't always say when it blocks a tab, so after the first item the
    // card stays up with the rest, ready to open one at a time. Tap Done if all opened.
    const list = listOrder(items.filter(i => i.onList && !i.picked));
    let opened = 0;
    for (const it of list) {
      const w = window.open(itemUrl(it), '_blank');
      if (!w) break;
      try { w.opener = null; } catch (e) {}
      opened++;
    }
    const at = opened ? 1 : 0;
    cartQueue = list.length > at ? { ids: list.map(i => i.id), at, blocked: true } : null;
    saveCart();
  });
  $('cart-open').addEventListener('click', () => {
    const it = items.find(i => i.id === cartQueue.ids[cartQueue.at]);
    if (it) window.open(itemUrl(it), '_blank', 'noopener');
    cartQueue.at++; cartQueue.blocked = false;
    if (cartQueue.at >= cartQueue.ids.length) cartQueue = null;
    saveCart();
  });
  $('cart-skip').addEventListener('click', () => {
    cartQueue.at++; cartQueue.blocked = false;
    if (cartQueue.at >= cartQueue.ids.length) cartQueue = null;
    saveCart();
  });
  $('cart-stop').addEventListener('click', () => { cartQueue = null; saveCart(); });

  // ---------- Shopping list ----------
  function renderList() {
    const body = $('list-body');
    body.replaceChildren();
    const onList = items.filter(i => i.onList);
    const todo = onList.filter(i => !i.picked);
    const picked = onList.filter(i => i.picked);
    const cost = list => list.reduce((t, i) => t + (Number(i.price) > 0 ? Number(i.price) * Math.max(1, i.qty || 1) : 0), 0);
    // Drop items from the cart steps that are no longer on the list.
    if (cartQueue) {
      const keep = new Set(todo.map(i => i.id));
      const left = cartQueue.ids.slice(cartQueue.at).filter(id => keep.has(id));
      cartQueue = left.length ? { ids: cartQueue.ids.slice(0, cartQueue.at).concat(left), at: cartQueue.at, blocked: cartQueue.blocked } : null;
      if (!cartQueue) localStorage.removeItem(CART_KEY);
    }
    renderCartStep();
    const totalBar = $('list-total');
    totalBar.hidden = !onList.length;
    if (onList.length) {
      const missing = onList.some(i => !(Number(i.price) > 0));
      $('total-amount').textContent = '$' + cost(onList).toFixed(2) + (missing ? '+' : '');
      $('total-detail').textContent = picked.length ? '$' + cost(picked).toFixed(2) + ' picked up' : '';
    }
    $('list-summary').textContent = (onList.length
      ? todo.length + ' to get · ' + picked.length + ' picked up'
      : '') + (online ? '' : (onList.length ? ' · ' : '') + 'Offline, changes will sync later');

    if (!store.ready) {
      const input = el('input', { type: 'text', placeholder: 'Paste your setup link', 'aria-label': 'Setup link', autocomplete: 'off',
        style: 'width:100%;height:44px;border:1px solid #CBD5D0;border-radius:10px;padding:0 12px;font-size:16px' });
      body.append(el('div', { class: 'empty' },
        el('p', { text: 'This device isn\u2019t connected to your list yet. Open your setup link here, or paste it below.' }),
        input,
        el('button', { class: 'wide-btn primary', style: 'width:100%;margin:12px 0 0', onclick: () => {
          const k = (input.value.match(/([A-Za-z0-9_-]{32,})/) || [])[1];
          if (!k) { alert('That doesn\u2019t look like your setup link.'); return; }
          localStorage.setItem('wfm-list-key', k);
          location.hash = 'key=' + k;
          location.reload();
        } }, 'Connect')));
      return;
    }

    if (!onList.length) {
      body.append(el('p', { class: 'empty', text: 'Your list is empty. Add items with the Save to list button on a Whole Foods item page, or tap + on Saved items.' }));
      return;
    }
    const groups = {};
    todo.forEach(i => { const a = i.aisle || 'Other'; (groups[a] = groups[a] || []).push(i); });
    Object.keys(groups).sort(aisleOrder).forEach(a => {
      const g = groups[a].sort(byWord);
      body.append(el('h2', { class: 'section' }, el('span', { text: a }),
        el('span', { class: 'count', text: g.length + (g.length === 1 ? ' item' : ' items') })));
      g.forEach(it => body.append(el('div', { class: 'row' },
        thumb(it), info(it), qtyPicker(it),
        el('button', { class: 'check', 'aria-label': 'Picked up: ' + it.name, onclick: () => pickUp(it) },
          el('span', { class: 'circle', 'aria-hidden': 'true' })))));
    });

    if (picked.length) {
      body.append(el('button', { class: 'wide-btn', onclick: () => { showPicked = !showPicked; render(); } },
        (showPicked ? 'Hide ' : 'Show ') + picked.length + ' picked up'));
      if (showPicked) {
        picked.sort(byWord).forEach(it => body.append(el('div', { class: 'row done-row' },
          thumb(it), el('span', { class: 'info' }, el('span', { class: 'name', text: savedName(it) })),
          el('button', { class: 'check', 'aria-label': 'Put back on list: ' + it.name, onclick: () => store.patch(it.id, { picked: false }) },
            el('span', { class: 'filled' }, svg(CHECK, '#fff', 16, 3))))));
      }
      if (!todo.length) {
        body.append(el('button', { class: 'wide-btn primary', onclick: finishTrip }, 'Done shopping'));
      }
    }
  }
  function pickUp(it) {
    store.patch(it.id, { picked: true, pickedAt: Date.now() });
  }
  function finishTrip() {
    items.filter(i => i.onList && i.picked).forEach(i =>
      store.patch(i.id, { onList: false, picked: false, timesBought: (i.timesBought || 0) + 1, lastBought: Date.now() }));
    showPicked = false;
  }

  // ---------- Saved items ----------
  function renderSaved() {
    const body = $('saved-body');
    body.replaceChildren();
    const checkedAt = Math.max(0, ...items.map(i => Number(i.priceCheckedAt) || 0));
    $('saved-checked').textContent = checkedAt
      ? 'Prices checked ' + new Date(checkedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : '';
    const q = query.trim().toLowerCase();
    const list = items.filter(i => !q || String(i.name).toLowerCase().includes(q) || sortWord(i).includes(q)).sort(byWord);
    if (!items.length) {
      body.append(el('p', { class: 'empty', text: 'Nothing saved yet. Items you save from Whole Foods show up here and stay for next time.' }));
      return;
    }
    if (!list.length) { body.append(el('p', { class: 'empty', text: 'No saved items match.' })); return; }
    // A letter header before each group, like the aisle headers on the list.
    // Letters with no items get no header.
    const letterOf = it => { const c = sortWord(it).charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; };
    const counts = {};
    list.forEach(it => { const l = letterOf(it); counts[l] = (counts[l] || 0) + 1; });
    let letter = null;
    list.forEach(it => {
      if (letterOf(it) !== letter) {
        letter = letterOf(it);
        body.append(el('h2', { class: 'section' }, el('span', { text: letter }),
          el('span', { class: 'count', text: counts[letter] + (counts[letter] === 1 ? ' item' : ' items') })));
      }
      body.append(el('div', { class: 'row' },
      thumb(it), info(it), qtyPicker(it),
      (it.onList && !it.picked)
        ? el('button', { class: 'check', 'aria-label': 'Remove ' + it.name + ' from list', onclick: () => store.patch(it.id, { onList: false, picked: false }) },
            el('span', { class: 'round on' }, svg(CHECK, '#fff', 20, 3)))
        : el('button', { class: 'check', 'aria-label': 'Add ' + it.name + ' to list', onclick: () => store.patch(it.id, { onList: true, picked: false }) },
            el('span', { class: 'round off' }, svg(PLUS, '#00674B', 18, 2.5)))));
    });
  }

  // ---------- details sheet ----------
  let sheetItem = null;
  function openSheet(it) {
    sheetItem = it;
    $('sheet-title').textContent = displayName(it);
    $('sheet-meta').textContent = [it.aisle, money(it.price)].filter(Boolean).join(' · ');
    const img = $('sheet-img');
    if (/^https:\/\//.test(it.image || '')) img.src = it.image; else img.removeAttribute('src');
    $('sheet-sort').value = it.sortAs || guessSortWord(it.name, it.brand);
    $('sheet-note').value = it.note || '';
    const link = $('sheet-link');
    if (/^https:\/\/(www\.)?wholefoodsmarket\.com\//.test(it.url || '')) {
      // Some older saves kept an address that doesn't open; every item also lives at /grocery/product/<ASIN>.
      link.href = /\/grocery\/product\//.test(it.url) ? it.url : 'https://www.wholefoodsmarket.com/grocery/product/' + String(it.id).toLowerCase();
      link.hidden = false;
    }
    else link.hidden = true;
    $('sheet').showModal();
  }
  $('sheet').addEventListener('close', () => {
    if ($('sheet').returnValue === 'save' && sheetItem) {
      store.patch(sheetItem.id, { sortAs: $('sheet-sort').value.trim(), note: $('sheet-note').value.trim() });
    }
    sheetItem = null;
  });
  $('sheet-delete').addEventListener('click', () => {
    if (!sheetItem) return;
    if (confirm('Delete "' + sheetItem.name + '" from your saved items?')) {
      store.remove(sheetItem.id);
      $('sheet').close('cancel');
    }
  });

  // ---------- tabs ----------
  function setTab(t) {
    tab = t;
    $('view-list').hidden = t !== 'list';
    $('view-saved').hidden = t !== 'saved';
    $('tab-list').classList.toggle('active', t === 'list');
    $('tab-saved').classList.toggle('active', t === 'saved');
    $('tab-list').toggleAttribute('aria-current', t === 'list');
    $('tab-saved').toggleAttribute('aria-current', t === 'saved');
    if (t === 'list') $('tab-list').setAttribute('aria-current', 'page'); else $('tab-saved').setAttribute('aria-current', 'page');
    window.scrollTo(0, 0);
    render();
  }
  $('tab-list').addEventListener('click', () => setTab('list'));
  $('tab-saved').addEventListener('click', () => setTab('saved'));
  $('search').addEventListener('input', e => { query = e.target.value; renderSaved(); });

  function render() { if (tab === 'list') renderList(); else renderSaved(); }

  store.subscribe((list, st) => { items = list.filter(i => i && i.name); online = !st || st.online; render(); });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
