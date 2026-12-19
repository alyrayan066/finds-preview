// The bag: pieces a buyer wants to order, kept on this device.
// Every piece is one of a kind, so there are no quantities. Pieces in the bag are not reserved:
// each one is ordered through the normal checkout, which checks and reserves it on the server.
(() => {
  const KEY = 'finds-bag';
  const MAX = 50;
  const UI = window.FINDS_UI;
  const esc = UI.esc;
  const money = n => `EGP ${Number(n).toLocaleString('en-US')}`;
  const bagIcon = '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>';

  const read = () => {
    try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string' && x.length < 100))].slice(0, MAX) : []; }
    catch { return []; }
  };
  let items = read();
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {} };

  const data = () => window.FINDS_DATA || {products: [], shops: []};
  const product = id => data().products.find(p => p.id === id);
  const shopOf = p => data().shops.find(s => s.id === p?.shop);
  const available = p => !!p && p.status === 'available' && !!shopOf(p);
  const has = id => items.includes(id);
  const ids = () => [...items];

  function changed() {
    write();
    paint(document);
    if (location.hash.split('/')[1] === 'bag') render(document.getElementById('page-content'));
  }

  // add() answers why a piece wasn't added, so the button can say so.
  function add(id) {
    const p = product(id);
    if (!available(p)) return 'unavailable';
    if (has(id)) return 'already';
    if (items.length >= MAX) return 'full';
    items.push(id); changed(); return 'added';
  }
  function remove(list) {
    const drop = new Set([].concat(list));
    const before = items.length;
    items = items.filter(id => !drop.has(id));
    if (items.length !== before) changed();
  }
  // The bag's available pieces from one shop, in the order they were added.
  const forShop = shopId => items.map(product).filter(p => available(p) && p.shop === shopId);

  // ---------- Header count and buttons ----------
  function paint(scope) {
    const count = items.length;
    document.querySelectorAll('[data-bag-count]').forEach(el => { el.textContent = count > 9 ? '9+' : String(count); el.hidden = !count; });
    document.querySelectorAll('.bag-open').forEach(a => a.setAttribute('aria-label', count ? `Bag, ${count} ${count === 1 ? 'piece' : 'pieces'}` : 'Bag'));
    scope.querySelectorAll('[data-bag-add]').forEach(b => {
      const on = has(b.dataset.bagAdd);
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('is-added', on);
      const label = b.querySelector('span');
      if (label) label.textContent = on ? 'In your bag' : 'Add to bag';
    });
  }
  const button = id => `<button type="button" class="button-secondary bag-add" data-bag-add="${esc(id)}" aria-pressed="${has(id)}">${bagIcon}<span>${has(id) ? 'In your bag' : 'Add to bag'}</span></button>`;

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-bag-add]');
    if (b) {
      const id = b.dataset.bagAdd;
      if (has(id)) { location.hash = '#/bag'; return; }
      const outcome = add(id);
      if (outcome === 'added') UI.toast('Added to your bag.');
      else if (outcome === 'unavailable') UI.toast('This piece is no longer available.', 'error');
      else if (outcome === 'full') UI.toast(`Your bag holds up to ${MAX} pieces. Order or remove some first.`, 'error');
      return;
    }
    const r = e.target.closest('[data-bag-remove]');
    if (r) { remove(r.dataset.bagRemove); UI.toast('Removed from your bag.'); }
  });
  // Another tab changed the bag.
  window.addEventListener('storage', e => { if (e.key === KEY) { items = read(); paint(document); if (location.hash.split('/')[1] === 'bag') render(document.getElementById('page-content')); } });

  // ---------- Bag page ----------
  function row(p, ok) {
    const href = `#/product/${encodeURIComponent(p.id)}`;
    const img = p.image ? `<img src="${esc(window.FINDS_PREVIEW ? window.FINDS_PREVIEW(p.image) : p.image)}" data-full="${esc(p.image)}" onerror="this.onerror=null;this.src=this.dataset.full" alt="" decoding="async" loading="lazy">` : '';
    const meta = [p.size && `Size ${esc(p.size)}`, p.condition && esc(p.condition)].filter(Boolean).join(' · ');
    return `<li class="bag-item${ok ? '' : ' is-gone'}">
      <a class="bag-photo" href="${href}" tabindex="-1" aria-hidden="true">${img}</a>
      <div class="bag-copy"><a class="bag-name" href="${href}" dir="auto">${esc(p.name)}</a>${meta ? `<p class="bag-meta">${meta}</p>` : ''}${ok ? '' : '<p class="bag-gone">No longer available</p>'}</div>
      <p class="bag-price">${money(p.price)}</p>
      <button type="button" class="bag-remove" data-bag-remove="${esc(p.id)}" aria-label="Remove ${esc(p.name)} from your bag"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg><span>Remove</span></button>
    </li>`;
  }

  function render(root) {
    if (!root) return;
    const all = items.map(id => ({id, p: product(id)}));
    const missing = all.filter(x => !x.p).map(x => x.id);
    const known = all.filter(x => x.p).map(x => x.p);
    const head = '<div class="checkout-head bag-head"><h1>Your bag</h1>';
    if (!known.length) {
      // Ids that no longer match any listed piece (deleted or hidden) are dropped quietly.
      if (missing.length && window.FINDS_DATA?.loadedAt) { items = items.filter(id => !missing.includes(id)); write(); paint(document); }
      root.innerHTML = `<section class="checkout bag-page">${head}</div><div class="state-panel bag-empty"><span class="bag-empty-icon" aria-hidden="true">${bagIcon}</span><h2>Your bag is empty</h2><p>Every piece on Finds is one of a kind. Add the ones you love, then order them shop by shop.</p><a class="order-button inline-button" href="#/items">Browse pieces</a></div></section>`;
      return;
    }
    const groups = [];
    known.forEach(p => { let g = groups.find(x => x.shopId === p.shop); if (!g) groups.push(g = {shopId: p.shop, shop: shopOf(p), pieces: []}); g.pieces.push(p); });
    const paused = window.FINDS_DATA?.orderingOpen === false;
    const ready = known.filter(available).length;
    const sections = groups.map(g => {
      const ok = g.pieces.filter(available);
      const subtotal = ok.reduce((n, p) => n + Number(p.price || 0), 0);
      const name = g.shop ? `<a class="bag-shop-name" href="#/shop/${encodeURIComponent(g.shop.id)}">${g.shop.logo ? `<img src="${esc(g.shop.logo)}" alt="" decoding="async">` : ''}<span dir="auto">${esc(g.shop.name)}</span></a>` : '<p class="bag-shop-name"><span>Shop no longer on Finds</span></p>';
      const action = !ok.length ? ''
        : paused ? '<button class="order-button" type="button" disabled>Ordering opens soon</button>'
        : `<a class="order-button" href="#/checkout/${encodeURIComponent(g.shopId)}">${ok.length > 1 ? `Order these ${ok.length} pieces` : 'Order this piece'}</a>`;
      return `<section class="bag-shop" aria-label="${esc(g.shop?.name || 'Shop')}">
        <header class="bag-shop-head">${name}<span class="bag-shop-count">${g.pieces.length} ${g.pieces.length === 1 ? 'piece' : 'pieces'}</span></header>
        <ul class="bag-list">${g.pieces.map(p => row(p, available(p))).join('')}</ul>
        <div class="bag-shop-foot">
          ${g.shop && window.FINDS_DELIVERY ? `<div class="bag-info">${window.FINDS_DELIVERY(g.shop)}</div>` : ''}
          ${ok.length ? `<div class="bag-checkout"><dl class="summary-lines"><div><dt>${ok.length === 1 ? '1 piece' : `${ok.length} pieces`}</dt><dd>${money(subtotal)}</dd></div><div><dt>Delivery</dt><dd>Set by the seller</dd></div><div class="summary-total"><dt>Paid to the seller</dt><dd>${money(subtotal)} + delivery</dd></div></dl>${action}</div>` : ''}
        </div>
      </section>`;
    }).join('');
    const note = groups.length > 1 ? 'Each shop delivers and takes payment on its own, so you order from one shop at a time.' : 'Pieces in your bag aren’t reserved. Each one is reserved for you when you order it.';
    root.innerHTML = `<section class="checkout bag-page">${head}<p>${ready === 1 ? '1 piece' : `${ready} pieces`} ready to order${groups.length > 1 ? ` from ${groups.length} shops` : ''}. ${note}</p>${paused ? '<p class="bag-paused">Finds is in early preview, so orders aren’t being taken yet. Your bag stays here until ordering opens.</p>' : ''}</div><div class="bag-groups">${sections}</div></section>`;
  }

  paint(document);
  window.FINDS_CART = {add, remove, has, ids, forShop, button, paint, render, icon: bagIcon, count: () => items.length};
})();
