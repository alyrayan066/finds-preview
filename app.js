(() => {
  'use strict';

  const data = window.FINDS_DATA;
  const UI = window.FINDS_UI;
  const root = document.getElementById('page-content');
  const menu = document.getElementById('site-menu');
  const scrim = document.getElementById('menu-scrim');
  const menuToggle = document.getElementById('menu-toggle');
  const drawerClose = document.getElementById('drawer-close');
  const desktopNav = window.matchMedia('(min-width: 981px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const tickerPhrases = ['CONSIDER YOURSELF A GOOD FINDER', 'STYLE YOU CAN’T GOOGLE', 'TOO GOOD TO BE MASS-PRODUCED', 'GRANDPA’S CLOSET, BUT COOLER', 'THE GOOD STUFF, EDITED', 'WE SCROLL SO YOU DON’T HAVE TO'];
  const TICKER_SPEED = 18;
  const money = value => `EGP ${Number(value).toLocaleString('en-US')}`;
  const escapeHTML = UI.esc;
  const slug = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const shopFor = id => data.shops.find(shop => shop.id === id);
  const productsFor = id => data.products.filter(product => product.shop === id);
  const isSold = product => product.status !== 'available';
  const availableFirst = (a, b) => Number(isSold(a)) - Number(isSold(b));
  const shareIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
  const pieces = count => `${count} ${count === 1 ? 'piece' : 'pieces'}`;
  const dayRange = value => String(value ?? '').replace(/\s*-\s*/g, '–');
  const instagramHandle = shop => shop.instagram && shop.instagram !== 'seller_username' ? shop.instagram.replace(/^@/, '') : '';
  const stylePath = style => `#/style/${encodeURIComponent(slug(style))}`;
  const itemPath = item => `#/item/${encodeURIComponent(slug(item))}`;
  const browsePath = (style = '', item = '') => style && item
    ? `#/browse/${encodeURIComponent(slug(style))}/${encodeURIComponent(slug(item))}`
    : style ? stylePath(style) : item ? itemPath(item) : '#/items';
  const vtName = id => `p-${String(id).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const arrowIcon = (direction = 'up-right') => {
    const path = { left: 'M19 12H5m0 0 7-7m-7 7 7 7', right: 'M5 12h14m0 0-7-7m7 7-7 7' }[direction] || 'M7 17 17 7M8 7h9v9';
    return `<svg class="arrow-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
  };
  const searchIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

  function image(src, alt, className = '', eager = false, small = false) {
    if (!src) return '';
    const preview = small ? window.FINDS_PREVIEW(src) : src;
    const fallback = preview !== src ? ` data-full="${escapeHTML(src)}" onerror="this.onerror=null;this.src=this.dataset.full"` : '';
    return `<img class="${className}" src="${escapeHTML(preview)}?v=refined-20261122" alt="${escapeHTML(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"${fallback}>`;
  }

  function priceTag(product) {
    return `<span class="tag" aria-hidden="true"><b>${money(product.price)}</b>${product.size ? `<small>Size ${escapeHTML(product.size)}</small>` : ''}</span>`;
  }

  // Delivery, returns and payment: one list on shop and piece pages, each group with an icon and a label.
  const infoIcons = {
    delivery: '<path d="M2 6.5h11v9.5H2z"/><path d="M13 10h4.5l3.5 3.5V16h-8"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    returns: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    payment: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19"/><path d="M6 15h3"/>',
  };
  const infoGroup = (kind, label, body) => `<section class="info-group"><h2 class="info-label"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${infoIcons[kind]}</svg>${label}</h2><div class="info-body">${body}</div></section>`;
  function deliveryList(shop) {
    const rows = (shop.deliveryTimes || []).filter(row => row && row.city && row.days).map(row => [escapeHTML(row.city), `${escapeHTML(dayRange(row.days))} days`]);
    if (shop.otherCitiesDays) rows.push(['Other cities', `${escapeHTML(dayRange(shop.otherCitiesDays))} days`]);
    const ways = [shop.acceptsCod !== false && 'Cash on delivery', shop.acceptsInstapay && 'InstaPay'].filter(Boolean);
    const groups = [];
    if (rows.length) groups.push(infoGroup('delivery', 'Delivery', `<dl class="info-list">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`));
    // Returns are only shown as accepted when the seller said so; no answer reads as not accepted.
    groups.push(infoGroup('returns', 'Returns', `<p class="info-value">${shop.acceptsReturns === true ? 'Accepted' : 'Not accepted'}</p>`));
    if (ways.length) groups.push(infoGroup('payment', 'Payment', `<p class="info-value">${ways.map(w => `<span>${w}</span>`).join(' · ')}</p>`));
    if (!groups.length) return '';
    return `<div class="info-block">${groups.join('')}${rows.length ? '<p class="info-note info-foot">Estimates from the seller, after payment.</p>' : ''}</div>`;
  }
  window.FINDS_DELIVERY = deliveryList;
  const mark = (shopId, small = true) => window.FINDS_REVIEWS ? window.FINDS_REVIEWS.verifiedMark(shopId, small) : '';


  function productCard(product) {
    const shop = shopFor(product.shop);
    const sold = isSold(product);
    const href = `#/product/${encodeURIComponent(product.id)}`;
    const alternate = product.alternateImage ? image(product.alternateImage, product.name, 'product-image product-image-alt', false, true) : '';
    return `<article class="product-card${sold ? ' is-sold' : ''}" style="--vt:${vtName(product.id)}" data-id="${escapeHTML(product.id)}">
      <a class="product-image-link" href="${href}" tabindex="-1" aria-hidden="true">
        ${image(product.image, product.name, 'product-image product-image-primary', false, true)}${alternate}
        ${priceTag(product)}
        ${product.style ? `<span class="product-style">${escapeHTML(product.style)}</span>` : ''}
        ${sold ? '<span class="sold-stamp">Sold</span>' : ''}
      </a>
      ${window.FINDS_SAVED ? window.FINDS_SAVED.saveButton(product.id, product.name) : ''}
      <div class="product-card-copy">
        <a class="product-name" href="${href}">${escapeHTML(product.name)}<span class="visually-hidden">, ${money(product.price)}${product.size ? `, size ${escapeHTML(product.size)}` : ''}${sold ? ', sold' : ''}</span></a>
        ${shop ? `<a class="product-shop" href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}${mark(shop.id)}</a>` : ''}
      </div>
    </article>`;
  }

  function shopCard(shop) {
    const all = productsFor(shop.id);
    const available = all.filter(product => !isSold(product)).length;
    const label = available ? `${available} available now` : all.length ? 'Nothing available right now' : 'New shop';
    return `<article class="shop-card">
      <a class="shop-cover-link" href="#/shop/${encodeURIComponent(shop.id)}" tabindex="-1" aria-hidden="true">
        ${image(shop.cover, '', 'shop-cover')}
        <span class="cover-label${available ? ' has-stock' : ''}">${label}</span>
      </a>
      <div class="shop-card-body">
        ${image(shop.logo, '', 'shop-avatar') || '<span></span>'}
        <div class="shop-summary"><a class="shop-name" href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}${mark(shop.id)}</a>${shop.description ? `<p dir="auto">${escapeHTML(shop.description)}</p>` : ''}</div>
        <span class="shop-count" aria-label="${pieces(all.length)}"><b>${all.length}</b><small>${all.length === 1 ? 'piece' : 'pieces'}</small></span>
      </div>
    </article>`;
  }

  // ---------- Home ----------
  const hanger = '<svg class="hanger" viewBox="0 0 100 50" aria-hidden="true"><path d="M50 22c0-4 7-4 7-10a7 7 0 0 0-14 0"/><path d="M50 22 4 46h92z"/></svg>';
  function railPiece(product, index) {
    return `<a class="rail-piece" href="#/product/${encodeURIComponent(product.id)}" style="--i:${index}" data-id="${escapeHTML(product.id)}">${hanger}
      <span class="rail-frame">${image(product.image, '', 'rail-image', index < 3, true)}</span>${priceTag(product)}
      <span class="rail-label">${escapeHTML(product.name)}<small>${escapeHTML(shopFor(product.shop)?.name || '')}${mark(product.shop)}</small></span></a>`;
  }

  // How many shops are on Finds, on a small 7-segment display that counts up once.
  const SEGMENTS = {a: '8,6 13,1 43,1 48,6 43,11 13,11', b: '50,8 55,13 55,43 50,48 45,43 45,13', c: '50,52 55,57 55,87 50,92 45,87 45,57', d: '8,94 13,89 43,89 48,94 43,99 13,99', e: '6,52 11,57 11,87 6,92 1,87 1,57', f: '6,8 11,13 11,43 6,48 1,43 1,13', g: '8,50 13,45 43,45 48,50 43,55 13,55'};
  const DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  const segDigit = () => `<svg class="seg-digit" viewBox="0 0 56 100" aria-hidden="true" focusable="false">${Object.entries(SEGMENTS).map(([k, pts]) => `<polygon data-seg="${k}" points="${pts}"/>`).join('')}</svg>`;
  function showDigits(display, n) {
    const text = String(n).padStart(display.children.length, ' ');
    [...display.children].forEach((digit, i) => {
      const lit = text[i] === ' ' ? '' : DIGITS[Number(text[i])];
      digit.querySelectorAll('polygon').forEach(seg => seg.classList.toggle('is-on', lit.includes(seg.dataset.seg)));
    });
  }
  function sellerCounter(count) {
    if (!count) return '';
    const width = String(count).length;  // one digit until there are 10 sellers
    const label = count === 1 ? 'seller on Finds' : 'sellers on Finds';
    return `<a class="seller-count" href="#/shops" aria-label="${count} ${count === 1 ? 'seller' : 'sellers'} on Finds. Meet the shops"><span class="seg-display" data-count="${count}">${segDigit().repeat(width)}</span><span class="seller-count-label" aria-hidden="true">${label}</span></a>`;
  }
  function bindSellerCounter() {
    const display = root.querySelector('.seg-display');
    if (!display) return;
    const target = Number(display.dataset.count);
    if (reducedMotion.matches) { showDigits(display, target); return; }
    const steps = Math.min(target, 12);
    let step = 0;
    showDigits(display, 0);
    const tick = () => {
      if (!display.isConnected) return;
      step += 1;
      showDigits(display, Math.round(target * step / steps));
      if (step < steps) setTimeout(tick, 70 + step * 12); else display.classList.add('is-settled');
    };
    setTimeout(tick, 450);
  }

  function homePage() {
    const available = data.products.filter(product => !isSold(product));
    const rail = available.slice(0, 7);
    const railMarkup = rail.length
      ? `<div class="rail-track">${rail.map(railPiece).join('')}${available.length > rail.length ? `<a class="rail-more" href="#/items">See all ${available.length}<small>available pieces</small></a>` : ''}</div>`
      : '<p class="rail-empty">The rail is empty right now. New pieces are added as sellers list them.</p>';
    const styles = data.styles.map(style => [style, available.filter(p => p.style === style).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
    const types = data.productTypes.map(item => [item, available.filter(p => p.itemType === item).length]).filter(([, n]) => n);
    const shopsWithStock = [...data.shops].sort((a, b) => productsFor(b.id).filter(p => !isSold(p)).length - productsFor(a.id).filter(p => !isSold(p)).length);
    return `<section class="home-hero" aria-labelledby="home-title">
      <div class="hero-copy">
        <div class="hero-head"><h1 id="home-title" class="hero-tagline"><span>Your style.</span><span class="hero-line-2">All in one place.</span></h1>${sellerCounter(data.shops.length)}</div>
        <div class="hero-aside"><p>Find pieces that feel like you.</p>
          <div class="hero-actions"><a class="order-button" href="#/items">Shop all pieces</a><a class="button-secondary" href="#/shops">Meet the shops</a></div></div>
      </div>
      <div class="rail"><div class="rail-bar" aria-hidden="true"></div>${railMarkup}</div>
    </section>
    ${available.length ? `<section class="content-section" aria-labelledby="available-title">
      <div class="section-heading"><div><h2 id="available-title">Available now</h2><p>${pieces(available.length)} waiting for the right person.</p></div><a class="text-link" href="#/items">Shop all <b aria-hidden="true">${arrowIcon()}</b></a></div>
      <div class="product-grid is-featured">${available.slice(0, 9).map(productCard).join('')}</div>
    </section>` : ''}
    ${styles.length || types.length ? `<section class="content-section browse-section" aria-labelledby="browse-title">
      <div class="section-heading"><div><h2 id="browse-title">${styles.length ? 'Browse by style' : 'Browse by piece'}</h2><p>Only what’s available right now.</p></div></div>
      ${styles.length ? `<div class="style-cards">${styles.map(([style, n]) => { const peek = available.find(p => p.style === style); return `<a class="style-card" href="${stylePath(style)}">${peek ? image(peek.image, '', 'style-card-photo', false, true) : '<span class="style-card-photo" aria-hidden="true"></span>'}<span class="style-card-text"><b>${escapeHTML(style)}</b><small>${pieces(n)}</small></span></a>`; }).join('')}</div>` : ''}
      ${types.length ? `<div class="piece-types"><span>${styles.length ? 'Or by piece' : 'Pick a piece type'}</span>${types.map(([item, n]) => `<a class="style-chip" href="${itemPath(item)}">${escapeHTML(item)} <span>${n}</span></a>`).join('')}</div>` : ''}
    </section>` : ''}
    ${data.shops.length ? `<section class="content-section" aria-labelledby="shops-title">
      <div class="section-heading"><div><h2 id="shops-title">Meet the shops</h2><p>Small sellers, each with their own eye.</p></div><a class="text-link" href="#/shops">All shops <b aria-hidden="true">${arrowIcon()}</b></a></div>
      <div class="shop-features">${shopsWithStock.slice(0, 3).map(shopFeature).join('')}</div>
    </section>` : ''}
    <section class="content-section about-finds" aria-labelledby="about-title">
      <div class="section-heading"><div><h2 id="about-title">What is Finds?</h2>
        <p>Finds is a curated marketplace bringing together independent Egyptian brands and sellers in one place.</p>
        <p>Discover distinctive pieces, explore unique collections, and find something that feels like you.</p>
        <p>Every shop is carefully selected and invited by Finds. Starting in Alexandria, we’re building a community of independent sellers across Egypt.</p></div></div>
    </section>`;
  }

  function shopFeature(shop) {
    const all = productsFor(shop.id);
    const available = all.filter(p => !isSold(p));
    const href = `#/shop/${encodeURIComponent(shop.id)}`;
    return `<article class="shop-feature">
      <a class="shop-feature-cover" href="${href}" tabindex="-1" aria-hidden="true">${image(shop.cover, '', 'shop-cover')}</a>
      <div class="shop-feature-body">
        <div class="shop-feature-name">${image(shop.logo, '', '')}<h3><a href="${href}">${escapeHTML(shop.name)}</a>${mark(shop.id)}</h3></div>
        ${shop.description ? `<p dir="auto">${escapeHTML(shop.description)}</p>` : ''}
        ${available.length ? `<div class="shop-feature-pieces">${available.slice(0, 4).map(p => `<a href="#/product/${encodeURIComponent(p.id)}" aria-label="${escapeHTML(p.name)}, ${money(p.price)}">${image(p.image, '', '', false, true)}</a>`).join('')}</div>` : ''}
        <p class="shop-feature-meta">${available.length ? `${available.length} available` : all.length ? 'Nothing available right now' : 'No pieces yet'}</p>
        <a class="text-link" href="${href}">Visit the shop <b aria-hidden="true">${arrowIcon()}</b></a>
      </div>
    </article>`;
  }

  // ---------- Explore: all pieces, styles, item types, search ----------
  const explore = { q: '', size: '', sort: 'available', availableOnly: false };
  const sizeKey = size => String(size || '').trim().toUpperCase();
  const SIZES = window.FINDS_CONFIG?.sizes || [];
  const SIZE_KEYS = SIZES.map(sizeKey);
  const sizeLabel = key => SIZES[SIZE_KEYS.indexOf(key)] || key;
  const sorters = {
    available: (a, b) => availableFirst(a, b),
    'price-asc': (a, b) => availableFirst(a, b) || a.price - b.price,
    'price-desc': (a, b) => availableFirst(a, b) || b.price - a.price,
    name: (a, b) => a.name.localeCompare(b.name)
  };
  const matches = (product, q) => {
    if (!q) return true;
    const shop = shopFor(product.shop);
    const hay = [product.name, product.style, product.itemType, product.size, product.condition, product.description, shop?.name].join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(word => hay.includes(word));
  };
  function exploreResults(style, item) {
    const base = data.products.filter(p => (!style || p.style === style) && (!item || p.itemType === item));
    const list = base.filter(p => matches(p, explore.q) && (!explore.size || sizeKey(p.size) === explore.size) && (!explore.availableOnly || !isSold(p)))
      .sort(sorters[explore.sort] || sorters.available);
    return { base, list };
  }
  function resultMarkup(list, style, item) {
    if (list.length) return `<div class="product-grid">${list.map(productCard).join('')}</div>`;
    const narrowed = explore.q || explore.size || explore.availableOnly;
    const copy = narrowed ? 'Nothing matches those filters. Clear one to see more.'
      : style && item ? `Nothing in ${style} ${item.toLowerCase()} right now. Remove one filter to see more.`
      : 'Nothing here right now. New pieces are added as sellers list them.';
    return `<div class="empty-state" role="status"><svg class="empty-mark" viewBox="0 0 100 50" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M50 22c0-4 7-4 7-10a7 7 0 0 0-14 0"/><path d="M50 22 4 46h92z"/></svg><h2>An empty hanger</h2><p>${escapeHTML(copy)}</p>${narrowed ? '<button type="button" class="button-secondary" data-clear-filters>Clear filters</button>' : '<a class="text-link" href="#/items">See all pieces</a>'}</div>`;
  }
  function filteredProductsPage(style = '', item = '') {
    const { base, list } = exploreResults(style, item);
    // Standard sizes in their usual order (XS to XXL, One Size), then any older free-text size.
    const order = SIZE_KEYS.filter(k => k !== 'NOT SPECIFIED');
    const rank = k => order.includes(k) ? order.indexOf(k) : order.length;
    const sizes = [...new Set(base.map(p => sizeKey(p.size)).filter(Boolean))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'en', { numeric: true }));
    if (explore.size && !sizes.includes(explore.size)) explore.size = '';
    const heading = explore.q && !style && !item ? `“${explore.q}”` : style && item ? `${style} ${item.toLowerCase()}` : style || item || 'All pieces';
    const description = style && item ? `${item} in the ${style} style, from every shop.`
      : style ? `Pieces in the ${style} style, from every shop.`
      : item ? `${item} from every shop.`
      : explore.q ? 'Search results from every shop.' : '';
    const resets = `${style ? `<a class="filter-chip" href="${browsePath('', item)}" aria-label="Remove style filter ${escapeHTML(style)}">${escapeHTML(style)}<span aria-hidden="true">×</span></a>` : ''}${item ? `<a class="filter-chip" href="${browsePath(style, '')}" aria-label="Remove item filter ${escapeHTML(item)}">${escapeHTML(item)}<span aria-hidden="true">×</span></a>` : ''}`;
    const select = (id, label, value, options) => `<label class="select-pill${value ? ' is-set' : ''}"><span class="visually-hidden">${label}</span><select id="${id}">${options}</select></label>`;
    return `<section class="explore-head"><div class="page-intro"><h1>${escapeHTML(heading)}</h1>${description ? `<p>${escapeHTML(description)}</p>` : ''}${resets ? `<div class="filter-reset-row" aria-label="Active filters">${resets}</div>` : ''}</div><p class="explore-count" id="explore-count" role="status">${countLine(list, base)}</p></section>
      <div class="explore-tools">
        <div class="explore-row">
          <label class="explore-search">${searchIcon}<span class="visually-hidden">Search these pieces</span><input id="explore-q" type="search" value="${escapeHTML(explore.q)}" placeholder="Search by name, shop, style…" autocomplete="off"></label>
          ${select('explore-style', 'Style', style, `<option value="">Any style</option>${data.styles.map(s => `<option value="${escapeHTML(s)}"${s === style ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('')}`)}
          ${select('explore-item', 'Piece', item, `<option value="">Any piece</option>${data.productTypes.map(s => `<option value="${escapeHTML(s)}"${s === item ? ' selected' : ''}>${escapeHTML(s)}</option>`).join('')}`)}
          ${sizes.length ? select('explore-size', 'Size', explore.size, `<option value="">Any size</option>${sizes.map(s => `<option value="${escapeHTML(s)}"${s === explore.size ? ' selected' : ''}>Size ${escapeHTML(sizeLabel(s))}</option>`).join('')}`) : ''}
          ${select('explore-sort', 'Sort', '', [['available', 'Available first'], ['price-asc', 'Price, low to high'], ['price-desc', 'Price, high to low'], ['name', 'Name, A to Z']].map(([k, v]) => `<option value="${k}"${k === explore.sort ? ' selected' : ''}>${v}</option>`).join(''))}
          <label class="toggle-pill"><input type="checkbox" id="explore-available"${explore.availableOnly ? ' checked' : ''}>Available only</label>
        </div>
      </div>
      <div id="explore-results">${resultMarkup(list, style, item)}</div>`;
  }
  function countLine(list, base) {
    const available = list.filter(p => !isSold(p)).length;
    return list.length === base.length ? `<b>${pieces(list.length)}</b>, ${available} available` : `<b>${list.length}</b> of ${pieces(base.length)}, ${available} available`;
  }
  function bindExplore(style, item) {
    const results = root.querySelector('#explore-results');
    if (!results) return;
    const refresh = () => {
      const { base, list } = exploreResults(style, item);
      results.classList.add('is-morphing');
      UI.transition(() => {
        results.innerHTML = resultMarkup(list, style, item);
        root.querySelector('#explore-count').innerHTML = countLine(list, base);
        markLoaded(results);
      }, () => results.classList.remove('is-morphing'));
    };
    const q = root.querySelector('#explore-q');
    let timer;
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { explore.q = q.value.trim(); refresh(); }, 140); });
    const go = () => { location.hash = browsePath(root.querySelector('#explore-style').value, root.querySelector('#explore-item').value); };
    root.querySelector('#explore-style').onchange = go;
    root.querySelector('#explore-item').onchange = go;
    const size = root.querySelector('#explore-size');
    if (size) size.onchange = () => { explore.size = size.value; size.parentElement.classList.toggle('is-set', !!size.value); refresh(); };
    root.querySelector('#explore-sort').onchange = e => { explore.sort = e.target.value; refresh(); };
    root.querySelector('#explore-available').onchange = e => { explore.availableOnly = e.target.checked; refresh(); };
    results.addEventListener('click', e => {
      if (!e.target.closest('[data-clear-filters]')) return;
      Object.assign(explore, { q: '', size: '', availableOnly: false });
      q.value = ''; root.querySelector('#explore-available').checked = false;
      if (size) { size.value = ''; size.parentElement.classList.remove('is-set'); }
      refresh();
    });
  }

  function stylePage(styleSlug) {
    const style = data.styles.find(item => slug(item) === styleSlug);
    return style ? filteredProductsPage(style) : notFound();
  }
  function itemPage(itemSlug) {
    const item = data.productTypes.find(type => slug(type) === itemSlug);
    return item ? filteredProductsPage('', item) : notFound();
  }
  function combinedPage(styleSlug, itemSlug) {
    const style = data.styles.find(value => slug(value) === styleSlug);
    const item = data.productTypes.find(value => slug(value) === itemSlug);
    return style && item ? filteredProductsPage(style, item) : notFound();
  }

  // ---------- Shops ----------
  function shopsPage() {
    return `<section class="page-intro"><h1>Meet the shops</h1></section>
      ${data.shops.length ? `<div class="shop-grid shop-grid-page">${data.shops.map(shopCard).join('')}</div>` : '<div class="empty-state"><h2>No shops yet</h2><p>The first sellers are being invited.</p></div>'}`;
  }

  function shopPage(id, own = null) {
    const shop = own ? own.shop : shopFor(id);
    if (!shop) return notFound();
    const products = (own ? own.products : productsFor(id)).sort(availableFirst);
    const available = products.filter(product => !isSold(product)).length;
    const handle = instagramHandle(shop);
    const types = [...new Set(products.map(p => p.itemType).filter(Boolean))];
    return `<section class="storefront">
      <div class="store-cover-wrap">${image(shop.cover, '', 'store-cover', true)}</div>
      <div class="store-heading">${image(shop.logo, '', 'store-logo') || '<span></span>'}<div class="store-identity"><p class="eyebrow">Independent seller</p><h1>${escapeHTML(shop.name)}${mark(shop.id, false)}</h1>${shop.description ? `<p class="store-description">${escapeHTML(shop.description)}</p>` : ''}
        <ul class="store-stats"><li><b>${available}</b> available</li>${window.FINDS_REVIEWS ? window.FINDS_REVIEWS.trustList(shop.id) : ''}${window.FINDS_SAVED ? `<li class="store-share">${window.FINDS_SAVED.followButton(shop.id, shop.name)}</li>` : ''}<li class="store-share"><button type="button" class="share-button" data-share>${shareIcon}Share shop</button></li></ul></div></div>
      <div class="store-body">
        <div>
          <div class="store-products-head"><h2>The collection <span>(${products.length})</span></h2>${types.length > 1 ? `<div class="store-filter" role="group" aria-label="Filter this shop’s pieces"><button type="button" class="chip" data-type="" aria-pressed="true">All</button>${types.map(t => `<button type="button" class="chip" data-type="${escapeHTML(t)}" aria-pressed="false">${escapeHTML(t)} <span>${products.filter(p => p.itemType === t).length}</span></button>`).join('')}</div>` : ''}</div>
          ${products.length ? `<div class="product-grid" id="store-grid" style="--cols:3">${products.map(productCard).join('')}</div>` : `<div class="empty-state" role="status"><h2>Nothing listed yet</h2><p>${escapeHTML(shop.name)} hasn’t added any pieces. Browse other shops in the meantime.</p><a class="text-link" href="#/items">See all pieces</a></div>`}
        </div>
        <aside class="store-side">${window.FINDS_REVIEWS ? window.FINDS_REVIEWS.verifiedNote(shop.id) : ''}${deliveryList(shop)}</aside>
      </div>
      ${window.FINDS_REVIEWS ? window.FINDS_REVIEWS.reviewsSection() : ''}
      ${handle ? `<footer class="store-footer"><p>For contact and issues: <a href="https://www.instagram.com/${encodeURIComponent(handle)}" target="_blank" rel="noopener noreferrer">@${escapeHTML(handle)}</a></p></footer>` : ''}
    </section>`;
  }
  function bindStoreFilter(id, own = null) {
    const chips = [...root.querySelectorAll('.store-filter [data-type]')];
    const grid = root.querySelector('#store-grid');
    if (!chips.length || !grid) return;
    const products = (own ? own.products : productsFor(id)).sort(availableFirst);
    chips.forEach(chip => chip.onclick = () => {
      chips.forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
      const t = chip.dataset.type;
      grid.classList.add('is-morphing');
      UI.transition(() => { grid.innerHTML = products.filter(p => !t || p.itemType === t).map(productCard).join(''); markLoaded(grid); }, () => grid.classList.remove('is-morphing'));
    });
  }

  // ---------- Product ----------
  function productPage(id) {
    const product = data.products.find(item => item.id === id);
    if (!product) return notFound();
    const shop = shopFor(product.shop);
    const sold = isSold(product);
    const orderHref = `#/order/${encodeURIComponent(product.id)}`;
    const paused = !sold && data.orderingOpen === false;
    const order = sold
      ? '<button class="order-button" type="button" disabled>Sold</button><p class="order-note">This piece found its home. Each find is one of a kind, so it won’t be restocked.</p>'
      : paused
      ? '<button class="order-button" type="button" disabled>Ordering opens soon</button><p class="order-note">Finds is in early preview, so orders aren’t being taken yet. Save this piece or follow the shop to come back to it.</p>'
      : `<a class="order-button" href="${orderHref}">Order this piece</a><p class="order-note">Nothing is charged here. You pay the seller directly; they contact you to arrange payment and delivery.</p>`;
    const photos = (product.photos && product.photos.length ? product.photos : [product.image, product.alternateImage]).filter(Boolean);
    const many = photos.length > 1;
    const slides = photos.map((src, index) => `<div class="detail-slide" data-index="${index}">${image(src, index ? `${product.name}, photo ${index + 1}` : product.name, index ? 'detail-slide-image' : 'detail-image', index === 0)}</div>`).join('');
    const thumbs = many
      ? `<div class="detail-thumbs" role="group" aria-label="Photos">${photos.map((src, index) => `<button type="button" class="detail-thumb${index ? '' : ' is-active'}" data-photo="${escapeHTML(src)}" data-index="${index}" aria-pressed="${index ? 'false' : 'true'}" aria-label="Show photo ${index + 1} of ${photos.length}">${image(src, '', 'detail-thumb-image', false, true).replace(' loading="lazy"', '')}</button>`).join('')}</div>`
      : '';
    const more = shop ? productsFor(shop.id).filter(item => item.id !== product.id && !isSold(item)).slice(0, 4) : [];
    return `${shop ? `<a class="back-link" href="#/shop/${encodeURIComponent(shop.id)}">${arrowIcon('left')} <span dir="auto">${escapeHTML(shop.name)}</span></a>` : ''}
      <section class="product-detail">
        <div class="detail-gallery${many ? '' : ' is-single'}">
          <div class="detail-image-wrap" style="view-transition-name:${vtName(product.id)}">
            <div class="detail-track" tabindex="0" aria-label="Photos of ${escapeHTML(product.name)}${many ? '. Use the arrow keys to see more.' : ''}">${slides}</div>
            ${many ? `<button type="button" class="detail-nav is-prev" aria-label="Previous photo" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button><button type="button" class="detail-nav is-next" aria-label="Next photo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button><span class="detail-counter" aria-hidden="true">1 / ${photos.length}</span>` : ''}
            ${sold ? '<span class="sold-stamp detail-sold">Sold</span>' : ''}
          </div>${thumbs}
        </div>
        <div class="detail-copy">${shop ? `<a class="detail-shop" href="#/shop/${encodeURIComponent(shop.id)}">${image(shop.logo, '', '')}${escapeHTML(shop.name)}${mark(shop.id)}</a>` : ''}<h1>${escapeHTML(product.name)}</h1>
          <div class="detail-price-row"><p class="detail-price">${money(product.price)}</p>${sold ? '<div class="status-pill status-sold"><span></span>Sold</div>' : ''}</div>
          ${product.description ? `<p class="detail-description">${escapeHTML(product.description)}</p>` : ''}
          <dl class="product-facts">${product.size ? `<div><dt>Size</dt><dd>${escapeHTML(product.size)}</dd></div>` : ''}${product.condition ? `<div><dt>Condition</dt><dd>${escapeHTML(product.condition)}</dd></div>` : ''}${product.itemType ? `<div><dt>Piece</dt><dd><a href="${itemPath(product.itemType)}">${escapeHTML(product.itemType)}&nbsp;${arrowIcon()}</a></dd></div>` : ''}</dl>
          <div class="order-area" id="order-area">${order}${sold || !window.FINDS_CART ? '' : window.FINDS_CART.button(product.id)}</div>
          <div class="detail-actions">${window.FINDS_SAVED ? window.FINDS_SAVED.saveButton(product.id, product.name, true) : ''}<button type="button" class="share-button" data-share>${shareIcon}Share this piece</button></div>
          ${shop ? deliveryList(shop) : ''}
        </div>
      </section>
      ${more.length ? `<section class="content-section more-from" aria-labelledby="more-title"><div class="section-heading"><div><h2 id="more-title">More from <span dir="auto">${escapeHTML(shop.name)}</span></h2></div><a class="text-link" href="#/shop/${encodeURIComponent(shop.id)}">Visit the shop <b aria-hidden="true">${arrowIcon()}</b></a></div><div class="product-grid">${more.map(productCard).join('')}</div></section>` : ''}
      ${sold || paused ? '' : `<div class="sticky-order" id="sticky-order" aria-hidden="true"><div class="sticky-order-copy"><span>${escapeHTML(product.name)}</span><b>${money(product.price)}</b></div><a class="order-button" href="${orderHref}" tabindex="-1">Order</a></div>`}`;
  }

  function bindGallery() {
    const track = root.querySelector('.detail-track');
    if (!track) return;
    const slides = [...track.querySelectorAll('.detail-slide')];
    const thumbs = [...root.querySelectorAll('.detail-thumb')];
    const prev = root.querySelector('.detail-nav.is-prev'), next = root.querySelector('.detail-nav.is-next');
    const counter = root.querySelector('.detail-counter');
    let current = 0;
    const show = (index, smooth = true) => {
      index = Math.max(0, Math.min(slides.length - 1, index));
      track.scrollTo({ left: slides[index].offsetLeft, behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto' });
    };
    const mark = index => {
      if (index === current) return;
      current = index;
      thumbs.forEach((thumb, i) => { thumb.classList.toggle('is-active', i === index); thumb.setAttribute('aria-pressed', String(i === index)); });
      if (prev) { prev.disabled = index === 0; next.disabled = index === slides.length - 1; }
      if (counter) counter.textContent = `${index + 1} / ${slides.length}`;
      slides.forEach(s => s.classList.remove('is-zoomed'));
    };
    track.addEventListener('scroll', () => { mark(Math.round(track.scrollLeft / Math.max(1, track.clientWidth))); }, { passive: true });
    thumbs.forEach(thumb => thumb.addEventListener('click', () => show(Number(thumb.dataset.index))));
    if (prev) { prev.onclick = () => show(current - 1); next.onclick = () => show(current + 1); }
    track.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); show(current + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); show(current - 1); }
    });
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      slides.forEach(slide => {
        const img = slide.querySelector('img');
        slide.addEventListener('click', () => slide.classList.toggle('is-zoomed'));
        slide.addEventListener('pointermove', e => {
          const r = slide.getBoundingClientRect();
          img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
        });
        slide.addEventListener('pointerleave', () => slide.classList.remove('is-zoomed'));
      });
    }
  }

  function policyPage() {
    const sections = [
      ['Shipping', 'The seller ships your order. Delivery times are estimates and start after payment; confirm the delivery area and any fee with the seller.'],
      ['Payment', 'Payment is collected directly by the seller. Finds does not process payments or provide checkout.'],
      ['Cancelling', 'Orders are confirmed as soon as you place them. You can cancel from the tracking page until the order is in transit. Once it has shipped it can’t be cancelled, but you can report a problem.'],
      ['Buyer protection', 'When the seller marks your order delivered you have 3 days to confirm you received it or report a problem. If you report a problem, the seller is told straight away and you sort it out together: the seller can take the piece back, or you can withdraw the report once it’s resolved. If you do nothing, the order completes automatically.'],
      ['Your data and complaints', `We share your name, phone and address with the seller only to deliver your order. The Finds admin can see order history. For complaints or questions about your data, contact ${data.policyEmail || '[YOUR CONTACT DETAILS]'}.`]
    ];
    return `<div class="policy-layout"><section class="page-intro"><h1>How Finds works</h1><p>Clear and simple rules for ordering from an independent seller.</p></section>
      <div class="policy-grid">${sections.map(([title, body]) => `<article class="policy-card"><h2>${escapeHTML(title)}</h2><p>${escapeHTML(body)}</p></article>`).join('')}</div>
      <p class="policy-more"><a class="text-link" href="#/legal/buyers">Buyer policies</a> · <a class="text-link" href="#/legal/privacy">Privacy policy</a> · <a class="text-link" href="#/legal/terms">Terms of use</a> <span class="legal-draft-tag">Drafts</span></p></div>`;
  }

  const FINDS_INSTAGRAM = 'https://www.instagram.com/finds.egypt/';
  function forSellersPage() {
    const reasons = [
      ['A shop that looks the part', 'Your own storefront on Finds, with all your pieces initially added by us.'],
      ['Buyers who came looking', 'People open Finds to discover pieces they can’t find anywhere else. Orders reach you with the buyer’s details, and tracking and delivery confirmation are built in.'],
      ['You stay in charge of the money', 'Buyers pay you directly. No monthly fee: Finds takes 10% only on completed orders, and your first 14 days are commission-free.']
    ];
    const steps = [
      'Send us a DM',
      'We get to know your shop',
      'You get an invite'
    ];
    return `<div class="sell-page">
      <section class="page-intro sell-intro"><p class="eyebrow">For sellers</p><h1>Your pieces deserve a better shop window.</h1>
        <p>Finds is a curated marketplace for independent Egyptian fashion sellers, starting in Alexandria. We carefully select shops with pieces worth finding, and give them one beautiful place to sell.</p>
        <a class="order-button inline-button" href="${FINDS_INSTAGRAM}" target="_blank" rel="noopener noreferrer" data-sell-instagram>Become a seller<span class="visually-hidden"> (opens Instagram in a new tab)</span></a></section>
      <section class="sell-reasons" aria-labelledby="sell-why"><h2 id="sell-why" class="visually-hidden">Why sell on Finds</h2>
        ${reasons.map(([title, body]) => `<article class="sell-reason"><h3>${escapeHTML(title)}</h3><p>${escapeHTML(body)}</p></article>`).join('')}</section>
      <section class="sell-join" aria-labelledby="sell-how">
        <div class="sell-steps"><h2 id="sell-how">How to join</h2><p>Sellers can’t sign up on their own. Finds is invite only: you reach out, and we send the invitation</p>
          <ol>${steps.map(title => `<li><b>${escapeHTML(title)}</b></li>`).join('')}</ol></div>
        <div class="sell-tag"><span class="tag-hole" aria-hidden="true"></span><p class="sell-tag-title">Want your shop on Finds?</p><p>Tell us what you sell by sending us a DM on Instagram. We handle shop enquiries through Instagram rather than email, making it the easiest way to get in touch. We reply to every shop.</p>
          <a class="order-button sell-cta" href="${FINDS_INSTAGRAM}" target="_blank" rel="noopener noreferrer" data-sell-instagram>DM us on Instagram<span class="visually-hidden"> (opens Instagram in a new tab)</span></a>
          <small>@finds.egypt</small></div>
      </section>
      <p class="sell-already">Already selling on Finds? <a href="#/dashboard">Sign in to your seller dashboard</a></p>
    </div>`;
  }

  function settingsPage() {
    return '<section class="page-intro settings-intro"><h1>Settings</h1><p>Nothing to adjust yet. Your account details are under <a href="#/account/details">Account</a>.</p></section>';
  }

  function notFound() {
    return `<section class="state-panel"><h1>That find got away</h1><p>We couldn’t find that page. It may have sold, or the link is wrong.</p><a class="order-button inline-button" href="#/items">Browse all pieces</a></section>`;
  }

  // ---------- Navigation ----------
  const navFor = route => route === 'account' ? 'dashboard' : ['shop', 'shops'].includes(route) ? 'shops'
    : ['items', 'style', 'item', 'browse', 'search', 'product', 'order', 'order-confirmation'].includes(route) ? 'items' : route;
  function setActiveNav(route) {
    const activeRoute = navFor(route);
    document.querySelectorAll('[data-nav]').forEach(link => {
      const active = link.dataset.nav === activeRoute;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    moveIndicator();
  }
  function moveIndicator() {
    const bar = menu.querySelector('.nav-indicator');
    const active = menu.querySelector('.sidebar-nav a.active:not(.nav-home)');
    if (!bar) return;
    if (!active || !desktopNav.matches) { bar.style.opacity = '0'; return; }
    bar.style.width = `${active.offsetWidth - 28}px`;
    bar.style.transform = `translateX(${active.offsetLeft + 14}px)`;
    bar.style.opacity = '1';
  }

  function closeMenu() {
    menu.classList.remove('menu-open');
    menu.setAttribute('aria-hidden', String(!desktopNav.matches));
    scrim.hidden = true;
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'Open menu');
    document.body.classList.remove('menu-visible');
  }

  let renderCount = 0;
  let lastRoute = '';
  let stickyObserver = null;

  function loadingState() {
    return window.FINDS_LOADER('Loading…');
  }

  function bindStickyOrder() {
    if (stickyObserver) { stickyObserver(); stickyObserver = null; }
    const bar = root.querySelector('#sticky-order');
    const area = root.querySelector('#order-area');
    if (!bar || !area) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!area.isConnected) return;
      const show = area.getBoundingClientRect().bottom < 0;
      if (bar.classList.contains('is-visible') === show) return;
      bar.classList.toggle('is-visible', show);
      bar.setAttribute('aria-hidden', String(!show));
      bar.querySelector('a').tabIndex = show ? 0 : -1;
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('scroll', onScroll, {passive: true});
    window.addEventListener('resize', onScroll, {passive: true});
    stickyObserver = () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); if (frame) cancelAnimationFrame(frame); };
    update();
  }

  function markLoaded(scope) {
    scope.querySelectorAll('img').forEach(img => { if (img.complete && img.naturalWidth) img.classList.add('is-loaded'); });
  }

  // Clicking a product card or rail piece names its image, so it morphs into the product page photo.
  document.addEventListener('click', event => {
    const link = event.target.closest && event.target.closest('a[href^="#/product/"]');
    if (!link || !document.startViewTransition) return;
    const card = link.closest('.product-card, .rail-piece');
    const pic = card && card.querySelector('.product-image-link, .rail-frame');
    if (!pic) return;
    document.querySelectorAll('[data-vt-active]').forEach(el => { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-active'); });
    pic.style.viewTransitionName = vtName(decodeURIComponent(link.getAttribute('href').slice(10)));
    pic.setAttribute('data-vt-active', '');
  }, true);

  function swap(html) {
    root.innerHTML = html;
  }

  // ---------- Addresses ----------
  // Product and shop pages have real addresses (p/<id>/, s/<id>/) that search engines and chat apps can read.
  // Everything else stays behind #/. The <base> written by the build points every relative link at the site root.
  const BASE = window.FINDS_SITE;
  // Arabic versions of these pages live under ar/ (ar/, ar/p/<id>/, ar/s/<id>/).
  const langPrefix = () => window.FINDS_I18N?.lang === 'ar' ? 'ar/' : '';
  const pagePath = (route, id) => route === 'product' && id ? `${BASE.pathname}${langPrefix()}p/${encodeURIComponent(id)}/`
    : route === 'shop' && id ? `${BASE.pathname}${langPrefix()}s/${encodeURIComponent(id)}/`
    : route === 'home' && langPrefix() ? `${BASE.pathname}ar/` : '';
  const pathRoute = pathname => {
    if (!pathname.startsWith(BASE.pathname)) return null;
    const rest = pathname.slice(BASE.pathname.length).replace(/^ar(\/|$)/, '');
    if (rest === '' && pathname !== BASE.pathname) return ['home'];
    const match = rest.match(/^(p|s)\/([^/]+)\/?$/);
    if (!match) return null;
    try { return [match[1] === 'p' ? 'product' : 'shop', decodeURIComponent(match[2])]; } catch { return null; }
  };
  const shareUrl = (route, id) => new URL(pagePath(route, id) || BASE.pathname, location.origin).href;
  let lastUrl = '';
  function syncAddress(route, id) {
    const clean = pagePath(route, id);
    if (clean && (location.pathname !== clean || location.hash)) history.replaceState(history.state, '', clean + location.search);
    else if (!clean && location.pathname !== BASE.pathname && location.hash.startsWith('#/')) history.replaceState(history.state, '', BASE.pathname + location.search + location.hash);
    lastUrl = location.href;
  }
  function setMeta(title, description) {
    document.title = title;
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.href = new URL(location.pathname === BASE.pathname ? BASE.pathname : location.pathname, location.origin).href;
    const meta = document.querySelector('meta[name="description"]');
    if (meta && description) meta.content = description;
  }

  // Titles and descriptions match the pages the build writes for search engines, in the visitor's language.
  const HOME_META = {
    en: ['Finds Egypt', 'One-of-a-kind vintage, thrifted and locally made clothes from independent Egyptian brands and boutiques. Online fashion shopping in Egypt, starting in Alexandria.'],
    ar: ['Finds Egypt', 'تسوق ملابس أونلاين في مصر: قطع فريدة فينتاج ومستعملة وملابس محلية من براندات ملابس مصرية ومتاجر مستقلة. نبدأ من الإسكندرية.']
  };
  function clip(text, limit) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (text.length <= limit) return text;
    return text.slice(0, limit - 1).replace(/\s+\S*$/, '').replace(/[ ,.;:-]+$/, '') + '…';
  }
  function seoMeta(route, id, titled) {
    const ar = window.FINDS_I18N?.lang === 'ar';
    const price = value => ar ? `${Number(value).toLocaleString('en-US')} ج.م` : money(value);
    const [homeTitle, homeDescription] = HOME_META[ar ? 'ar' : 'en'];
    if (route === 'product') {
      const p = data.products.find(item => item.id === id);
      if (p) {
        const shop = shopFor(p.shop)?.name || '';
        const sold = isSold(p) ? (ar ? ' (اتباعت)' : ' (sold)') : '';
        const dict = window.FINDS_AR || {};
        const facts = [p.size ? (ar ? `مقاس ${p.size}` : `Size ${p.size}`) : '', p.condition ? (ar ? `الحالة: ${dict[p.condition] || p.condition}` : `${p.condition} condition`) : '', p.style || ''].filter(Boolean).join(' · ');
        const tail = isSold(p)
          ? (ar ? `اتباعت. حاجات تانية من ${shop} على Finds.` : `Sold. More from ${shop} on Finds.`)
          : (ar ? `قطعة فريدة من ${shop}، محل مصري مستقل على Finds.` : `One of a kind from ${shop}, an independent Egyptian seller on Finds.`);
        const description = clip([`${price(p.price)}.`, facts ? `${facts}.` : '', clip(p.description, 110), tail].filter(Boolean).join(' '), 200);
        return {title: `${p.name} · ${price(p.price)} · ${shop}${sold} | Finds Egypt`, description};
      }
    }
    if (route === 'shop') {
      const shop = shopFor(id);
      if (shop) return {title: `${shop.name} | Finds Egypt`,
        description: (shop.description || (ar ? `${shop.name}: محل هدوم مصري مستقل على Finds.` : `${shop.name}: independent Egyptian fashion shop on Finds.`)).slice(0, 200)};
    }
    return {title: titled ? `${titled} | Finds Egypt` : homeTitle, description: homeDescription};
  }

  let currentRoute = '';
  async function render({quiet = false} = {}) {
    const fromPath = location.hash.startsWith('#/') ? null : pathRoute(location.pathname);
    const parts = fromPath || location.hash.replace(/^#\/?/, '').split('/').map(part => {
      try { return decodeURIComponent(part); } catch { return part; }
    });
    const route = window.FINDS_BUYER_RETURN ? 'account' : window.FINDS_INVITE_RETURN || location.hash.startsWith('#access_token=') ? 'set-password' : (parts[0] || 'home');
    const id = parts[1] || '';
    currentRoute = route;
    if (!quiet) window.FINDS_STATS?.track(route, id);
    syncAddress(route, id);
    closeMenu();
    if (route === 'account' && !id && ['seller', 'admin'].includes(window.FINDS_STOREFRONT?.me()?.role)) { location.replace('#/dashboard'); return; }
    if (route === 'dashboard' || route === 'set-password') {
      document.body.classList.remove('home-view');
      setActiveNav('dashboard');
      document.title = route === 'dashboard' ? 'Dashboard | Finds Egypt' : 'Set your password | Finds Egypt';
      await window.FINDS_DASH.render(root, route, id, parts[2] || '');
      return;
    }
    if (route === 'for-sellers') {
      ++renderCount; lastRoute = route;
      document.body.classList.remove('home-view');
      root.removeAttribute('aria-busy');
      await UI.transition(() => { swap(forSellersPage()); window.scrollTo(0, 0); });
      setActiveNav(route);
      document.title = 'For sellers | Finds Egypt';
      return;
    }
    if (route === 'notifications' || route === 'account' || route === 'saved') {
      ++renderCount; lastRoute = route;
      document.body.classList.remove('home-view');
      root.removeAttribute('data-prerendered');
      setActiveNav(route);
      if (route === 'notifications') { document.title = 'Notifications | Finds Egypt'; await window.FINDS_NOTIFY.render(root); }
      else if (route === 'saved') { await window.FINDS_SAVED.render(root, id); document.title = 'Saved | Finds Egypt'; }
      else { document.title = 'Your account | Finds Egypt'; await window.FINDS_ACCOUNT.render(root, id); }
      window.scrollTo(0, 0);
      return;
    }
    if (!window.FINDS_DATA.loadedAt) {
      root.removeAttribute('data-prerendered');
      document.body.classList.toggle('home-view', route === 'home');
      root.innerHTML = loadingState(route);
      root.setAttribute('aria-busy', 'true');
    }
    const renderId = ++renderCount;
    try { await window.FINDS_LOAD(); } catch (error) {
      if (renderId !== renderCount) return;
      root.removeAttribute('aria-busy');
      document.body.classList.remove('home-view');
      root.innerHTML = '<section class="state-panel" role="alert"><h1>Couldn’t load Finds</h1><p>The shop list didn’t load. Check your connection, then try again.</p><button class="order-button inline-button" type="button" data-retry>Try again</button></section>';
      root.querySelector('[data-retry]').onclick = () => render();
      console.error('Finds database:', error); return;
    }
    if (renderId !== renderCount) return;
    root.removeAttribute('aria-busy');
    if (route === 'bag') {
      lastRoute = route; document.body.classList.remove('home-view'); setActiveNav(route);
      root.removeAttribute('data-prerendered');
      document.title = 'Your bag | Finds Egypt';
      window.FINDS_CART.render(root); window.scrollTo(0, 0); return;
    }
    if (route === 'order' || route === 'checkout' || route === 'track' || route === 'order-confirmation') {
      document.body.classList.remove('home-view'); setActiveNav(route);
      root.removeAttribute('data-prerendered');
      if (route === 'order') await window.FINDS_ORDERS.order(root, id);
      else if (route === 'checkout') await window.FINDS_ORDERS.order(root, window.FINDS_CART.forShop(id).map(p => p.id), id);
      else if (route === 'track') await window.FINDS_ORDERS.track(root, id);
      else window.FINDS_ORDERS.confirmation(root);
      window.scrollTo(0, 0); return;
    }
    const exploring = ['items', 'search', 'style', 'item', 'browse'];
    if (!exploring.includes(lastRoute)) Object.assign(explore, { q: '', size: '', availableOnly: false });
    if (route === 'search') explore.q = id;
    lastRoute = route;
    // A seller's or admin's view of a storefront that isn't public yet (draft or suspended).
    const own = route === 'shop' && !shopFor(id) && window.FINDS_STOREFRONT ? await window.FINDS_STOREFRONT.privateShop(id).catch(() => null) : null;
    if (renderId !== renderCount) return;
    const page = route === 'home' ? homePage()
      : route === 'shops' ? shopsPage()
      : route === 'shop' ? shopPage(id, own)
      : route === 'style' ? stylePage(id)
      : route === 'items' || route === 'search' ? filteredProductsPage()
      : route === 'item' ? itemPage(id)
      : route === 'browse' ? combinedPage(id, parts[2] || '')
      : route === 'product' ? productPage(id)
      : route === 'policy' ? policyPage()
      : route === 'legal' && window.FINDS_LEGAL ? window.FINDS_LEGAL.page(id)
      : route === 'settings' ? settingsPage()
      : notFound();
    root.removeAttribute('data-prerendered');
    const paint = () => { swap(page); document.body.classList.toggle('home-view', route === 'home'); if (!quiet) window.scrollTo(0, 0); };
    if (quiet) paint(); else await UI.transition(paint);
    document.querySelectorAll('[data-vt-active]').forEach(el => { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-active'); });
    bindGallery();
    markLoaded(root);
    bindStickyOrder();
    if (['items', 'search', 'style', 'item'].includes(route)) bindExplore(route === 'style' ? data.styles.find(s => slug(s) === id) || '' : '', route === 'item' ? data.productTypes.find(t => slug(t) === id) || '' : '');
    if (route === 'home') bindSellerCounter();
    if (route === 'browse') bindExplore(data.styles.find(s => slug(s) === id) || '', data.productTypes.find(t => slug(t) === (parts[2] || '')) || '');
    if (route === 'shop') {
      bindStoreFilter(id, own);
      window.FINDS_REVIEWS?.bindShopReviews(root, id);
      window.FINDS_STOREFRONT?.decorate(root, id, own?.shop.status, () => render({quiet: true}));
    }
    setActiveNav(route);
    if (window.FINDS_SAVED) window.FINDS_SAVED.ready().then(() => window.FINDS_SAVED.paint(root));
    if (window.FINDS_CART) window.FINDS_CART.paint(root);
    const titled = route === 'product' ? data.products.find(item => item.id === id)?.name
      : route === 'shop' ? (own?.shop || shopFor(id))?.name
      : route === 'legal' && window.FINDS_LEGAL ? window.FINDS_LEGAL.title(id)
      : route === 'home' ? '' : { items: 'All pieces', search: 'Search', shops: 'Shops', policy: 'How Finds works' }[route] || route.charAt(0).toUpperCase() + route.slice(1);
    const meta = seoMeta(route, id, titled);
    setMeta(meta.title, meta.description);
    bindShare(route, id);
  }

  // Share opens the phone's own share sheet (Android and iPhone) with every app on it.
  // Browsers without one (desktop, Instagram's and Facebook's built-in browsers on Android) get Finds' own panel.
  function bindShare(route, id) {
    const button = root.querySelector('[data-share]');
    if (!button) return;
    button.addEventListener('click', async () => {
      const url = shareUrl(route, id);
      const title = document.title;
      const data = {title, url};
      if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
        try { await navigator.share(data); return; } catch (error) { if (error?.name === 'AbortError') return; }
      }
      sharePanel(title, url);
    });
  }
  async function copyLink(url) {
    try { await navigator.clipboard.writeText(url); UI.toast('Link copied. Paste it anywhere to share.'); }
    catch { window.prompt('Copy this link to share it:', url); }
  }
  function sharePanel(title, url) {
    const d = document.createElement('dialog');
    if (typeof d.showModal !== 'function') { copyLink(url); return; }
    const u = encodeURIComponent(url), t = encodeURIComponent(title), both = encodeURIComponent(`${title} ${url}`);
    const apps = [
      ['WhatsApp', `https://wa.me/?text=${both}`],
      ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
      ['Telegram', `https://t.me/share/url?url=${u}&text=${t}`],
      ['Email', `mailto:?subject=${t}&body=${both}`]
    ];
    d.className = 'confirm-dialog share-dialog';
    d.setAttribute('aria-labelledby', 'share-title');
    d.innerHTML = `<h2 id="share-title">Share</h2><div class="share-apps">${apps.map(([name, href]) => `<a class="finds-btn is-quiet" href="${escapeHTML(href)}" target="_blank" rel="noopener">${name}</a>`).join('')}<button type="button" class="finds-btn" data-copy-link>Copy link</button></div><form method="dialog" class="confirm-actions"><button class="finds-btn is-quiet" value="close">Close</button></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => d.remove(), {once: true});
    d.addEventListener('click', e => {
      if (e.target === d) d.close();
      else if (e.target.closest('[data-copy-link]')) { d.close(); copyLink(url); }
      else if (e.target.closest('.share-apps a')) setTimeout(() => d.close(), 0);
    });
    d.showModal();
  }

  // ---------- Search ----------
  const dialog = document.getElementById('search-dialog');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const highlight = (text, q) => {
    const safe = escapeHTML(text);
    if (!q) return safe;
    const i = String(text).toLowerCase().indexOf(q.toLowerCase());
    return i < 0 ? safe : `${escapeHTML(text.slice(0, i))}<mark>${escapeHTML(text.slice(i, i + q.length))}</mark>${escapeHTML(text.slice(i + q.length))}`;
  };
  function renderSuggestions() {
    const q = searchInput.value.trim();
    const available = data.products.filter(p => !isSold(p));
    if (!q) {
      searchResults.innerHTML = `<div class="search-group"><h3>Styles</h3>${data.styles.map(s => `<a class="search-hit" href="${stylePath(s)}"><span class="hit-ph" aria-hidden="true">✦</span><span><b>${escapeHTML(s)}</b><small>${pieces(available.filter(p => p.style === s).length)} available</small></span></a>`).join('')}</div>`;
      return;
    }
    const hits = data.products.filter(p => matches(p, q)).sort(availableFirst).slice(0, 6);
    const shops = data.shops.filter(s => `${s.name} ${s.description || ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 3);
    const tags = [...data.styles.map(s => ['style', s]), ...data.productTypes.map(t => ['item', t])].filter(([, v]) => v.toLowerCase().includes(q.toLowerCase())).slice(0, 4);
    if (!hits.length && !shops.length && !tags.length) { searchResults.innerHTML = `<p class="search-empty">No pieces or shops match “${escapeHTML(q)}”.</p>`; return; }
    searchResults.innerHTML = `${hits.length ? `<div class="search-group"><h3>Pieces</h3>${hits.map(p => `<a class="search-hit" href="#/product/${encodeURIComponent(p.id)}">${image(p.image, '', '', false, true)}<span><b>${highlight(p.name, q)}</b><small>${escapeHTML(shopFor(p.shop)?.name || '')}${isSold(p) ? ', sold' : ''}</small></span><em>${money(p.price)}</em></a>`).join('')}</div>` : ''}
      ${shops.length ? `<div class="search-group"><h3>Shops</h3>${shops.map(s => `<a class="search-hit is-round" href="#/shop/${encodeURIComponent(s.id)}">${image(s.logo, '', '') || '<span class="hit-ph"></span>'}<span><b>${highlight(s.name, q)}${mark(s.id)}</b><small>${pieces(productsFor(s.id).length)}</small></span></a>`).join('')}</div>` : ''}
      ${tags.length ? `<div class="search-group"><h3>Browse</h3>${tags.map(([k, v]) => `<a class="search-hit" href="${k === 'style' ? stylePath(v) : itemPath(v)}"><span class="hit-ph" aria-hidden="true">✦</span><span><b>${highlight(v, q)}</b><small>${k === 'style' ? 'Style' : 'Piece type'}</small></span></a>`).join('')}</div>` : ''}
      <div class="search-all"><a class="text-link" href="#/search/${encodeURIComponent(q)}">See every result for “${escapeHTML(q)}”</a></div>`;
  }
  async function openSearch() {
    if (typeof dialog.showModal !== 'function') { location.hash = '#/items'; return; }
    closeMenu();
    if (!dialog.open) dialog.showModal();
    searchInput.select();
    renderSuggestions();
    try { await window.FINDS_LOAD(); if (!searchResults.contains(document.activeElement)) renderSuggestions(); } catch {}
  }
  document.getElementById('search-open').addEventListener('click', openSearch);
  document.getElementById('search-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog || e.target.closest('a')) dialog.close(); });
  searchInput.addEventListener('input', renderSuggestions);
  document.getElementById('search-form').addEventListener('submit', e => {
    const q = searchInput.value.trim();
    if (q) location.hash = `#/search/${encodeURIComponent(q)}`;
  });
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); dialog.close(); return; }
    if (e.key !== 'ArrowDown') return;
    e.preventDefault(); searchResults.querySelector('a')?.focus();
  });
  searchResults.addEventListener('keydown', e => {
    const links = [...searchResults.querySelectorAll('a')], i = links.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); links[Math.min(links.length - 1, i + 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? searchInput : links[i - 1]).focus(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input, textarea, select, [contenteditable="true"]') && !dialog.open) { e.preventDefault(); openSearch(); }
  });

  // ---------- Ticker, menu, header ----------
  function fillTicker() {
    const track = document.getElementById('announcement-track');
    if (!track) return;
    const groups = track.querySelectorAll('.announcement-group');
    if (groups.length < 2) return;
    const [first, second] = groups;
    const cycle = tickerPhrases.map(phrase => `<span class="ticker-message"><span class="ticker-star" aria-hidden="true">✦</span><span class="ticker-copy">${escapeHTML(phrase)}</span></span>`).join('');
    first.innerHTML = cycle;
    const cycleWidth = first.getBoundingClientRect().width;
    const viewportWidth = track.parentElement.getBoundingClientRect().width;
    const repetitions = Math.max(1, Math.ceil((viewportWidth + 1) / Math.max(cycleWidth, 1)));
    first.innerHTML = cycle.repeat(repetitions);
    first.setAttribute('aria-label', tickerPhrases.join('. '));
    second.innerHTML = cycle.repeat(repetitions);
    second.setAttribute('aria-hidden', 'true');
    track.style.animationDuration = `${Math.max(20, first.getBoundingClientRect().width / TICKER_SPEED).toFixed(1)}s`;
  }

  document.getElementById('seller-contact').innerHTML = `Want to join Finds? Contact us to add your store <a href="${FINDS_INSTAGRAM}" target="_blank" rel="noopener noreferrer">@finds.egypt</a>`;
  // ---------- Logo animation ----------
  // The swoosh pours out of the swirl over the d (a soft-edged mask that widens as it travels, so it spreads
  // like ink in water) while the star rides its front, spinning in, and lands on the i with a small bounce.
  // The last frame is the logo exactly as designed; nothing moves for visitors who prefer reduced motion.
  const STAR_AT = {x: 425, y: 420};
  function playLogo(svg) {
    const trail = svg?.querySelector('.logo-trail');
    const star = svg?.querySelector('.logo-star');
    if (!trail || !star || !star.animate || reducedMotion.matches || svg.classList.contains('is-playing')) return;
    let length = 0;
    try { length = trail.getTotalLength(); } catch {}
    if (!length) return;
    const travel = 1150, ease = 'cubic-bezier(.45,.05,.25,1)', steps = 30;
    svg.classList.add('is-playing');
    trail.style.strokeDasharray = `${length} ${length + 100}`;
    const pour = trail.animate([0, .08, .6, 1].map(t => ({offset: t, strokeDashoffset: length * (1 - t), opacity: t ? 1 : 0, strokeWidth: 14 + 42 * Math.min(1, t / .6)})),
      {duration: travel, easing: ease, fill: 'forwards'});
    const at = t => { const p = trail.getPointAtLength(length * t); return `translate(${(p.x - STAR_AT.x).toFixed(1)}px,${(p.y - STAR_AT.y).toFixed(1)}px)`; };
    const ride = star.animate(Array.from({length: steps + 1}, (_, i) => {
      const t = i / steps;
      return {offset: t, transform: `${at(t)} rotate(${(150 * (1 - t)).toFixed(1)}deg) scale(${(.3 + .8 * t).toFixed(3)})`, opacity: Math.min(1, t * 5)};
    }), {duration: travel, easing: ease, fill: 'forwards'});
    const end = `${at(1)} rotate(0deg) scale(1.1)`;
    ride.finished.then(() => star.animate([
      {transform: end},
      {offset: .4, transform: 'translate(0px,0px) rotate(-7deg) scale(1.16)'},
      {offset: .72, transform: 'translate(0px,0px) rotate(2deg) scale(.95)'},
      {transform: 'translate(0px,0px) rotate(0deg) scale(1)'}
    ], {duration: 560, easing: 'ease-out', fill: 'forwards'}).finished).catch(() => {}).finally(() => {
      star.getAnimations().forEach(a => a.cancel());
      pour.cancel();
      trail.style.strokeDasharray = '';
      svg.classList.remove('is-playing');
    });
  }
  document.querySelectorAll('.brand, .sidebar-brand').forEach(link => {
    const svg = link.querySelector('.logo-mark');
    link.addEventListener('mouseenter', () => playLogo(svg));
    link.addEventListener('focus', () => { if (link.matches(':focus-visible')) playLogo(svg); });
  });
  menuToggle?.addEventListener('click', () => setTimeout(() => { if (menuToggle.getAttribute('aria-expanded') === 'true') playLogo(document.querySelector('.sidebar-brand .logo-mark')); }, 120));
  playLogo(document.querySelector('.brand .logo-mark'));
  document.documentElement.classList.add('logo-ready');
  fillTicker();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fillTicker(); moveIndicator(); });
  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    window.cancelAnimationFrame(resizeFrame);
    resizeFrame = window.requestAnimationFrame(() => { resizeFrame = 0; fillTicker(); moveIndicator(); });
  });
  desktopNav.addEventListener('change', closeMenu);

  menuToggle.addEventListener('click', () => {
    const open = !menu.classList.contains('menu-open');
    menu.classList.toggle('menu-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    scrim.hidden = !open;
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    document.body.classList.toggle('menu-visible', open);
    if (open) setTimeout(() => drawerClose.focus(), 60);
  });
  drawerClose.addEventListener('click', () => { closeMenu(); menuToggle.focus(); });
  scrim.addEventListener('click', closeMenu);
  menu.addEventListener('click', event => { if (event.target.closest('a')) closeMenu(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && menu.classList.contains('menu-open')) { closeMenu(); menuToggle.focus(); } });
  // Arriving from an email link opens Set your password once; anywhere the person goes next is theirs.
  const navigated = () => {
    if (location.href === lastUrl) return;
    if (/^#\/(?!set-password)/.test(location.hash) || pathRoute(location.pathname)) window.FINDS_INVITE_RETURN = false;
    render();
  };
  window.addEventListener('hashchange', navigated);
  // Fresh catalogue data from the background refresh: repaint the page in place, unless the visitor is typing.
  const LIVE = ['home', 'shops', 'shop', 'items', 'search', 'style', 'item', 'browse', 'product'];
  window.addEventListener('finds:catalogue', () => {
    if (!LIVE.includes(currentRoute) || document.querySelector('dialog[open]') || document.activeElement?.closest('input, textarea, select, .storefront-editor')) return;
    if (root.querySelector('.storefront-editor:not([hidden])')) return;
    render({quiet: true});
  });
  window.addEventListener('popstate', navigated);
  // On a product or shop address, links back into the site stay in this page instead of reloading it.
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href, BASE);
    if (url.origin !== location.origin) return;
    const appHash = url.pathname === BASE.pathname && url.hash.startsWith('#/');
    if (!appHash && !pathRoute(url.pathname)) {
      if (url.pathname === BASE.pathname && url.hash && location.pathname !== BASE.pathname) {
        const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
        if (target) { event.preventDefault(); target.focus(); target.scrollIntoView(); }
      }
      return;
    }
    if (appHash && location.pathname === BASE.pathname) {
      // A link to the page that's already open (for example in the footer) shows it again from the top.
      if (url.hash === location.hash) { event.preventDefault(); render(); }
      return;
    }
    event.preventDefault();
    if (url.href !== location.href) history.pushState(null, '', url.href);
    navigated();
  });
  document.getElementById('to-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' }));
  const onScroll = () => document.body.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  document.addEventListener('load', event => {
    if (event.target.tagName === 'IMG') event.target.classList.add('is-loaded');
  }, true);
  document.addEventListener('error', event => {
    if (event.target.tagName === 'IMG') event.target.classList.add('is-loaded', 'is-broken');
  }, true);

  render();
})();
