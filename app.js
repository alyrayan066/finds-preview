(() => {
  'use strict';

  const data = window.FINDS_DATA;
  const root = document.getElementById('page-content');
  const menu = document.getElementById('site-menu');
  const scrim = document.getElementById('menu-scrim');
  const menuToggle = document.getElementById('menu-toggle');
  const drawerClose = document.getElementById('drawer-close');
  const tickerPhrases = [
    'COMING SOON',
    'SELLERS WANTED, DM US',
    'NOW WELCOMING EGYPTIAN SELLERS',
    'ONE OF A KIND',
    "STYLE YOU CAN'T GOOGLE",
    "GRANDPA'S CLOSET, BUT COOLER",
    'FOUND.'
  ];
  const money = value => `EGP ${Number(value).toLocaleString('en-US')}`;
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const slug = value => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const shopFor = id => data.shops.find(shop => shop.id === id);
  const productsFor = id => data.products.filter(product => product.shop === id);
  const isSold = product => product.status !== 'available';
  const availableFirst = (a, b) => Number(isSold(a)) - Number(isSold(b));
  const publicCode = id => /^FN-\d+$/i.test(String(id)) ? String(id).toUpperCase() : '';
  const pieces = count => `${count} ${count === 1 ? 'piece' : 'pieces'}`;
  const dayRange = value => String(value ?? '').replace(/\s*-\s*/g, '–');
  const instagramHandle = shop => shop.instagram && shop.instagram !== 'seller_username' ? shop.instagram.replace(/^@/, '') : '';
  const stylePath = style => `#/style/${encodeURIComponent(slug(style))}`;
  const itemPath = item => `#/item/${encodeURIComponent(slug(item))}`;
  const browsePath = (style = '', item = '') => style && item
    ? `#/browse/${encodeURIComponent(slug(style))}/${encodeURIComponent(slug(item))}`
    : style ? stylePath(style) : item ? itemPath(item) : '#/items';
  const arrowIcon = (direction = 'up-right') => {
    const path = direction === 'left'
      ? 'M19 12H5m0 0 7-7m-7 7 7 7'
      : 'M7 17 17 7M8 7h9v9';
    return `<svg class="arrow-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
  };

  function image(src, alt, className = '', eager = false, small = false) {
    const preview = small ? window.FINDS_PREVIEW(src) : src;
    const fallback = preview !== src ? ` data-full="${escapeHTML(src)}" onerror="this.onerror=null;this.src=this.dataset.full"` : '';
    return `<img class="${className}" src="${escapeHTML(preview)}?v=refined-20261122" alt="${escapeHTML(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"${fallback}>`;
  }

  function deliveryList(shop) {
    const rows = (shop.deliveryTimes || []).filter(row => row && row.city && row.days);
    if (!rows.length && !shop.otherCitiesDays) return '';
    return `<div class="delivery-block"><h2 class="block-title">Delivery times</h2><dl class="delivery-list">${rows.map(row => `<div><dt>${escapeHTML(row.city)}</dt><dd>${escapeHTML(dayRange(row.days))} days</dd></div>`).join('')}${shop.otherCitiesDays ? `<div><dt>Other cities</dt><dd>${escapeHTML(dayRange(shop.otherCitiesDays))} days</dd></div>` : ''}</dl><p class="block-note">Estimates from the seller, counted after payment.</p></div>`;
  }

  function styleStrip(activeStyle = '', activeItem = '') {
    return `<nav class="style-strip" aria-label="Browse by style">
      <span class="strip-label">SHOP BY STYLE</span>
      <div class="style-track" id="style-track">${data.styles.map(style => {
        const active = activeStyle === style;
        return `<a class="style-chip${active ? ' is-active' : ''}" href="${browsePath(active ? '' : style, activeItem)}"${active ? ' aria-current="page"' : ''}>${escapeHTML(style)}<span aria-hidden="true">${arrowIcon()}</span></a>`;
      }).join('')}</div>
    </nav>`;
  }

  function itemStrip(activeItem = '', activeStyle = '', markAll = false) {
    const allActive = activeItem === 'ALL ITEMS' || (!activeItem && markAll);
    const selectedItem = activeItem === 'ALL ITEMS' ? '' : activeItem;
    return `<nav class="style-strip item-strip" aria-label="Browse by clothing item">
      <span class="strip-label">SHOP BY ITEM</span>
      <div class="style-track" id="item-track"><a class="style-chip${allActive ? ' is-active' : ''}" href="${browsePath(activeStyle, '')}"${allActive ? ' aria-current="page"' : ''}>ALL ITEMS<span aria-hidden="true">${arrowIcon()}</span></a>${data.productTypes.map(item => {
        const active = selectedItem === item;
        return `<a class="style-chip${active ? ' is-active' : ''}" href="${browsePath(activeStyle, active ? '' : item)}"${active ? ' aria-current="page"' : ''}>${escapeHTML(item)}<span aria-hidden="true">${arrowIcon()}</span></a>`;
      }).join('')}</div>
    </nav>`;
  }

  function productCard(product) {
    const shop = shopFor(product.shop);
    const sold = isSold(product);
    const href = `#/product/${encodeURIComponent(product.id)}`;
    const alternate = product.alternateImage
      ? image(product.alternateImage, '', 'product-image product-image-alt', false, true)
      : '';
    return `<article class="product-card${sold ? ' is-sold' : ''}">
      <a class="product-image-link" href="${href}" tabindex="-1" aria-hidden="true">
        ${image(product.image, '', 'product-image product-image-primary', false, true)}${alternate}
        ${product.style ? `<span class="product-style">${escapeHTML(product.style)}</span>` : ''}
        ${sold ? '<span class="sold-stamp">SOLD</span>' : ''}
      </a>
      <div class="product-card-copy">
        <a class="product-name" href="${href}">${escapeHTML(product.name)}${sold ? '<span class="visually-hidden">, sold</span>' : ''}</a>
        <div class="product-meta"><span class="product-price">${money(product.price)}</span>${product.size ? `<span class="product-size">Size <b>${escapeHTML(product.size)}</b></span>` : ''}</div>
        ${shop ? `<a class="product-shop" href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}</a>` : ''}
      </div>
    </article>`;
  }

  function shopCard(shop) {
    const all = productsFor(shop.id);
    const available = all.filter(product => !isSold(product)).length;
    const label = available ? `${available} available now` : all.length ? 'All pieces sold' : 'New shop';
    return `<article class="shop-card">
      <a class="shop-cover-link" href="#/shop/${encodeURIComponent(shop.id)}" tabindex="-1" aria-hidden="true">
        ${image(shop.cover, '', 'shop-cover')}
        <span class="cover-label${available ? ' has-stock' : ''}">${label}</span>
      </a>
      <div class="shop-card-body">
        ${image(shop.logo, '', 'shop-avatar')}
        <div class="shop-summary"><a class="shop-name" href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}</a>${shop.description ? `<p>${escapeHTML(shop.description)}</p>` : ''}</div>
        <span class="shop-count" aria-label="${pieces(all.length)}"><b>${String(all.length).padStart(2, '0')}</b><small>${all.length === 1 ? 'PIECE' : 'PIECES'}</small></span>
      </div>
    </article>`;
  }

  function homePage() {
    const darkLogo = escapeHTML(data.logoImage);
    return `<section class="home-hero" aria-labelledby="home-title">
      <div class="hero-collage" aria-hidden="true"><div class="hero-panel"></div><div class="hero-frame"></div><i>✦</i></div>
      <div class="hero-content">
        <span class="hero-logo logo-swap" role="img" aria-label="finds logo"><img class="logo-dark" src="${darkLogo}" alt=""></span>
        <div class="hero-copy">
          <h1 id="home-title" class="hero-tagline">${escapeHTML(data.tagline)}</h1>
          <a class="hero-link" href="#/shops">EXPLORE THE SHOPS <span aria-hidden="true">${arrowIcon()}</span></a>
        </div>
      </div>
    </section>
    ${styleStrip()}
    ${itemStrip()}
    <section class="content-section shop-section" aria-labelledby="shops-title">
      <div class="section-heading">
        <div><h2 id="shops-title">MEET THE <span>SHOPS</span></h2></div>
        <a class="text-link" href="#/shops">ALL SHOPS <b aria-hidden="true">${arrowIcon()}</b></a>
      </div>
      <div class="shop-grid">${data.shops.map(shopCard).join('')}</div>
    </section>
    ${availableNow()}`;
  }

  function availableNow() {
    const available = data.products.filter(product => !isSold(product)).slice(0, 8);
    if (!available.length) return '';
    return `<section class="content-section" aria-labelledby="available-title">
      <div class="section-heading">
        <div><h2 id="available-title">AVAILABLE <span>NOW</span></h2></div>
        <a class="text-link" href="#/items">ALL ITEMS <b aria-hidden="true">${arrowIcon()}</b></a>
      </div>
      <div class="product-grid">${available.map(productCard).join('')}</div>
    </section>`;
  }

  function shopsPage() {
    return `<section class="page-intro"><h1>MEET THE <span>SHOPS</span></h1><p>Meet the people behind the pieces.</p></section>
      <div class="shop-grid shop-grid-page">${data.shops.map(shopCard).join('')}</div>`;
  }

  function filteredProductsPage(style = '', item = '', markAll = false) {
    const products = data.products.filter(product => (!style || product.style === style) && (!item || product.itemType === item))
      .sort(availableFirst);
    const availableCount = products.filter(product => !isSold(product)).length;
    const eyebrow = `${pieces(products.length)}${products.length ? `, ${availableCount} available` : ''}`;
    const heading = style && item ? `${style} ${item}` : style || item || 'ALL';
    const headingEnd = style || item ? 'FINDS' : 'ITEMS';
    const description = style && item ? `${item} in the ${style} style, from every shop. Available pieces come first.`
      : style ? `Pieces in the ${style} style, from every shop. Available pieces come first.`
      : item ? `${item} from every shop. Available pieces come first.`
      : 'Clothing from every shop. Pick a style or an item above to narrow it down.';
    const resets = `${style ? `<a class="filter-chip" href="${browsePath('', item)}" aria-label="Remove style filter ${escapeHTML(style)}">Style: ${escapeHTML(style)}<span aria-hidden="true">×</span></a>` : ''}${item ? `<a class="filter-chip" href="${browsePath(style, '')}" aria-label="Remove item filter ${escapeHTML(item)}">Item: ${escapeHTML(item)}<span aria-hidden="true">×</span></a>` : ''}`;
    const emptyCopy = style && item ? `Nothing in ${style} ${item.toLowerCase()} right now. Remove one filter to see more.`
      : 'Nothing here right now. New pieces are added as sellers list them.';
    const resultMarkup = products.length
      ? `<div class="product-grid">${products.map(productCard).join('')}</div>`
      : `<div class="empty-state" role="status"><h2>NO MATCHES</h2><p>${escapeHTML(emptyCopy)}</p><a class="text-link" href="#/items">SEE ALL ITEMS <b aria-hidden="true">${arrowIcon()}</b></a></div>`;
    return `${styleStrip(style, item)}${itemStrip(item, style, markAll || (!item && Boolean(style)))}<section class="page-intro style-intro item-intro"><p class="eyebrow">${eyebrow}</p><h1>${escapeHTML(heading)} <span>${headingEnd}</span></h1><p>${escapeHTML(description)}</p>${resets ? `<div class="filter-reset-row" aria-label="Active filters">${resets}</div>` : ''}</section>${resultMarkup}`;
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

  function itemsPage() {
    return filteredProductsPage('', '', true);
  }

  function shopPage(id) {
    const shop = shopFor(id);
    if (!shop) return notFound();
    const products = productsFor(id).sort(availableFirst);
    const available = products.filter(product => !isSold(product)).length;
    const handle = instagramHandle(shop);
    return `<section class="storefront">
      <div class="store-cover-wrap">${image(shop.cover, '', 'store-cover', true)}</div>
      <div class="store-heading">${image(shop.logo, '', 'store-logo')}<div class="store-identity"><p class="eyebrow">INDEPENDENT SELLER</p><h1>${escapeHTML(shop.name)}</h1>${shop.description ? `<p class="store-description">${escapeHTML(shop.description)}</p>` : ''}
        <ul class="store-stats"><li><b>${available}</b> available</li><li><b>${products.length - available}</b> sold</li>${handle ? `<li><a href="https://www.instagram.com/${encodeURIComponent(handle)}" target="_blank" rel="noopener noreferrer">Instagram @${escapeHTML(handle)} <span aria-hidden="true">${arrowIcon()}</span></a></li>` : ''}</ul></div></div>
      ${deliveryList(shop)}
      <div class="store-products-head"><h2>THE COLLECTION <span>(${products.length})</span></h2>${products.length ? '<span>Available pieces first</span>' : ''}</div>
      ${products.length ? `<div class="product-grid">${products.map(productCard).join('')}</div>` : `<div class="empty-state" role="status"><h2>NOTHING LISTED YET</h2><p>${escapeHTML(shop.name)} hasn’t added any pieces. Browse other shops in the meantime.</p><a class="text-link" href="#/items">SEE ALL ITEMS <b aria-hidden="true">${arrowIcon()}</b></a></div>`}
    </section>`;
  }

  function productPage(id) {
    const product = data.products.find(item => item.id === id);
    if (!product) return notFound();
    const shop = shopFor(product.shop);
    const sold = isSold(product);
    const code = publicCode(product.id);
    const orderHref = `#/order/${encodeURIComponent(product.id)}`;
    const order = sold
      ? '<button class="order-button" type="button" disabled>Sold</button><p class="order-note">This piece found its home. Each find is one of a kind, so it won’t be restocked.</p>'
      : `<a class="order-button" href="${orderHref}">Order this piece</a><p class="order-note">You pay the seller directly. After you order, the seller contacts you to arrange payment and delivery.</p>`;
    const photos = (product.photos && product.photos.length ? product.photos : [product.image, product.alternateImage]).filter(Boolean);
    const thumbs = photos.length > 1
      ? `<div class="detail-thumbs" role="group" aria-label="Photos">${photos.map((src, index) => `<button type="button" class="detail-thumb${index ? '' : ' is-active'}" data-photo="${escapeHTML(src)}" aria-pressed="${index ? 'false' : 'true'}" aria-label="Show photo ${index + 1} of ${photos.length}">${image(src, '', 'detail-thumb-image', false, true).replace(' loading="lazy"', '')}</button>`).join('')}</div>`
      : '';
    const more = shop ? productsFor(shop.id).filter(item => item.id !== product.id && !isSold(item)).slice(0, 4) : [];
    return `${shop ? `<a class="back-link" href="#/shop/${encodeURIComponent(shop.id)}">${arrowIcon('left')} back to ${escapeHTML(shop.name)}</a>` : ''}
      <section class="product-detail">
        <div class="detail-gallery"><div class="detail-image-wrap">${image(product.image, product.name, 'detail-image', true)}${sold ? '<span class="sold-stamp detail-sold">SOLD</span>' : ''}</div>${thumbs}</div>
        <div class="detail-copy">${shop ? `<a class="detail-shop" href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}</a>` : ''}<h1>${escapeHTML(product.name)}</h1><p class="detail-price">${money(product.price)}</p>${product.description ? `<p class="detail-description">${escapeHTML(product.description)}</p>` : ''}
          <div class="status-pill${sold ? ' status-sold' : ''}"><span></span>${sold ? 'Sold' : 'Available, one of a kind'}</div>
          <dl class="product-facts">${product.size ? `<div><dt>Size</dt><dd>${escapeHTML(product.size)}</dd></div>` : ''}${product.condition ? `<div><dt>Condition</dt><dd>${escapeHTML(product.condition)}</dd></div>` : ''}${product.style ? `<div><dt>Style</dt><dd><a href="${stylePath(product.style)}">${escapeHTML(product.style)}&nbsp;${arrowIcon()}</a></dd></div>` : ''}${product.itemType ? `<div><dt>Item</dt><dd><a href="${itemPath(product.itemType)}">${escapeHTML(product.itemType)}&nbsp;${arrowIcon()}</a></dd></div>` : ''}${code ? `<div><dt>Product code</dt><dd class="tabular">${escapeHTML(code)}</dd></div>` : ''}</dl>
          <div class="order-area" id="order-area">${order}</div>
          ${shop ? deliveryList(shop) : ''}
          ${shop && shop.paymentNote ? `<div class="delivery-block payment-block"><h2>Paying the seller</h2><p>${escapeHTML(shop.paymentNote)}</p></div>` : ''}
        </div>
      </section>
      ${more.length ? `<section class="content-section more-from" aria-labelledby="more-title"><div class="section-heading"><div><h2 id="more-title">MORE FROM <span>${escapeHTML(shop.name)}</span></h2></div><a class="text-link" href="#/shop/${encodeURIComponent(shop.id)}">VISIT THE SHOP <b aria-hidden="true">${arrowIcon()}</b></a></div><div class="product-grid">${more.map(productCard).join('')}</div></section>` : ''}
      ${sold ? '' : `<div class="sticky-order" id="sticky-order" aria-hidden="true"><div class="sticky-order-copy"><span>${escapeHTML(product.name)}</span><b>${money(product.price)}</b></div><a class="order-button" href="${orderHref}" tabindex="-1">Order</a></div>`}`;
  }

  function policyPage() {
    return `<section class="page-intro"><p class="eyebrow">CLEAR AND SIMPLE</p><h1>FINDS <span>POLICY</span></h1><p>Prototype information for arranging an order with an independent seller.</p></section>
      <div class="policy-grid">
        <article class="policy-card"><span>01</span><h2>SHIPPING</h2><p>The seller ships your order. Delivery times are estimates and start after payment; confirm the delivery area and any fee with the seller.</p></article>
        <article class="policy-card"><span>02</span><h2>PAYMENT</h2><p>Payment is collected directly by the seller. Finds does not process payments or provide checkout.</p></article>
        <article class="policy-card"><span>03</span><h2>CANCELLING</h2><p>Orders are confirmed as soon as you place them. You can cancel from the tracking page until the order is in transit. Once it has shipped it can’t be cancelled, but you can report a problem.</p></article>
        <article class="policy-card"><span>04</span><h2>BUYER PROTECTION</h2><p>When the seller marks your order delivered you have 3 days to confirm you received it or report a problem. If you report a problem, Finds steps in and talks to you and the seller. If you do nothing, the order completes automatically.</p></article>
        <article class="policy-card"><span>05</span><h2>YOUR DATA & COMPLAINTS</h2><p>We share your name, phone and address with the seller only to deliver your order. The Finds admin can see order history. For complaints or questions about your data, contact ${escapeHTML(data.policyEmail || '[YOUR CONTACT DETAILS]')}.</p></article>
      </div>`;
  }

  function settingsPage() {
    return `<section class="page-intro settings-intro"><p class="eyebrow">A LITTLE SPACE FOR LATER</p><h1>SETTINGS<span>.</span></h1><p>Nothing to adjust just yet. This is a placeholder for future preferences.</p><div class="settings-spark" aria-hidden="true">✦</div></section>`;
  }

  function notFound() {
    return `<section class="page-intro"><p class="eyebrow">WELL, THIS IS AWKWARD</p><h1>THAT FIND <span>GOT AWAY</span></h1><p>We couldn’t find that page. Browse the shops and look for another one.</p><a class="order-button inline-button" href="#/shops">BROWSE SHOPS <span aria-hidden="true">${arrowIcon()}</span></a></section>`;
  }

  function setActiveNav(route) {
    const activeRoute = route.startsWith('shop') || route === 'shops' ? 'shops' : route;
    document.querySelectorAll('[data-nav]').forEach(link => {
      const active = link.dataset.nav === activeRoute;
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function closeMenu() {
    menu.classList.remove('menu-open');
    menu.setAttribute('aria-hidden', String(!window.matchMedia('(min-width: 761px)').matches));
    scrim.hidden = true;
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'Open navigation');
    document.body.classList.remove('menu-visible');
  }

  let renderedOnce = false;
  let renderCount = 0;
  let stickyObserver = null;

  function loadingState(route) {
    const cards = Array.from({ length: route === 'shops' || route === 'home' ? 3 : 8 }, () => '<div class="skeleton-card"><div class="skeleton-block"></div><div class="skeleton-line"></div><div class="skeleton-line is-short"></div></div>').join('');
    const grid = route === 'shops' || route === 'home' ? 'shop-grid' : 'product-grid';
    return `<div class="loading-state"><span class="visually-hidden" role="status">Loading pieces…</span>${route === 'home' ? '' : '<div class="skeleton-title"></div>'}<div class="${grid}" aria-hidden="true">${cards}</div></div>`;
  }

  function bindGallery() {
    const main = root.querySelector('.detail-image');
    const thumbs = [...root.querySelectorAll('.detail-thumb')];
    if (!main || !thumbs.length) return;
    thumbs.forEach(thumb => thumb.addEventListener('click', () => {
      main.src = `${thumb.dataset.photo}?v=refined-20261122`;
      thumbs.forEach(other => {
        const active = other === thumb;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-pressed', String(active));
      });
    }));
  }

  function bindStickyOrder() {
    if (stickyObserver) { stickyObserver.disconnect(); stickyObserver = null; }
    const bar = root.querySelector('#sticky-order');
    const area = root.querySelector('#order-area');
    if (!bar || !area || !('IntersectionObserver' in window)) return;
    stickyObserver = new IntersectionObserver(([entry]) => {
      const show = !entry.isIntersecting && entry.boundingClientRect.top < 0;
      bar.classList.toggle('is-visible', show);
      bar.setAttribute('aria-hidden', String(!show));
      bar.querySelector('a').tabIndex = show ? 0 : -1;
    });
    stickyObserver.observe(area);
  }

  function revealPageContent() {
    const elements = [...root.querySelectorAll('.section-heading, .page-intro, .shop-card, .product-card, .store-cover-wrap, .store-heading, .delivery-block, .store-products-head, .product-detail, .policy-card')];
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      elements.forEach(element => element.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' });
    elements.forEach((element, index) => {
      element.classList.add('reveal-on-scroll');
      element.style.setProperty('--reveal-delay', `${Math.min(index, 6) * 45}ms`);
      observer.observe(element);
    });
  }

  async function render() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').map(part => {
      try { return decodeURIComponent(part); } catch { return part; }
    });
    const route = window.FINDS_INVITE_RETURN || location.hash.startsWith('#access_token=') ? 'set-password' : (parts[0] || 'home');
    const id = parts[1] || '';
    if (route === 'dashboard' || route === 'set-password') {
      if (window.FINDS_INVALIDATE) window.FINDS_INVALIDATE();
      document.body.classList.remove('home-view');
      setActiveNav('dashboard'); closeMenu();
      await window.FINDS_DASH.render(root, route, id);
      return;
    }
    if (route === 'notifications') {
      document.body.classList.remove('home-view');
      setActiveNav('notifications'); closeMenu();
      await window.FINDS_NOTIFY.render(root);
      window.scrollTo(0, 0);
      return;
    }
    if (route === 'account') {
      document.body.classList.remove('home-view');
      setActiveNav('account'); closeMenu();
      await window.FINDS_ACCOUNT.render(root, id);
      window.scrollTo(0, 0);
      return;
    }
    if (!window.FINDS_DATA.loadedAt) {
      document.body.classList.toggle('home-view', route === 'home');
      root.innerHTML = loadingState(route);
      root.setAttribute('aria-busy', 'true');
    }
    const renderId = ++renderCount;
    try { await window.FINDS_LOAD(); } catch (error) {
      if (renderId !== renderCount) return;
      root.removeAttribute('aria-busy');
      document.body.classList.remove('home-view');
      root.innerHTML = `<section class="state-panel" role="alert"><h1>COULDN’T LOAD <span>FINDS</span></h1><p>The shop list didn’t load. Check your connection, then try again.</p><button class="order-button inline-button" type="button" data-retry>Try again</button></section>`;
      root.querySelector('[data-retry]').onclick = () => render();
      console.error('Finds database:', error); return;
    }
    if (renderId !== renderCount) return;
    root.removeAttribute('aria-busy');
    if (route === 'order' || route === 'track' || route === 'order-confirmation') {
      document.body.classList.remove('home-view'); setActiveNav(route); closeMenu();
      if (route === 'order') window.FINDS_ORDERS.order(root,id);
      else if (route === 'track') window.FINDS_ORDERS.track(root,id);
      else window.FINDS_ORDERS.confirmation(root);
      window.scrollTo(0,0); return;
    }
    const page = route === 'home' ? homePage()
      : route === 'shops' ? shopsPage()
      : route === 'shop' ? shopPage(id)
      : route === 'style' ? stylePage(id)
      : route === 'items' ? itemsPage()
      : route === 'item' ? itemPage(id)
      : route === 'browse' ? combinedPage(id, parts[2] || '')
      : route === 'product' ? productPage(id)
      : route === 'policy' ? policyPage()
      : route === 'settings' ? settingsPage()
      : notFound();
    root.innerHTML = page;
    bindGallery();
    root.querySelectorAll('img').forEach(img => { if (img.complete && img.naturalWidth) img.classList.add('is-loaded'); });
    bindStickyOrder();
    document.body.classList.toggle('home-view', route === 'home');
    setActiveNav(route);
    closeMenu();
    window.scrollTo(0, 0);
    revealPageContent();
    if (renderedOnce) {
      document.body.classList.remove('route-changing');
      void root.offsetWidth;
      document.body.classList.add('route-changing');
      window.setTimeout(() => document.body.classList.remove('route-changing'), 370);
    }
    renderedOnce = true;
    const titled = route === 'product' ? data.products.find(item => item.id === id)?.name
      : route === 'shop' ? shopFor(id)?.name
      : route === 'home' ? '' : route.charAt(0).toUpperCase() + route.slice(1);
    document.title = titled ? `${titled} — finds` : 'finds — Your style. All in one place.';
  }

  function fillTicker() {
    const track = document.getElementById('announcement-track');
    if (!track) return;
    const groups = track.querySelectorAll('.announcement-group');
    if (groups.length < 2) return;
    const [first, second] = groups;
    const sequence = tickerPhrases.join(' · ');
    const cycle = tickerPhrases.map(phrase => `<span class="ticker-message"><span class="ticker-star" aria-hidden="true">✦</span><span class="ticker-copy">${escapeHTML(phrase)}</span><span class="ticker-star" aria-hidden="true">✦</span></span>`).join('');
    first.innerHTML = cycle;
    second.innerHTML = cycle;
    const cycleWidth = first.getBoundingClientRect().width;
    const viewportWidth = track.parentElement.getBoundingClientRect().width;
    const repetitions = Math.max(1, Math.ceil((viewportWidth + 1) / Math.max(cycleWidth, 1)));
    const repeatedCycle = cycle.repeat(repetitions);
    first.innerHTML = repeatedCycle;
    first.setAttribute('aria-label', sequence);
    second.innerHTML = repeatedCycle;
    second.setAttribute('aria-hidden', 'true');
    track.style.animationDuration = `${48 * repetitions}s`;
  }

  document.getElementById('seller-contact').textContent = `To add your store to Finds, contact us at ${window.FINDS_CONFIG.contactDetails}`;
  fillTicker();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fillTicker);
  let tickerResizeFrame = 0;
  window.addEventListener('resize', () => {
    window.cancelAnimationFrame(tickerResizeFrame);
    tickerResizeFrame = window.requestAnimationFrame(() => {
      tickerResizeFrame = 0;
      fillTicker();
    });
  });

  menuToggle.addEventListener('click', () => {
    const open = !menu.classList.contains('menu-open');
    menu.classList.toggle('menu-open', open);
    menu.setAttribute('aria-hidden', String(!open));
    scrim.hidden = !open;
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    document.body.classList.toggle('menu-visible', open);
  });
  const collapseButton = document.getElementById('sidebar-collapse');
  function setSidebarMini(mini, animate = true) {
    const html = document.documentElement;
    if (animate) {
      html.classList.add('sidebar-animating');
      window.setTimeout(() => { html.classList.remove('sidebar-animating'); fillTicker(); }, 280);
    }
    html.classList.toggle('sidebar-mini', mini);
    collapseButton.setAttribute('aria-expanded', String(!mini));
    collapseButton.setAttribute('aria-label', mini ? 'Expand menu' : 'Collapse menu');
    try { localStorage.setItem('finds-sidebar', mini ? 'mini' : 'full'); } catch {}
  }
  setSidebarMini(document.documentElement.classList.contains('sidebar-mini'), false);
  collapseButton.addEventListener('click', () => setSidebarMini(!document.documentElement.classList.contains('sidebar-mini')));
  document.addEventListener('keydown', event => {
    if (event.key === '[' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest('input, textarea, select, [contenteditable="true"]') && window.matchMedia('(min-width: 761px)').matches) {
      setSidebarMini(!document.documentElement.classList.contains('sidebar-mini'));
    }
  });
  drawerClose.addEventListener('click', closeMenu);
  scrim.addEventListener('click', closeMenu);
  menu.addEventListener('click', event => { if (event.target.closest('a')) closeMenu(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });
  window.addEventListener('resize', closeMenu);
  window.addEventListener('hashchange', render);

  document.addEventListener('pointerdown', event => {
    const track = event.target.closest && event.target.closest('#style-track, #item-track');
    if (!track || event.pointerType !== 'mouse' || event.target.closest('a')) return;
    track.dataset.dragStart = event.clientX;
    track.dataset.scrollStart = track.scrollLeft;
    track.dataset.didDrag = 'false';
    track.setPointerCapture(event.pointerId);
  });
  document.addEventListener('pointermove', event => {
    const track = event.target.closest && event.target.closest('#style-track, #item-track');
    if (!track || !track.hasPointerCapture(event.pointerId) || track.dataset.dragStart === undefined) return;
    const delta = event.clientX - Number(track.dataset.dragStart);
    if (Math.abs(delta) > 5) track.dataset.didDrag = 'true';
    track.scrollLeft = Number(track.dataset.scrollStart) - delta;
  });
  document.addEventListener('pointerup', event => {
    const track = event.target.closest && event.target.closest('#style-track, #item-track');
    if (track && track.hasPointerCapture(event.pointerId)) {
      if (track.dataset.didDrag === 'true') track.dataset.suppressClickUntil = String(Date.now() + 350);
      delete track.dataset.dragStart;
      delete track.dataset.scrollStart;
      delete track.dataset.didDrag;
    }
  });
  document.addEventListener('click', event => {
    const track = event.target.closest && event.target.closest('#style-track, #item-track');
    if (track && Number(track.dataset.suppressClickUntil || 0) > Date.now()) {
      event.preventDefault();
      event.stopPropagation();
      delete track.dataset.suppressClickUntil;
    }
  }, true);

  function updateHeroParallax() {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    const offset = reduceMotion || mobile ? 0 : Math.max(-12, Math.min(12, window.scrollY * 0.035));
    document.documentElement.style.setProperty('--hero-parallax', `${offset}px`);
  }
  window.addEventListener('scroll', updateHeroParallax, { passive: true });
  window.addEventListener('resize', updateHeroParallax);
  updateHeroParallax();

  document.addEventListener('load', event => {
    if (event.target.tagName === 'IMG') event.target.classList.add('is-loaded');
  }, true);
  document.addEventListener('error', event => {
    if (event.target.tagName === 'IMG') event.target.classList.add('is-loaded', 'is-broken');
  }, true);

  render();
})();
