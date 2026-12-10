(() => {
  const c = window.findsClient;
  const esc = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
  const cities = ['Cairo','Giza','Alexandria','Dakahlia','Red Sea','Beheira','Fayoum','Gharbia','Ismailia','Menofia','Minya','Qalyubia','New Valley','Suez','Aswan','Assiut','Beni Suef','Port Said','Damietta','Sharkia','South Sinai','Kafr El Sheikh','Matrouh','Luxor','Qena','North Sinai','Sohag'];
  const addressKeys = ['area','street','building','floor','apartment','landmark'];

  async function call(body) {
    const {data, error} = await c.functions.invoke('orders', {body});
    if (error) {
      let message = 'Unable to process your request. Please try again.';
      try { message = (await error.context.json()).error || message; } catch {}
      throw new Error(message);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }
  const rpcError = error => new Error(String(error.message || 'Something went wrong. Please try again.').replace(/^FINDS:/, ''));

  let result = null;
  let guestPhone = '';
  const field = (label, input, extra = '') => `<label class="field${extra}"><span class="field-label">${label}</span>${input}</label>`;
  const setFeedback = (el, text, state = '') => { el.textContent = text; el.className = `form-feedback${state ? ` is-${state}` : ''}`; };
  const money = n => `EGP ${Number(n).toLocaleString('en-US')}`;
  const back = '<svg class="arrow-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M19 12H5m0 0 7-7m-7 7 7 7"/></svg>';
  const ask = (title, body, confirm, danger) => window.FINDS_UI ? window.FINDS_UI.confirm({title, body, confirm, cancel: 'Not now', danger}) : Promise.resolve(window.confirm(`${title} ${body}`));
  const when = d => d ? new Date(d).toLocaleString((window.FINDS_I18N?.locale || 'en-GB'), {day:'numeric', month:'short', hour:'numeric', minute:'2-digit'}) : '';

  const labels = {confirmed:'Confirmed', preparing:'Preparing', shipped:'In transit', delivered:'Delivered', completed:'Completed', disputed:'Problem reported', returned:'Returned', cancelled:'Cancelled'};
  const cancelReasons = {buyer_cancelled:'You cancelled this order.', buyer_unreachable:'The seller couldn’t reach you.', buyer_refused_delivery:'The delivery was refused.', item_unavailable:'The seller no longer has this piece.', seller_timeout:'The seller didn’t respond in time, so it was cancelled automatically.', admin:'Finds cancelled this order.', legacy:'This order was cancelled.', other:'The seller cancelled this order.'};
  const problemReasons = [['not_received','I didn’t receive it'],['not_as_described','It’s not as described'],['damaged','It arrived damaged'],['wrong_item','I received the wrong item'],['other','Something else']];

  async function session() {
    const {data} = await c.auth.getSession();
    return data.session;
  }

  function timeline(o) {
    const steps = [['confirmed', o.createdAt], ['shipped', o.shippedAt], ['delivered', o.deliveredAt], ['completed', o.completedAt]];
    const order = steps.map(s => s[0]);
    const reached = Math.max(order.indexOf(o.status === 'disputed' ? 'delivered' : o.status === 'preparing' ? 'confirmed' : o.status), steps.reduce((n, s, i) => s[1] ? i : n, 0));
    const progress = o.status === 'completed' ? 1 : ['cancelled','returned'].includes(o.status) ? 0 : Math.max(0, reached) / (steps.length - 1);
    return `<ol class="order-steps" aria-label="Order progress" style="--progress:${progress}">${steps.map(([key, at], i) => {
      const state = i < reached || o.status === 'completed' ? 'is-done' : i === reached && !['cancelled','returned'].includes(o.status) ? 'is-current' : '';
      return `<li class="${state}"><span class="step-dot" aria-hidden="true"></span><span class="step-name">${labels[key]}</span>${at ? `<span class="step-time">${esc(when(at))}</span>` : ''}</li>`;
    }).join('')}</ol>`;
  }

  function statusMessage(o) {
    const deadline = o.protectionEndsAt ? new Date(o.protectionEndsAt).toLocaleString((window.FINDS_I18N?.locale || 'en-GB'), {weekday:'short', day:'numeric', month:'short', hour:'numeric', minute:'2-digit'}) : '';
    switch (o.status) {
      case 'confirmed': return 'Your order is confirmed and the piece is reserved for you. The seller will contact you to arrange payment and delivery.';
      case 'preparing': return 'The seller is preparing your order. They’ll contact you to arrange payment and delivery.';
      case 'shipped': return `Your order is on its way${o.courier ? ` with ${esc(o.courier)}` : ''}.${o.trackingNote ? ` ${esc(o.trackingNote)}` : ''} Once it arrives, confirm you received it.`;
      case 'delivered': return `The seller marked this order delivered. Confirm you received it, or report a problem before <strong>${esc(deadline)}</strong>. If you do nothing, the order completes automatically.`;
      case 'completed': return o.completedVia === 'auto' ? 'This order completed automatically after the protection period.' : o.completedVia === 'admin' ? 'Finds reviewed this order and marked it complete.' : 'You confirmed you received this order. Enjoy your find!';
      case 'disputed': return `You reported a problem${o.dispute?.reason ? ` (${esc((problemReasons.find(r => r[0] === o.dispute.reason) || [, 'other'])[1].toLowerCase())})` : ''}. The seller has been told. Contact them to sort it out: they can accept the return, or if you’re keeping the piece, withdraw your report to complete the order.`;
      case 'returned': return 'This order was returned. No sale took place.';
      case 'cancelled': return esc(cancelReasons[o.cancelReason] || 'This order was cancelled.');
      default: return '';
    }
  }

  function orderDetail(o) {
    const final = ['completed','returned','cancelled'].includes(o.status);
    const request = o.cancelRequest;
    const requestNote = request ? request.status === 'open' ? '<p class="order-note-line">You asked the seller to cancel. Waiting for their answer.</p>'
      : request.status === 'declined' ? `<p class="order-note-line">The seller declined your cancellation request${request.answer ? `: “${esc(request.answer)}”` : '.'}</p>` : '' : '';
    const resolution = o.dispute?.resolution ? `<p class="order-note-line">Resolution: “${esc(o.dispute.resolution)}”</p>` : o.statusNote && ['cancelled','returned'].includes(o.status) && o.cancelReason !== 'seller_timeout' ? `<p class="order-note-line">Note: “${esc(o.statusNote)}”</p>` : '';
    const a = o.actions || [];
    const actions = a.length ? `<div class="order-actions">
        ${a.includes('confirm') ? '<button type="button" class="order-button" data-act="confirm">I received my order</button>' : ''}
        ${a.includes('cancel') ? '<button type="button" class="button-secondary" data-act="cancel">Cancel order</button>' : ''}
        ${a.includes('request_cancel') ? '<button type="button" class="button-secondary" data-open="cancel-form">Ask the seller to cancel</button>' : ''}
        ${a.includes('report') ? '<button type="button" class="button-secondary" data-open="report-form">Report a problem</button>' : ''}
        ${a.includes('withdraw_report') ? '<button type="button" class="button-secondary" data-act="withdraw_report">Problem solved, withdraw report</button>' : ''}
      </div>
      ${a.includes('request_cancel') ? `<form class="finds-form order-subform" id="cancel-form" hidden>${field('Why do you want to cancel? <small>Optional</small>', '<textarea name="message" maxlength="500" rows="3"></textarea>')}<button class="order-button" data-act="request_cancel">Send request</button></form>` : ''}
      ${a.includes('report') ? `<form class="finds-form order-subform" id="report-form" hidden>${field('What went wrong?', `<select name="reason" required><option value="">Choose one</option>${problemReasons.map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>`)}${field('Tell us more', '<textarea name="message" maxlength="1000" rows="3" required minlength="5"></textarea>')}<button class="order-button" data-act="report">Report problem</button></form>` : ''}` : '';
    return `<article class="order-detail${final ? ' is-final' : ''}" data-status="${esc(o.status)}">
      <header class="order-detail-head">
        ${o.image ? `<img src="${esc(window.FINDS_PREVIEW(o.image))}" data-full="${esc(o.image)}" onerror="this.onerror=null;this.src=this.dataset.full" alt="" decoding="async">` : ''}
        <div><p class="order-detail-number">${esc(o.orderNumber)}</p><h2>${esc(o.productName)}</h2><p class="order-detail-meta">${esc(o.shopName)} · ${money(o.price)}</p></div>
        <span class="order-badge status-${esc(o.status)}">${esc(labels[o.status] || o.status)}</span>
      </header>
      ${['cancelled','returned'].includes(o.status) ? '' : timeline(o)}
      <p class="order-status-message">${statusMessage(o)}</p>
      ${requestNote}${resolution}
      ${actions}
      <dl class="confirm-list order-facts">
        <div><dt>Ordered</dt><dd>${esc(when(o.createdAt))}</dd></div>
        <div><dt>Delivery to ${esc(o.city)}</dt><dd>${!o.deliveryDays || o.deliveryDays === 'Not specified' ? 'The seller will confirm' : `${esc(o.deliveryDays)} days after payment`}</dd></div>
        ${o.paymentNote ? `<div><dt>Paying the seller</dt><dd dir="auto">${esc(o.paymentNote)}</dd></div>` : ''}
        ${o.shopInstagram ? `<div><dt>Seller</dt><dd><a href="https://instagram.com/${encodeURIComponent(o.shopInstagram)}" target="_blank" rel="noopener noreferrer">@${esc(o.shopInstagram)}</a></dd></div>` : ''}
      </dl>
      <p class="form-feedback" role="status" data-feedback></p>
    </article>`;
  }

  // act(kind, reason, message) performs the action and resolves to the updated order.
  function bindOrderDetail(container, o, act) {
    const out = container.querySelector('[data-feedback]');
    container.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      container.querySelectorAll('.order-subform').forEach(f => { f.hidden = f.id !== b.dataset.open || !f.hidden; });
      container.querySelector(`#${b.dataset.open}`)?.querySelector('select, textarea')?.focus();
    });
    container.querySelectorAll('[data-act]').forEach(b => b.onclick = async e => {
      e.preventDefault();
      const kind = b.dataset.act, form = b.closest('form');
      if (form && !form.reportValidity()) return;
      if (kind === 'cancel' && !await ask('Cancel this order?', 'The piece goes back on sale and the seller is told.', 'Cancel order', true)) return;
      if (kind === 'withdraw_report' && !await ask('Withdraw your problem report?', 'Do this only if the problem is sorted and you’re keeping the piece. Your order completes.', 'Withdraw report')) return;
      if (kind === 'confirm' && !await ask('Did you receive your order?', 'Confirm only if it arrived and you’re happy with it. This completes the order.', 'Yes, I received it')) return;
      b.disabled = true; setFeedback(out, 'Updating…', 'pending');
      try {
        const updated = await act(kind, form?.elements.reason?.value || null, form?.elements.message?.value || null);
        if (window.FINDS_INVALIDATE) window.FINDS_INVALIDATE();
        container.innerHTML = orderDetail(updated);
        bindOrderDetail(container, updated, act);
        setFeedback(container.querySelector('[data-feedback]'), {cancel:'Order cancelled.', request_cancel:'Request sent to the seller.', confirm:'Thanks! Your order is complete.', report:'Problem reported. The seller has been told.', withdraw_report:'Report withdrawn. Your order is complete.'}[kind], 'success');
      } catch (err) { setFeedback(out, err.message, 'error'); b.disabled = false; }
    });
  }

  async function buyerOrder(number) {
    if (!await session()) return null;
    const {data, error} = await c.rpc('buyer_orders');
    if (error) return null;
    return (data || []).find(o => o.orderNumber === number) || null;
  }
  const sendEmails = () => c.functions.invoke('orders', {body: {action: 'send-emails'}}).catch(() => {});
  const accountAct = number => async (kind, reason, message) => {
    const {data, error} = await c.rpc('buyer_order_action', {num: number, p_action: kind, p_reason: reason, p_message: message});
    if (error) throw rpcError(error);
    sendEmails();
    return data;
  };

  async function track(root, number = '') {
    number = String(number || '').toUpperCase();
    root.innerHTML = `<section class="checkout track-page"><div class="checkout-head"><h1>Track your order</h1><p>Enter the order number from your confirmation and the phone number you ordered with.</p></div><form id="track-form" class="finds-form form-narrow">${field('Order number', `<input name="number" value="${esc(number)}" placeholder="FN-00001" required pattern="[Ff][Nn]-[0-9]{5}" autocomplete="off" autocapitalize="characters" spellcheck="false">`)}${field('Phone number', `<input name="phone" type="tel" inputmode="tel" required autocomplete="tel" placeholder="01X XXXX XXXX">`)}<button class="order-button">Check status</button><p role="status" id="feedback" class="form-feedback"></p></form><div id="order-result"></div></section>`;
    const form = root.querySelector('#track-form'), output = root.querySelector('#order-result');
    const show = (o, act) => { form.hidden = true; output.innerHTML = `<div class="order-detail-wrap">${orderDetail(o)}</div><p class="track-again"><button type="button" class="text-button" id="track-another">Track another order</button></p>`; bindOrderDetail(output.querySelector('.order-detail-wrap'), o, act); root.querySelector('#track-another').onclick = () => { if (location.hash === '#/track') track(root); else location.hash = '#/track'; }; };
    if (number) {
      const mine = await buyerOrder(number);
      if (mine) { show(mine, accountAct(number)); return; }
    }
    form.onsubmit = async e => {
      e.preventDefault();
      const b = form.querySelector('button'), fb = form.querySelector('#feedback');
      b.disabled = true; setFeedback(fb, 'Checking…', 'pending');
      try {
        const num = form.elements.number.value.trim().toUpperCase(), phone = form.elements.phone.value;
        const o = await call({action:'track', orderNumber:num, phone});
        guestPhone = phone;
        setFeedback(fb, '');
        show(o, (kind, reason, message) => call({action:'buyer-action', orderNumber:num, phone:guestPhone, kind, reason, message}));
      } catch (err) { setFeedback(fb, err.message, 'error'); } finally { b.disabled = false; }
    };
  }

  function confirmation(root) {
    if (!result) {
      root.innerHTML = '<section class="checkout"><div class="state-panel"><h1>No order to show</h1><p>This page only shows right after placing an order. To check an existing order, use its order number and phone number.</p><a class="order-button inline-button" href="#/track">Track an order</a></div></section>';
      return;
    }
    const days = !result.deliveryDays || result.deliveryDays === 'Not specified' ? 'The seller will confirm your delivery time.' : `${esc(result.deliveryDays)} days after payment`;
    root.innerHTML = `<section class="checkout confirm-page"><div class="state-panel is-success"><p class="eyebrow">Order placed</p><h1>Order confirmed</h1><p class="order-number"><span>Your order number</span><strong>${esc(result.orderNumber)}</strong></p><p>The piece is reserved for you. Your order confirmation is on its way to <strong>${esc(result.email)}</strong>. ${esc(result.shopName)} will contact you to arrange payment and delivery.</p><p>${result.signedIn ? 'You’ll find this order in your account.' : 'Save your order number to track your order.'}</p><dl class="confirm-list"><div><dt>Piece</dt><dd>${esc(result.productName)}</dd></div><div><dt>Shop</dt><dd>${esc(result.shopName)}</dd></div><div><dt>Price</dt><dd>${money(result.price)}</dd></div><div><dt>Delivery to ${esc(result.city)}</dt><dd>${days}</dd></div>${result.paymentNote ? `<div><dt>Paying the seller</dt><dd>${esc(result.paymentNote)}</dd></div>` : ''}</dl><p class="field-hint">Changed your mind? You can cancel from the tracking page until the order is in transit.</p><div class="confirm-actions"><a class="order-button" href="#/track/${encodeURIComponent(result.orderNumber)}">Track this order</a></div></div></section>`;
  }

  async function order(root, id) {
    const p = window.FINDS_DATA.products.find(x => x.id === id);
    if (!p || p.status !== 'available') {
      root.innerHTML = `<section class="checkout"><div class="state-panel"><h1>No longer available</h1><p>${p ? `${esc(p.name)} has already been ordered. Every piece on Finds is one of a kind.` : 'This piece isn’t listed any more.'}</p><a class="order-button inline-button" href="#/items">Browse available pieces</a></div></section>`;
      return;
    }
    if (window.FINDS_DATA.orderingOpen === false) {
      root.innerHTML = `<section class="checkout"><a class="back-link" href="#/product/${encodeURIComponent(p.id)}">${back} Back to the piece</a><div class="state-panel"><h1>Ordering isn’t open yet</h1><p>Finds is in early preview. You can browse, save pieces and follow shops, and ordering opens soon.</p><a class="order-button inline-button" href="#/items">Browse available pieces</a></div></section>`;
      return;
    }
    const shop = window.FINDS_DATA.shops.find(s => s.id === p.shop);
    const s = await session();
    let profile = null, addresses = [];
    if (s) {
      const [pr, ad] = await Promise.all([c.from('profiles').select('role,full_name,phone').eq('id', s.user.id).maybeSingle(), c.from('buyer_addresses').select('*').order('is_default', {ascending:false}).order('created_at')]);
      profile = pr.data; addresses = ad.data || [];
    }
    const localPhone = ph => ph ? ph.replace(/^\+2/, '') : '';
    const addressFields = [['Area','address-level3'],['Street','address-line1'],['Building',''],['Floor',''],['Apartment',''],['Landmark','']];
    const required = k => ['area','street','building'].includes(k);
    root.innerHTML = `<section class="checkout"><a class="back-link" href="#/product/${encodeURIComponent(p.id)}">${back} Back to the piece</a><div class="checkout-head"><h1>Order this piece</h1><p>Tell the seller where it should go. Nothing is charged here: the seller contacts you to arrange payment and delivery.</p>${s ? '' : '<p class="field-hint">Ordering as a guest. <a href="#/account">Sign in</a> to save your details and see your orders in one place.</p>'}</div><div class="checkout-layout"><aside class="checkout-summary" aria-label="Your piece"><div class="summary-photo"><img src="${esc(window.FINDS_PREVIEW ? window.FINDS_PREVIEW(p.image) : p.image)}" data-full="${esc(p.image)}" onerror="this.onerror=null;this.src=this.dataset.full" onload="this.classList.add('is-loaded')" alt="" decoding="async"><span class="tag" aria-hidden="true"><b>${money(p.price)}</b>${p.size ? `<small>Size ${esc(p.size)}</small>` : ''}</span></div><div><p class="summary-shop" dir="auto">${esc(shop?.name || '')}</p><p class="summary-name">${esc(p.name)}</p><p class="summary-meta">${p.size ? `Size ${esc(p.size)}` : ''}</p><p class="summary-price">${money(p.price)}</p>${shop?.paymentNote ? `<p class="summary-meta"><strong>Payment:</strong> <span dir="auto">${esc(shop.paymentNote)}</span></p>` : ''}</div></aside><form id="order-form" class="finds-form"><fieldset><legend>Your details</legend><div class="form-grid">${field('Name', `<input name="name" required minlength="2" maxlength="120" autocomplete="name" value="${esc(profile?.full_name || '')}">`)}${field('Phone', `<input name="phone" type="tel" inputmode="tel" required autocomplete="tel" placeholder="01X XXXX XXXX" value="${esc(localPhone(profile?.phone))}">`)}${field('Email <small>for your order confirmation</small>', `<input name="email" type="email" required maxlength="254" autocomplete="email" value="${esc(s?.user?.email || '')}">`, ' field-wide')}</div></fieldset><fieldset><legend>Delivery address</legend>${addresses.length ? field('Saved address', `<select id="saved-address"><option value="">Enter a new address</option>${addresses.map(a => `<option value="${a.id}">${esc(a.label || a.area)} · ${esc(a.street)}, ${esc(a.city)}</option>`).join('')}</select>`, ' field-wide') : ''}<div class="form-grid">${field('City / governorate', `<select name="city" required><option value="">Choose city</option>${cities.map(x => `<option>${esc(x)}</option>`).join('')}</select>`, ' field-wide')}${addressFields.map(([x, ac]) => field(`${x}${required(x.toLowerCase()) ? '' : ' <small>Optional</small>'}`, `<input name="${x.toLowerCase()}"${required(x.toLowerCase()) ? ' required' : ''} maxlength="150"${ac ? ` autocomplete="${ac}"` : ''}>`)).join('')}</div>${s ? '<label class="check-row"><input name="save" type="checkbox"><span>Save this address to my account</span></label>' : ''}</fieldset><fieldset><legend>Delivery location <small>Optional</small></legend><p class="field-hint">A map pin helps the courier find your door. It’s shared only with the seller of this piece. You can skip it and use the written address.</p><div class="pin-actions"><button type="button" id="location" class="button-secondary">Use my location</button><button type="button" id="pick-map" class="button-secondary">Choose on the map</button></div><div id="pin-panel" class="pin-panel" hidden><div id="pin-map" class="pin-map" aria-label="Map: drag the pin or tap the map to move it"></div><div class="pin-actions"><button type="button" id="pin-confirm" class="button-secondary">Confirm this location</button><button type="button" id="pin-remove" class="text-button">Remove pin</button></div></div><p id="location-message" class="field-hint" role="status"></p></fieldset><div class="order-rules"><p><strong>Before you order:</strong> you pay the seller directly. Your order is confirmed as soon as you place it. You can cancel it until it’s in transit. After the seller marks your order delivered, you have 3 days to confirm or report a problem.</p></div><label class="check-row"><input name="consent" type="checkbox" required><span>I agree that my name, phone and address are shared with the seller to deliver my order, and that Finds emails me about it.</span></label><button class="order-button">Place order</button><p id="feedback" role="status" class="form-feedback"></p></form></div></section>`;
    const f = root.querySelector('#order-form');
    const fill = a => { f.elements.city.value = a?.city || ''; addressKeys.forEach(k => { f.elements[k].value = a?.[k] || ''; }); if (f.elements.save) f.elements.save.checked = false; };
    const saved = root.querySelector('#saved-address');
    if (saved) { saved.onchange = () => fill(addresses.find(a => String(a.id) === saved.value)); saved.value = String(addresses[0].id); fill(addresses[0]); }
    let pin = null, map = null, marker = null;
    const requestKey = crypto.randomUUID();
    const panel = root.querySelector('#pin-panel'), msg = root.querySelector('#location-message');
    const note = (text, state = '') => { msg.textContent = text; msg.className = `field-hint${state ? ` is-${state}` : ''}`; };
    const centers = {Alexandria: [31.2001, 29.9187], Cairo: [30.0444, 31.2357], Giza: [30.0131, 31.2089]};
    const loadMap = () => window.L ? Promise.resolve() : new Promise((ok, bad) => {
      const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/leaflet/leaflet.css'; document.head.appendChild(css);
      const js = document.createElement('script'); js.src = 'vendor/leaflet/leaflet.js'; js.onload = ok; js.onerror = bad; document.head.appendChild(js);
    });
    const moved = () => { pin = null; note('Pin moved. Confirm this location to use it.'); };
    async function openMap(lat, lng, zoom) {
      try { await loadMap(); } catch { note('The map couldn’t load. You can continue with your written address.'); return false; }
      panel.hidden = false;
      if (!map) {
        map = L.map(root.querySelector('#pin-map'), {scrollWheelZoom: false});
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
        marker = L.marker([lat, lng], {draggable: true, title: 'Delivery location'}).addTo(map);
        marker.on('dragend', moved);
        map.on('click', e => { marker.setLatLng(e.latlng); moved(); });
      } else marker.setLatLng([lat, lng]);
      map.setView([lat, lng], zoom); setTimeout(() => map.invalidateSize(), 0);
      pin = null; return true;
    }
    root.querySelector('#location').onclick = () => {
      if (!navigator.geolocation) { note('Your browser can’t share its location. Choose on the map or use your written address.'); return; }
      note('Asking your browser for your location…');
      navigator.geolocation.getCurrentPosition(async pos => {
        if (await openMap(pos.coords.latitude, pos.coords.longitude, 17))
          note(pos.coords.accuracy > 100 ? `This is approximate (about ${Math.round(pos.coords.accuracy)} m). Drag the pin to your building, then confirm.` : 'Check the pin, drag it if needed, then confirm.');
      }, () => note('Location wasn’t shared. Choose on the map or use your written address.'), {timeout: 10000, enableHighAccuracy: true});
    };
    root.querySelector('#pick-map').onclick = async () => {
      const c = centers[f.elements.city.value];
      if (await openMap(...(c || [30.6, 30.9]), c ? 13 : 6)) note('Tap the map or drag the pin to your building, then confirm.');
    };
    root.querySelector('#pin-confirm').onclick = () => {
      const {lat, lng} = marker.getLatLng();
      pin = `https://www.google.com/maps?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
      note('Location confirmed. The seller will see this pin with your address.', 'success');
    };
    root.querySelector('#pin-remove').onclick = () => { pin = null; panel.hidden = true; note('Pin removed. Your written address will be used.'); };
    f.onsubmit = async e => {
      e.preventDefault();
      const button = f.querySelector('button:not([type])'), out = f.querySelector('#feedback');
      if (!panel.hidden && !pin) { setFeedback(out, 'Confirm the map pin, or remove it, before placing your order.', 'error'); return; }
      button.disabled = true; setFeedback(out, 'Placing order…', 'pending');
      try {
        const address = addressKeys.filter(k => f.elements[k].value.trim()).map(k => `${k[0].toUpperCase() + k.slice(1)}: ${f.elements[k].value.trim()}`).join(', ');
        result = await call({action:'place', productId:id, name:f.elements.name.value, phone:f.elements.phone.value, email:f.elements.email.value.trim(), city:f.elements.city.value, address, mapLink:pin, requestKey, consent:f.elements.consent.checked});
        result = {...result, productName:result.productName || p.name, shopName:result.shopName || shop?.name || '', price:result.price ?? p.price, city:result.city || f.elements.city.value, signedIn:!!s};
        if (s && f.elements.save?.checked) {
          const row = {city:f.elements.city.value}; addressKeys.forEach(k => { row[k] = f.elements[k].value.trim(); });
          row.is_default = !addresses.length;
          await c.from('buyer_addresses').insert(row);
        }
        if (s && profile?.role === 'buyer' && (!profile.full_name || !profile.phone)) await c.rpc('buyer_save_profile', {p_name: profile.full_name || f.elements.name.value, p_phone: profile.phone || f.elements.phone.value});
        if (window.FINDS_INVALIDATE) window.FINDS_INVALIDATE();
        location.hash = '#/order-confirmation';
      } catch (err) { setFeedback(out, err.message, 'error'); button.disabled = false; }
    };
  }

  window.FINDS_ORDERS = {order, track, confirmation, orderDetail, bindOrderDetail, labels, accountAct};
})();
