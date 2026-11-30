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

  function image(src, alt, className = '', eager = false) {
    return `<img class="${className}" src="${escapeHTML(src)}?v=refined-20261122" alt="${escapeHTML(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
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
    const sold = product.status === 'sold';
    const alternate = product.alternateImage
      ? image(product.alternateImage, `${product.name} alternate view`, 'product-image product-image-alt')
      : '';
    return `<article class="product-card${sold ? ' is-sold' : ''}">
      <a class="product-image-link" href="#/product/${encodeURIComponent(product.id)}" aria-label="View ${escapeHTML(product.name)}">
        ${image(product.image, product.name, 'product-image product-image-primary')}${alternate}
        ${product.style ? `<span class="product-style">${escapeHTML(product.style)}</span>` : ''}
        <span class="product-id">${escapeHTML(product.id)}</span>
        ${sold ? '<span class="sold-stamp">SOLD</span>' : ''}
      </a>
      <div class="product-card-copy">
        <div class="product-title-row">
          <a class="product-name" href="#/product/${encodeURIComponent(product.id)}">${escapeHTML(product.name)}</a>
          <span class="product-price">${money(product.price)}</span>
        </div>
        <div class="product-size-row"><span>SIZE <b>${escapeHTML(product.size)}</b></span><a href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}</a></div>
      </div>
    </article>`;
  }

  function shopCard(shop, index) {
    const count = productsFor(shop.id).length;
    return `<article class="shop-card">
      <a class="shop-cover-link" href="#/shop/${encodeURIComponent(shop.id)}" aria-label="Visit ${escapeHTML(shop.name)}">
        ${image(shop.cover, `${shop.name} sample cover`, 'shop-cover')}
        <span class="cover-label">SAMPLE SHOP · 0${index + 1}</span>
      </a>
      <div class="shop-card-body">
        ${image(shop.logo, `${shop.name} placeholder logo`, 'shop-avatar')}
        <div class="shop-summary"><a class="shop-name" href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}</a><p>${escapeHTML(shop.description)}</p></div>
        <span class="shop-count"><b>${String(count).padStart(2, '0')}</b><small>PIECES</small></span>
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
      <div class="shop-grid">${data.shops.map((shop, index) => shopCard(shop, index)).join('')}</div>
    </section>`;
  }

  function shopsPage() {
    return `<section class="page-intro"><h1>MEET THE <span>SHOPS</span></h1><p>Meet the people behind the pieces.</p></section>
      <div class="shop-grid shop-grid-page">${data.shops.map((shop, index) => shopCard(shop, index)).join('')}</div>`;
  }

  function filteredProductsPage(style = '', item = '', markAll = false) {
    const products = data.products.filter(product => (!style || product.style === style) && (!item || product.itemType === item))
      .sort((a, b) => Number(a.status === 'sold') - Number(b.status === 'sold'));
    const pieceLabel = products.length === 1 ? 'PIECE' : 'PIECES';
    const eyebrow = style && item ? `STYLE + ITEM · ${products.length} ${pieceLabel}`
      : style ? `THE STYLE EDIT · ${products.length} ${pieceLabel}`
      : item ? `SHOP BY ITEM · ${products.length} ${pieceLabel}`
      : `ALL CLOTHING · ${products.length} ${pieceLabel}`;
    const heading = style && item ? `${style} · ${item}` : style || item || 'ALL';
    const headingEnd = style || item ? 'FINDS' : 'ITEMS';
    const description = style && item ? `Pieces matching ${style} + ${item} from every shop. Available finds come first.`
      : style ? 'Pieces from every shop, gathered by style. Available finds come first.'
      : item ? `Browse ${item.toLowerCase()} from every shop. Available finds come first.`
      : 'Browse clothing from all shops. Choose a style or item above to narrow the results.';
    const resets = `${style ? `<a class="text-link item-reset" href="${browsePath('', item)}">CLEAR STYLE · ${escapeHTML(style)}</a>` : ''}${item ? `<a class="text-link item-reset" href="${browsePath(style, '')}">CLEAR ITEM · ${escapeHTML(item)}</a>` : ''}`;
    const resultMarkup = products.length
      ? `<div class="product-grid">${products.map(productCard).join('')}</div>`
      : `<div class="empty-state" role="status"><h2>NO MATCHES</h2><p>Nothing matches ${escapeHTML(style)} + ${escapeHTML(item)}. Clear either filter to broaden the results.</p></div>`;
    return `${styleStrip(style, item)}${itemStrip(item, style, markAll || (!item && Boolean(style)))}<section class="page-intro style-intro item-intro"><p class="eyebrow">${eyebrow}</p><h1>${escapeHTML(heading)} <span>${headingEnd}</span></h1><p>${escapeHTML(description)}</p>${resets ? `<div class="filter-reset-row" aria-label="Clear filters">${resets}</div>` : ''}</section>${resultMarkup}`;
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
    const products = productsFor(id)
      .sort((a, b) => Number(a.status === 'sold') - Number(b.status === 'sold'));
    return `<section class="storefront">
      <div class="store-cover-wrap">${image(shop.cover, `${shop.name} cover`, 'store-cover', true)}<span class="store-cover-sticker">SAMPLE COVER ✦</span></div>
      <div class="store-heading">${image(shop.logo, `${shop.name} placeholder logo`, 'store-logo')}<div><p class="eyebrow">INDEPENDENT SELLER</p><h1>${escapeHTML(shop.name)}</h1><p class="store-description">${escapeHTML(shop.description)}</p>${(shop.deliveryTimes || []).map(d => `<p>${escapeHTML(d.city)}: ${escapeHTML(d.days)} days</p>`).join('')}${shop.otherCitiesDays ? `<p>Other cities: ${escapeHTML(shop.otherCitiesDays)} days</p>` : ''}</div></div>
      <div class="store-products-head"><h2>THE COLLECTION <span>(${products.length})</span></h2><span>AVAILABLE AND SOLD</span></div>
      <div class="product-grid">${products.map(productCard).join('')}</div>
      ${shop.instagram && shop.instagram !== 'seller_username' ? `<footer class="store-contact"><a href="https://www.instagram.com/${encodeURIComponent(shop.instagram.replace(/^@/,''))}" target="_blank" rel="noopener noreferrer">INSTAGRAM @${escapeHTML(shop.instagram.replace(/^@/,''))} <span aria-hidden="true">${arrowIcon()}</span></a></footer>` : ''}
    </section>`;
  }

  function productPage(id) {
    const product = data.products.find(item => item.id === id);
    if (!product) return notFound();
    const shop = shopFor(product.shop);
    const sold = product.status === 'sold';
    const order = sold ? '<button class="order-button" type="button" disabled>SOLD · NOT AVAILABLE</button>' : `<a class="order-button inline-button" href="#/order/${encodeURIComponent(product.id)}">ORDER</a>`;
    return `<a class="back-link" href="#/shop/${encodeURIComponent(shop.id)}">${arrowIcon('left')} BACK TO ${escapeHTML(shop.name)}</a>
      <section class="product-detail">
        <div class="detail-image-wrap">${image(product.image, product.name, 'detail-image', true)}${sold ? '<span class="sold-stamp detail-sold">SOLD</span>' : ''}${product.alternateImage ? `<button type="button" class="danger" data-photo-toggle data-primary="${escapeHTML(product.image)}" data-alternate="${escapeHTML(product.alternateImage)}">View alternate photo</button>` : ''}</div>
        <div class="detail-copy"><p class="eyebrow">${sold ? 'FOUND ITS HOME' : 'ONE OF A KIND'}</p><p class="product-id">${escapeHTML(product.id)}</p><h1>${escapeHTML(product.name)}</h1><p class="detail-price">${money(product.price)}</p>
          <div class="status-pill${sold ? ' status-sold' : ''}"><span></span>${sold ? 'SOLD' : 'AVAILABLE'}</div>
          <dl class="product-facts"><div><dt>SIZE</dt><dd>${escapeHTML(product.size)}</dd></div><div><dt>CONDITION</dt><dd>${escapeHTML(product.condition)}</dd></div>${product.style ? `<div><dt>STYLE</dt><dd><a href="${stylePath(product.style)}">${escapeHTML(product.style)}&nbsp;${arrowIcon()}</a></dd></div>` : ''}<div><dt>ITEM TYPE</dt><dd>${escapeHTML(product.itemType || 'Not specified')}</dd></div><div><dt>SHOP</dt><dd><a href="#/shop/${encodeURIComponent(shop.id)}">${escapeHTML(shop.name)}&nbsp;${arrowIcon()}</a></dd></div><div><dt>PRODUCT ID</dt><dd>${escapeHTML(product.id)}</dd></div></dl>
          <div class="order-area">${order}</div>
        </div>
      </section>`;
  }

  function policyPage() {
    return `<section class="page-intro"><p class="eyebrow">CLEAR AND SIMPLE</p><h1>FINDS <span>POLICY</span></h1><p>Prototype information for arranging an order with an independent seller.</p></section>
      <div class="policy-grid">
        <article class="policy-card"><span>01</span><h2>SHIPPING</h2><p>The seller ships your order. Delivery times are estimates and start after payment; confirm the delivery area and any fee with the seller.</p></article>
        <article class="policy-card"><span>02</span><h2>PAYMENT</h2><p>Payment is collected directly by the seller. Finds does not process payments or provide checkout.</p></article>
        <article class="policy-card"><span>03</span><h2>YOUR DATA & COMPLAINTS</h2><p>We share your name, phone and address with the seller only to deliver your order. The Finds admin can see order history. For complaints or questions about your data, contact ${escapeHTML(data.policyEmail || '[YOUR CONTACT DETAILS]')}.</p></article>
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
    menu.setAttribute('aria-hidden', String(!window.matchMedia('(min-width: 1025px)').matches));
    scrim.hidden = true;
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'Open navigation');
    document.body.classList.remove('menu-visible');
  }

  let renderedOnce = false;

  function revealPageContent() {
    const elements = [...root.querySelectorAll('.section-heading, .page-intro, .shop-card, .product-card, .store-cover-wrap, .store-heading, .store-products-head, .product-detail, .policy-card, .store-contact')];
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
      element.style.setProperty('--reveal-delay', `${(index % 8) * 60}ms`);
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
      document.body.classList.remove('home-view');
      setActiveNav('dashboard'); closeMenu();
      await window.FINDS_DASH.render(root, route, id);
      return;
    }
    try { await window.FINDS_LOAD(); } catch (error) {
      root.innerHTML = '<section class="stage-dashboard"><h1>DATABASE OFFLINE</h1><p>Please try again later.</p></section>';
      console.error('Finds database:', error); return;
    }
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
    const photoToggle = root.querySelector('[data-photo-toggle]');
    if (photoToggle) photoToggle.onclick = () => {
      const img = root.querySelector('.detail-image');
      const alternate = photoToggle.dataset.showing !== 'alternate';
      img.src = alternate ? photoToggle.dataset.alternate : photoToggle.dataset.primary;
      photoToggle.dataset.showing = alternate ? 'alternate' : 'primary';
      photoToggle.textContent = alternate ? 'View primary photo' : 'View alternate photo';
    };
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
    document.title = `${route === 'home' ? 'finds' : route === 'product' ? (data.products.find(item => item.id === id)?.name || 'finds') : route.charAt(0).toUpperCase() + route.slice(1)} — finds`;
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

  render();
})();
