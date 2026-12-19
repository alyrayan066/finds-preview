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

  const whenLong = d => d ? new Date(d).toLocaleString((window.FINDS_I18N?.locale || 'en-GB'), {weekday:'short', day:'numeric', month:'short', hour:'numeric', minute:'2-digit'}) : '';
  const copyButton = (value, what) => `<button type="button" class="copy-button" data-copy="${esc(value)}" data-copy-what="${esc(what)}">Copy</button>`;
  // The InstaPay address and amount, each with a Copy button.
  const payLines = (address, price) => `<dl class="pay-lines"><div><dt>InstaPay address</dt><dd><span dir="ltr">${esc(address)}</span>${copyButton(address, 'InstaPay address')}</dd></div><div><dt>Amount</dt><dd><span>${money(price)}</span>${copyButton(String(price), 'amount')}</dd></div></dl>`;
  const bindCopy = container => container.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; window.FINDS_UI?.toast(b.dataset.copyWhat === 'amount' ? 'Amount copied.' : 'InstaPay address copied.'); setTimeout(() => { b.textContent = 'Copy'; }, 2000); }
    catch { window.FINDS_UI?.toast('Copy failed. Select and copy it instead.', 'error'); }
  });
  const labels = {confirmed:'Confirmed', preparing:'Preparing', shipped:'In transit', delivered:'Delivered', completed:'Completed', disputed:'Problem reported', returned:'Returned', cancelled:'Cancelled'};
  const cancelReasons = {buyer_cancelled:'You cancelled this order.', buyer_unreachable:'The seller couldn’t reach you.', buyer_refused_delivery:'The delivery was refused.', item_unavailable:'The seller no longer has this piece.', seller_timeout:'The seller didn’t respond in time, so it was cancelled automatically.', payment_timeout:'The InstaPay payment wasn’t confirmed within 24 hours, so the order was cancelled and the piece went back on sale.', admin:'Finds cancelled this order.', legacy:'This order was cancelled.', other:'The seller cancelled this order.'};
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
    const deadline = whenLong(o.protectionEndsAt), instapay = o.payment?.method === 'instapay';
    switch (o.status) {
      case 'confirmed': return instapay ? (o.payment?.buyerPaidAt && !o.payment?.missingAt ? 'You told the seller you paid. Your order goes ahead as soon as they confirm the money arrived.' : 'The piece is reserved for you. Pay by InstaPay below, then tap “I’ve paid”. Your order goes ahead once the seller confirms the payment.') : 'Your order is confirmed and the piece is reserved for you. You pay cash on delivery. The seller will contact you to arrange delivery.';
      case 'preparing': return instapay ? 'The seller received your payment and is preparing your order. They’ll contact you to arrange delivery.' : 'The seller is preparing your order. They’ll contact you to arrange delivery. You pay cash on delivery.';
      case 'shipped': return `Your order is on its way${o.courier ? ` with ${esc(o.courier)}` : ''}.${o.trackingNote ? ` ${esc(o.trackingNote)}` : ''} Once it arrives, confirm you received it.`;
      case 'delivered': return `The seller marked this order delivered. Confirm you received it, or report a problem before <strong>${esc(deadline)}</strong>. If you do nothing, the order completes automatically.`;
      case 'completed': return o.completedVia === 'auto' ? 'This order completed automatically after the protection period.' : o.completedVia === 'admin' ? 'Finds reviewed this order and marked it complete.' : 'You confirmed you received this order. Enjoy your find!';
      case 'disputed': return `You reported a problem${o.dispute?.reason ? ` (${esc((problemReasons.find(r => r[0] === o.dispute.reason) || [, 'other'])[1].toLowerCase())})` : ''}. The seller has been told. Contact them to sort it out: they can accept the return, or if you’re keeping the piece, withdraw your report to complete the order.`;
      case 'returned': return 'This order was returned. No sale took place.';
      case 'cancelled': return esc(cancelReasons[o.cancelReason] || 'This order was cancelled.');
      default: return '';
    }
  }

  // InstaPay orders: the address to pay, "I've paid", and where the payment stands.
  function paymentPanel(o) {
    const pay = o.payment || {};
    if (pay.method !== 'instapay' || o.status !== 'confirmed' || pay.confirmedAt) return '';
    const due = `<p class="pay-due"><span>Pay before</span> <strong>${esc(whenLong(pay.dueAt))}</strong></p><p class="pay-due-note">If the seller hasn’t confirmed your payment by then, the order is cancelled.</p>`;
    if (pay.buyerPaidAt && !pay.missingAt) return `<section class="pay-panel is-waiting" aria-label="Payment"><h3>Waiting for the seller to confirm your payment</h3><p>You told them you paid. They check their InstaPay account and confirm once the money is there.</p>${pay.reference ? `<p>Reference: <span dir="ltr">${esc(pay.reference)}</span></p>` : ''}${due}</section>`;
    return `<section class="pay-panel" aria-label="Payment"><h3>Pay by InstaPay</h3>
      ${pay.missingAt ? '<p class="pay-missing">The seller hasn’t received your payment yet. Check the transfer in your InstaPay app. If it went through, tap “I’ve paid” again and add the reference number.</p>' : '<p>Send the exact amount from your InstaPay app, then come back and tap “I’ve paid”.</p>'}
      ${pay.instapayAddress ? payLines(pay.instapayAddress, o.price) : ''}${due}
      ${(o.actions || []).includes('mark_paid') ? `<form class="finds-form pay-form" id="paid-form">${field('Transfer reference <small>Optional</small>', '<input name="message" maxlength="100" dir="ltr" autocomplete="off" placeholder="From your InstaPay receipt">')}<button class="order-button" data-act="mark_paid">I’ve paid</button></form>` : ''}
    </section>`;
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
      ${paymentPanel(o)}
      ${actions}
      <dl class="confirm-list order-facts">
        <div><dt>Ordered</dt><dd>${esc(when(o.createdAt))}</dd></div>
        <div><dt>Payment</dt><dd>${o.payment?.method === 'instapay' ? (o.payment.confirmedAt ? `<span>InstaPay, received</span> <span class="pay-when">${esc(when(o.payment.confirmedAt))}</span>` : '<span>InstaPay</span>') : 'Cash on delivery'}</dd></div>
        <div><dt>Delivery to ${esc(o.city)}</dt><dd>${!o.deliveryDays || o.deliveryDays === 'Not specified' ? 'The seller will confirm' : `${esc(o.deliveryDays)} days`}</dd></div>
        ${o.paymentNote ? `<div><dt>Note from the seller</dt><dd dir="auto">${esc(o.paymentNote)}</dd></div>` : ''}
        ${o.shopInstagram ? `<div><dt>Seller</dt><dd><a href="https://instagram.com/${encodeURIComponent(o.shopInstagram)}" target="_blank" rel="noopener noreferrer">@${esc(o.shopInstagram)}</a></dd></div>` : ''}
      </dl>
      <p class="form-feedback" role="status" data-feedback></p>
    </article>`;
  }

  // act(kind, reason, message) performs the action and resolves to the updated order.
  function bindOrderDetail(container, o, act) {
    const out = container.querySelector('[data-feedback]');
    bindCopy(container);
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
      if (kind === 'mark_paid' && !await ask('Did you send the payment?', 'Tap this only after the InstaPay transfer went through. The seller then checks their account and confirms.', 'Yes, I’ve paid')) return;
      if (kind === 'confirm' && !await ask('Did you receive your order?', 'Confirm only if it arrived and you’re happy with it. This completes the order.', 'Yes, I received it')) return;
      b.disabled = true; setFeedback(out, 'Updating…', 'pending');
      try {
        const updated = await act(kind, form?.elements.reason?.value || null, form?.elements.message?.value || null);
        if (window.FINDS_INVALIDATE) window.FINDS_INVALIDATE();
        container.innerHTML = orderDetail(updated);
        bindOrderDetail(container, updated, act);
        setFeedback(container.querySelector('[data-feedback]'), {cancel:'Order cancelled.', request_cancel:'Request sent to the seller.', confirm:'Thanks! Your order is complete.', report:'Problem reported. The seller has been told.', withdraw_report:'Report withdrawn. Your order is complete.', mark_paid:'Thanks. The seller has been told and confirms once the money arrives.'}[kind], 'success');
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
    root.innerHTML = `<section class="checkout track-page"><div class="checkout-head"><h1>Track your order</h1><p>Enter the order number from your confirmation and the phone number you ordered with.</p></div><form id="track-form" class="finds-form form-narrow">${field('Order number', `<input name="number" value="${esc(number)}" placeholder="FN-00001" required pattern="[Ff][Nn]-[0-9]{5}" autocomplete="off" autocapitalize="characters" spellcheck="false">`)}${field('Mobile number', window.FINDS_PHONE.input({required: true}))}<button class="order-button">Check status</button><p role="status" id="feedback" class="form-feedback"></p></form><div id="order-result"></div></section>`;
    const form = root.querySelector('#track-form'), output = root.querySelector('#order-result'); window.FINDS_PHONE.bind(form);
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
        const num = form.elements.number.value.trim().toUpperCase(), phone = window.FINDS_PHONE.value(form.elements.phone.value);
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
    if (result.orders && (result.orders.length > 1 || result.failed?.length)) { confirmationMany(root); return; }
    const days = !result.deliveryDays || result.deliveryDays === 'Not specified' ? 'The seller will confirm your delivery time.' : `${esc(result.deliveryDays)} days`;
    const instapay = result.paymentMethod === 'instapay';
    const track = `#/track/${encodeURIComponent(result.orderNumber)}`;
    const pay = instapay
      ? `<section class="pay-panel" aria-label="Payment"><h3>Now pay by InstaPay</h3><p>Send the exact amount from your InstaPay app, then open your order and tap “I’ve paid”. The seller confirms once the money arrives.</p>${result.instapayAddress ? payLines(result.instapayAddress, result.price) : ''}<p class="pay-due"><span>Pay before</span> <strong>${esc(whenLong(result.paymentDueAt))}</strong></p><p class="pay-due-note">If the seller hasn’t confirmed your payment by then, the order is cancelled.</p></section>`
      : '';
    root.innerHTML = `<section class="checkout confirm-page"><div class="state-panel is-success"><p class="eyebrow">Order placed</p><h1>${instapay ? 'Piece reserved' : 'Order confirmed'}</h1><p class="order-number"><span>Your order number</span><strong>${esc(result.orderNumber)}</strong></p><p>The piece is reserved for you. Your order confirmation is on its way to <strong>${esc(result.email)}</strong>.</p>${instapay ? '' : '<p>You pay cash on delivery. The seller will contact you to arrange delivery.</p>'}${pay}<p>${result.signedIn ? 'You’ll find this order in your account.' : 'Save your order number to track your order.'}</p><dl class="confirm-list"><div><dt>Piece</dt><dd>${esc(result.productName)}</dd></div><div><dt>Shop</dt><dd>${esc(result.shopName)}</dd></div><div><dt>Price</dt><dd>${money(result.price)}</dd></div><div><dt>Payment</dt><dd>${instapay ? 'InstaPay' : 'Cash on delivery'}</dd></div><div><dt>Delivery to ${esc(result.city)}</dt><dd>${days}</dd></div>${result.paymentNote ? `<div><dt>Note from the seller</dt><dd>${esc(result.paymentNote)}</dd></div>` : ''}</dl><p class="field-hint">${instapay ? 'Changed your mind? You can cancel from your order page until the seller confirms your payment.' : 'Changed your mind? You can cancel from the tracking page until the order is in transit.'}</p><div class="confirm-actions"><a class="order-button" href="${track}">${instapay ? 'Open your order' : 'Track this order'}</a></div></div></section>`;
    bindCopy(root);
  }

  // order(root, id) checks out one piece; order(root, ids) checks out pieces from the bag, all from one shop.
  // Each piece is still its own order, placed through the same server checks and reservation.
  // Several orders placed together from the bag (one per piece, all from one shop).
  function confirmationMany(root) {
    const list = result.orders, failed = result.failed || [], first = list[0];
    const instapay = first.paymentMethod === 'instapay';
    const days = !first.deliveryDays || first.deliveryDays === 'Not specified' ? 'The seller will confirm your delivery time.' : `${esc(first.deliveryDays)} days`;
    const orders = list.map(o => `<li class="confirm-order">
        <div class="confirm-order-head"><div><p class="order-detail-number">${esc(o.orderNumber)}</p><p class="confirm-order-name" dir="auto">${esc(o.productName)}</p></div><p class="confirm-order-price">${money(o.price)}</p></div>
        ${instapay && o.instapayAddress ? `${payLines(o.instapayAddress, o.price)}<p class="pay-due"><span>Pay before</span> <strong>${esc(whenLong(o.paymentDueAt))}</strong></p>` : ''}
        <a class="text-button" href="#/track/${encodeURIComponent(o.orderNumber)}">${instapay ? 'Open this order' : 'Track this order'}</a>
      </li>`).join('');
    const notPlaced = failed.length ? `<section class="confirm-failed" aria-label="Not ordered"><h3>${failed.length === 1 ? 'One piece wasn’t ordered' : `${failed.length} pieces weren’t ordered`}</h3><ul>${failed.map(x => `<li><b dir="auto">${esc(x.name)}</b> <span>${esc(x.message)}</span></li>`).join('')}</ul><p>Pieces that are still available stay in your bag.</p><a class="button-secondary inline-button" href="#/bag">Open your bag</a></section>` : '';
    root.innerHTML = `<section class="checkout confirm-page"><div class="state-panel is-success"><p class="eyebrow">${list.length === 1 ? 'Order placed' : `${list.length} orders placed`}</p><h1>${list.length === 1 ? (instapay ? 'Piece reserved' : 'Order confirmed') : (instapay ? 'Pieces reserved' : 'Orders confirmed')}</h1>
      <p>${list.length === 1 ? 'The piece is reserved for you.' : 'Your pieces are reserved for you. Each one is its own order with its own number.'} Confirmations are on their way to <strong>${esc(first.email)}</strong>.</p>
      ${instapay ? `<p>Now pay each order by InstaPay: send the exact amount from your InstaPay app, then open the order and tap “I’ve paid”. The seller confirms each payment once the money arrives.</p><p class="pay-due-note">If the seller hasn’t confirmed a payment in time, that order is cancelled.</p>` : '<p>You pay cash on delivery. The seller will contact you to arrange delivery.</p>'}
      <ul class="confirm-orders">${orders}</ul>
      ${notPlaced}
      <p>${first.signedIn ? 'You’ll find these orders in your account.' : 'Save your order numbers to track your orders.'}</p>
      <dl class="confirm-list"><div><dt>Shop</dt><dd>${esc(first.shopName)}</dd></div><div><dt>Payment</dt><dd>${instapay ? 'InstaPay' : 'Cash on delivery'}</dd></div><div><dt>Delivery to ${esc(first.city)}</dt><dd>${days}</dd></div>${first.paymentNote ? `<div><dt>Note from the seller</dt><dd>${esc(first.paymentNote)}</dd></div>` : ''}</dl>
      <p class="field-hint">${instapay ? 'Changed your mind? You can cancel an order from its page until the seller confirms your payment.' : 'Changed your mind? You can cancel an order from its tracking page until it’s in transit.'}</p>
      ${first.signedIn ? '<div class="confirm-actions"><a class="order-button" href="#/account">Go to your orders</a></div>' : ''}</div></section>`;
    bindCopy(root);
  }

  async function order(root, which) {
    const fromBag = Array.isArray(which);
    const find = id => window.FINDS_DATA.products.find(x => x.id === id);
    const pieces = fromBag ? which.map(find).filter(x => x && x.status === 'available') : [find(which)];
    const p = pieces[0];
    const backHref = fromBag ? '#/bag' : `#/product/${encodeURIComponent(which)}`;
    const backLink = `<a class="back-link" href="${backHref}">${back} ${fromBag ? 'Back to your bag' : 'Back to the piece'}</a>`;
    if (fromBag && !p) {
      root.innerHTML = `<section class="checkout">${backLink}<div class="state-panel"><h1>Nothing to order here</h1><p>The pieces from this shop in your bag are no longer available. Every piece on Finds is one of a kind.</p><a class="order-button inline-button" href="#/bag">Back to your bag</a></div></section>`;
      return;
    }
    if (!p || p.status !== 'available') {
      root.innerHTML = `<section class="checkout"><div class="state-panel"><h1>No longer available</h1><p>${p ? `${esc(p.name)} has already been ordered. Every piece on Finds is one of a kind.` : 'This piece isn’t listed any more.'}</p><a class="order-button inline-button" href="#/items">Browse available pieces</a></div></section>`;
      return;
    }
    if (window.FINDS_DATA.orderingOpen === false) {
      root.innerHTML = `<section class="checkout">${backLink}<div class="state-panel"><h1>Ordering isn’t open yet</h1><p>Finds is in early preview. You can browse, save pieces and follow shops, and ordering opens soon.</p><a class="order-button inline-button" href="#/items">Browse available pieces</a></div></section>`;
      return;
    }
    const many = pieces.length > 1;
    const total = pieces.reduce((n, x) => n + Number(x.price || 0), 0);
    const shop = window.FINDS_DATA.shops.find(s => s.id === p.shop);
    // Ways to pay this shop takes. Cash on delivery comes first when both are offered.
    const ways = [shop?.acceptsCod !== false && 'cod', shop?.acceptsInstapay && 'instapay'].filter(Boolean);
    if (!ways.length) ways.push('cod');
    const s = await session();
    let profile = null, addresses = [];
    if (s) {
      const [pr, ad] = await Promise.all([c.from('profiles').select('role,full_name,phone').eq('id', s.user.id).maybeSingle(), c.from('buyer_addresses').select('*').order('is_default', {ascending:false}).order('created_at')]);
      profile = pr.data; addresses = ad.data || [];
    }
    const P = window.FINDS_PHONE;
    const input = (name, {label, required = false, placeholder = '', ac = '', wide = false, max = 150} = {}) => field(`${label}${required ? '' : ' <small>Optional</small>'}`, `<input name="${name}"${required ? ' required' : ''} maxlength="${max}"${ac ? ` autocomplete="${ac}"` : ''}${placeholder ? ` placeholder="${esc(placeholder)}"` : ''}>`, wide ? ' field-wide' : '');
    const savedList = addresses.length ? `<div class="saved-addresses" role="radiogroup" aria-label="Saved addresses">${addresses.map((a, i) => `<label class="saved-address"><input type="radio" name="saved-address" value="${a.id}"${i ? '' : ' checked'}><span><b>${esc(a.label || 'Address')}</b><small>${esc([a.area, a.street, a.building && `Bldg ${a.building}`].filter(Boolean).join(', '))} · ${esc(a.city)}</small></span></label>`).join('')}<label class="saved-address is-new"><input type="radio" name="saved-address" value=""><span><b>Use a new address</b></span></label></div>` : '';
    const photo = x => `<img src="${esc(window.FINDS_PREVIEW ? window.FINDS_PREVIEW(x.image) : x.image)}" data-full="${esc(x.image)}" onerror="this.onerror=null;this.src=this.dataset.full" onload="this.classList.add('is-loaded')" alt="" decoding="async">`;
    const summary = many
      ? `<aside class="checkout-summary is-many" aria-label="Your pieces"><p class="summary-shop" dir="auto">${esc(shop?.name || '')}</p><ul class="summary-pieces">${pieces.map(x => `<li><span class="summary-thumb">${photo(x)}</span><span class="summary-piece"><span class="summary-name" dir="auto">${esc(x.name)}</span>${x.size ? `<span class="summary-meta">Size ${esc(x.size)}</span>` : ''}</span><span class="summary-piece-price">${money(x.price)}</span></li>`).join('')}</ul><dl class="summary-lines"><div><dt>${pieces.length} pieces</dt><dd>${money(total)}</dd></div><div><dt>Delivery</dt><dd>Set by the seller</dd></div><div class="summary-total"><dt>Total, paid to the seller</dt><dd>${money(total)} + delivery</dd></div></dl><p class="summary-pay">Each piece is placed as its own order, with its own order number.</p>${shop?.paymentNote ? `<p class="summary-pay"><strong>Note from the seller:</strong> <span dir="auto">${esc(shop.paymentNote)}</span></p>` : ''}</aside>`
      : `<aside class="checkout-summary" aria-label="Your piece"><div class="summary-photo">${photo(p)}</div><div class="summary-copy"><p class="summary-shop" dir="auto">${esc(shop?.name || '')}</p><p class="summary-name" dir="auto">${esc(p.name)}</p>${p.size ? `<p class="summary-meta">Size ${esc(p.size)}</p>` : ''}<p class="summary-price">${money(p.price)}</p></div><dl class="summary-lines"><div><dt>Piece</dt><dd>${money(p.price)}</dd></div><div><dt>Delivery</dt><dd>Set by the seller</dd></div><div class="summary-total"><dt>Total, paid to the seller</dt><dd>${money(p.price)} + delivery</dd></div></dl>${shop?.paymentNote ? `<p class="summary-pay"><strong>Note from the seller:</strong> <span dir="auto">${esc(shop.paymentNote)}</span></p>` : ''}</aside>`;
    root.innerHTML = `<section class="checkout checkout-order">${backLink}
      <div class="checkout-head"><h1>Checkout</h1><p>Nothing is charged here. You pay the seller directly, by ${ways.length > 1 ? 'cash on delivery or InstaPay' : ways[0] === 'instapay' ? 'InstaPay' : 'cash on delivery'}.</p></div>
      <div class="checkout-layout">
        ${summary}
        <form id="order-form" class="finds-form checkout-form">
          ${s ? '' : '<p class="checkout-guest">Ordering as a guest. <a href="#/account">Sign in</a> to use your saved details.</p>'}
          <fieldset class="checkout-step"><legend>Contact</legend>
            ${field('Full name', `<input name="name" required minlength="2" maxlength="120" autocomplete="name" placeholder="As the courier should ask for you" value="${esc(profile?.full_name || '')}">`)}
            ${field('Mobile number', P.input({required: true, value: profile?.phone || ''}))}<p class="field-hint field-tight">The seller calls or messages you on this number to arrange delivery.</p>
            ${field('Email', `<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com" value="${esc(s?.user?.email || '')}">`)}<p class="field-hint field-tight">Your order confirmation and updates go here.</p>
          </fieldset>
          <fieldset class="checkout-step"><legend>Delivery address</legend>
            ${savedList}
            <div class="address-fields" id="address-fields">
              <div class="form-grid">${field('Governorate', `<select name="city" required autocomplete="address-level1"><option value="">Choose</option>${cities.map(x => `<option>${esc(x)}</option>`).join('')}</select>`)}${input('area', {label: 'Area / district', required: true, placeholder: 'e.g. Smouha', ac: 'address-level2'})}</div>
              ${input('street', {label: 'Street', required: true, placeholder: 'Street name and number', ac: 'address-line1'})}
              <div class="form-grid form-grid-3">${input('building', {label: 'Building', required: true, placeholder: 'No. or name'})}${input('floor', {label: 'Floor'})}${input('apartment', {label: 'Apartment'})}</div>
              ${input('landmark', {label: 'Landmark', placeholder: 'e.g. next to the pharmacy'})}
              ${s ? '<label class="check-row"><input name="save" type="checkbox"><span>Save this address to my account</span></label>' : ''}
            </div>
            <div class="pin-block"><div class="pin-head"><p><b>Map pin</b> <small>Optional</small></p><p class="field-hint">Helps the courier find your door. Shared only with this seller.</p></div><div class="pin-actions"><button type="button" id="location" class="button-secondary is-small">Use my location</button><button type="button" id="pick-map" class="button-secondary is-small">Choose on the map</button></div><div id="pin-panel" class="pin-panel" hidden><div id="pin-map" class="pin-map" aria-label="Map: drag the pin or tap the map to move it"></div><div class="pin-actions"><button type="button" id="pin-confirm" class="button-secondary is-small">Confirm this location</button><button type="button" id="pin-remove" class="text-button">Remove pin</button></div></div><p id="location-message" class="field-hint" role="status"></p></div>
          </fieldset>
          <fieldset class="checkout-step"><legend>Payment</legend>
            <div class="saved-addresses pay-options" role="radiogroup" aria-label="How you’ll pay">${ways.map((w, i) => `<label class="saved-address"><input type="radio" name="payment" value="${w}"${i ? '' : ' checked'}><span>${w === 'instapay' ? '<b>InstaPay</b><small>Pay within 24 hours of ordering. You get the seller’s InstaPay address as soon as you place the order.</small>' : '<b>Cash on delivery</b><small>Pay when your order arrives.</small>'}</span></label>`).join('')}</div>
          </fieldset>
          <div class="checkout-place">
            <ul class="order-rules"><li>You pay the seller directly. Finds never handles your money.</li>${many ? '<li>Each piece is its own order. With InstaPay, you pay each one separately within 24 hours.</li><li>Finds limits how many open orders one phone number can have. If you reach the limit, the other pieces stay in your bag.</li>' : ''}<li>The piece is reserved as soon as you place your order. You can cancel until it’s in transit, or with InstaPay, until the seller confirms your payment.</li><li>After delivery you have 3 days to confirm it or report a problem.</li></ul>
            <label class="check-row"><input name="consent" type="checkbox" required><span>I agree that my name, phone and address are shared with the seller to deliver my order, and that Finds emails me about it.</span></label>
            <button class="order-button">${many ? `Place ${pieces.length} orders` : 'Place order'}</button><p id="feedback" role="status" class="form-feedback"></p>
          </div>
        </form>
      </div></section>`;
    const f = root.querySelector('#order-form');
    const fill = a => { f.elements.city.value = a?.city || ''; addressKeys.forEach(k => { f.elements[k].value = a?.[k] || ''; }); if (f.elements.save) f.elements.save.checked = false; };
    const fields = root.querySelector('#address-fields');
    const choose = id => { const a = addresses.find(x => String(x.id) === id); fill(a); fields.hidden = !!a; if (!a) f.elements.city.focus(); };
    root.querySelectorAll('input[name="saved-address"]').forEach(r => r.onchange = () => choose(r.value));
    if (addresses.length) { fill(addresses[0]); fields.hidden = true; }
    P.bind(f);
    // A saved address missing a required detail opens the fields, so the browser can point at it.
    f.querySelector('.order-button').addEventListener('click', () => { if (fields.hidden && [...fields.querySelectorAll('input,select')].some(x => !x.checkValidity())) fields.hidden = false; });
    let pin = null, map = null, marker = null;
    // One key per piece, kept for this page, so a retry after a dropped connection never orders twice.
    const keys = new Map(pieces.map(x => [x.id, crypto.randomUUID()]));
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
      button.disabled = true; setFeedback(out, many ? 'Placing your orders…' : 'Placing order…', 'pending');
      try {
        const address = addressKeys.filter(k => f.elements[k].value.trim()).map(k => `${k[0].toUpperCase() + k.slice(1)}: ${f.elements[k].value.trim()}`).join(', ');
        const base = {action:'place', name:f.elements.name.value, phone:P.value(f.elements.phone.value), email:f.elements.email.value.trim(), city:f.elements.city.value, address, mapLink:pin, consent:f.elements.consent.checked, paymentMethod:(f.querySelector('input[name="payment"]:checked') || {}).value || ways[0]};
        const placed = [], failed = [];
        for (const x of pieces) {
          if (failed.length && !failed[failed.length - 1].pieceOnly) { failed.push({piece:x, message:failed[failed.length - 1].message}); continue; }
          try {
            const r = await call({...base, productId:x.id, requestKey:keys.get(x.id)});
            placed.push({...r, pieceId:x.id, productName:r.productName || x.name, shopName:r.shopName || shop?.name || '', price:r.price ?? x.price, city:r.city || f.elements.city.value, signedIn:!!s});
          } catch (err) {
            // A piece someone else just ordered doesn't stop the rest. Anything else (phone limit, details, ordering paused) would fail them all.
            failed.push({piece:x, message:err.message, pieceOnly:/no longer available/i.test(err.message)});
          }
        }
        if (!placed.length) throw new Error(failed[0]?.message || 'Unable to place order. Check your details and try again.');
        window.FINDS_CART?.remove(placed.map(r => r.pieceId));
        result = many || fromBag ? {...placed[0], orders:placed, failed:failed.map(x => ({name:x.piece.name, id:x.piece.id, message:x.message}))} : placed[0];
        if (s && f.elements.save?.checked) {
          const row = {city:f.elements.city.value}; addressKeys.forEach(k => { row[k] = f.elements[k].value.trim(); });
          row.is_default = !addresses.length;
          await c.from('buyer_addresses').insert(row);
        }
        if (s && profile?.role === 'buyer' && (!profile.full_name || !profile.phone)) await c.rpc('buyer_save_profile', {p_name: profile.full_name || f.elements.name.value, p_phone: profile.phone || P.value(f.elements.phone.value)});
        if (window.FINDS_INVALIDATE) window.FINDS_INVALIDATE();
        location.hash = '#/order-confirmation';
      } catch (err) { setFeedback(out, err.message, 'error'); button.disabled = false; }
    };
  }

  window.FINDS_ORDERS = {order, track, confirmation, orderDetail, bindOrderDetail, labels, accountAct};
})();
