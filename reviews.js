// Shop reviews, the "Verified by Finds" mark and shop stats.
// Only buyers with a completed order placed from their account can review, once per order.
// Stats are read from records (buyer_shop_stats); nothing here is estimated or invented.
(() => {
  const c = window.findsClient;
  const UI = window.FINDS_UI;
  const esc = UI.esc;
  const cleanError = err => String(err?.message || err || 'Something went wrong. Please try again.').replace(/^FINDS:/, '');
  const day = d => new Date(d).toLocaleDateString((window.FINDS_I18N?.locale || 'en-GB'), {day: 'numeric', month: 'short', year: 'numeric'});
  const stars = n => `<span class="stars" role="img" aria-label="${n} out of 5 stars">${[1, 2, 3, 4, 5].map(i => `<span class="${i <= Math.round(n) ? 'is-on' : ''}" aria-hidden="true">★</span>`).join('')}</span>`;
  const tick = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 14.6 5l3.5-.4.9 3.4 3 1.9-1.4 3.2 1.4 3.2-3 1.9-.9 3.4-3.5-.4L12 24l-2.6-2.5-3.5.4-.9-3.4-3-1.9 1.4-3.2L2 10.2l3-1.9.9-3.4 3.5.4z"/><path class="tick" d="m8 12.5 2.8 2.8L16.5 9.5"/></svg>';
  const statsFor = id => window.FINDS_DATA.stats?.[id] || null;
  const dispatchText = h => h == null ? '' : h <= 24 ? 'Usually ships within a day' : `Usually ships within ${Math.ceil(h / 24)} days`;

  // ---------- Public: shop pages ----------
  function verifiedBadge(shopId, small = false) {
    const s = statsFor(shopId);
    if (!s?.verifiedAt) return '';
    return `<span class="verified-badge${small ? ' is-small' : ''}" title="${esc(s.verifiedNote)}">${tick}<span>Verified by Finds</span></span>`;
  }
  // The blue check shown next to a verified shop's name everywhere it appears.
  function verifiedMark(shopId, small = true) {
    const s = statsFor(shopId);
    if (!s?.verifiedAt) return '';
    const label = window.FINDS_I18N?.t('Verified by Finds') || 'Verified by Finds';
    return `<span class="verified-mark${small ? '' : ' is-large'}" role="img" aria-label="${esc(label)}" title="${esc(s.verifiedNote ? `${label}: ${s.verifiedNote}` : label)}">${tick}</span>`;
  }
  function trustList(shopId) {
    const s = statsFor(shopId);
    if (!s) return '';
    const items = [];
    if (s.reviews) items.push(`<li><a href="#shop-reviews" class="trust-rating">${stars(s.rating)}<b>${s.rating.toFixed(1)}</b> <span>(${s.reviews} ${s.reviews === 1 ? 'review' : 'reviews'})</span></a></li>`);
    if (s.completed) items.push(`<li><b>${s.completed}</b> completed ${s.completed === 1 ? 'order' : 'orders'}</li>`);
    if (s.dispatchHours != null) items.push(`<li>${dispatchText(s.dispatchHours)}</li>`);
    return items.join('');
  }
  function verifiedNote(shopId) {
    const s = statsFor(shopId);
    return s?.verifiedAt ? `<p class="verified-note">${tick}<span><b>Verified by Finds</b> on ${esc(day(s.verifiedAt))}: ${esc(s.verifiedNote)}</span></p>` : '';
  }
  function reviewHtml(r) {
    return `<article class="review"><header>${stars(r.rating)}<span class="review-who">${esc(r.display_name)}</span><span class="review-when">${esc(day(r.created_at))}${r.edited ? ' · edited' : ''}</span></header>
      ${r.product_name ? `<p class="review-piece">Bought: ${esc(r.product_name)}</p>` : ''}${r.body ? `<p class="review-body" dir="auto">${esc(r.body)}</p>` : ''}
      ${r.reply ? `<div class="review-reply"><p class="review-reply-head">Reply from the seller</p><p dir="auto">${esc(r.reply)}</p></div>` : ''}</article>`;
  }
  async function bindShopReviews(root, shopId) {
    const box = root.querySelector('#shop-reviews');
    if (!box) return;
    const {data, error} = await c.from('buyer_reviews').select('*').eq('shop_id', shopId).order('created_at', {ascending: false}).limit(50);
    if (!box.isConnected) return;
    if (error) { box.querySelector('.reviews-list').innerHTML = '<p class="block-note">Reviews didn’t load. Refresh to try again.</p>'; return; }
    box.querySelector('.reviews-list').innerHTML = data.length ? data.map(reviewHtml).join('')
      : '<p class="block-note">No reviews yet. Buyers can review a shop once an order placed from their Finds account is completed.</p>';
  }
  const reviewsSection = () => '<section class="content-section shop-reviews" id="shop-reviews" aria-labelledby="reviews-title" tabindex="-1"><h2 id="reviews-title">Reviews</h2><p class="block-note">Only buyers whose order from this shop was completed can leave a review.</p><div class="reviews-list"><p class="loading-line">Loading reviews…</p></div></section>';

  // ---------- Buyer: account tab ----------
  async function accountReviews(body) {
    const {data, error} = await c.rpc('my_reviewable_orders');
    if (error) { body.innerHTML = `<p class="form-feedback is-error">${esc(cleanError(error))}</p>`; return; }
    if (!data.length) { body.innerHTML = '<div class="empty-state"><h2>Nothing to review yet</h2><p>Once an order you placed while signed in is completed, you can review the shop here.</p><a class="order-button inline-button" href="#/items">Browse pieces</a></div>'; return; }
    const form = o => `<form class="finds-form review-form" data-order="${esc(o.order_number)}">
      <fieldset class="star-input"><legend>Your rating</legend>${[1, 2, 3, 4, 5].map(i => `<label><input type="radio" name="rating" value="${i}"${o.rating === i ? ' checked' : ''} required><span aria-hidden="true">★</span><span class="visually-hidden">${i} ${i === 1 ? 'star' : 'stars'}</span></label>`).join('')}</fieldset>
      <label class="field"><span class="field-label">Your review <small>Optional</small></span><textarea name="body" maxlength="1000" rows="3" dir="auto" placeholder="How was the piece, and the seller?">${esc(o.body || '')}</textarea></label>
      <p class="field-hint">Shown on the shop page with your first name. You can edit it for 30 days.</p>
      <button class="order-button">${o.review_id ? 'Save changes' : 'Post review'}</button><p class="form-feedback" role="status"></p></form>`;
    const card = o => `<article class="review-order"><div class="review-order-head"><div><p class="review-order-piece">${esc(o.product_name)}</p><p class="review-order-shop"><a href="#/shop/${encodeURIComponent(o.shop_id)}">${esc(o.shop_name)}</a> · Order ${esc(o.order_number)}</p></div>${o.rating ? stars(o.rating) : ''}</div>
      ${o.status === 'removed' ? '<p class="form-feedback is-error">Finds removed this review. You were sent a notification with the reason.</p>'
        : o.status === 'hidden' ? '<p class="form-feedback is-error">Finds hid this review. You were sent a notification with the reason.</p>'
        : o.editable ? form(o) : `${o.body ? `<p class="review-body" dir="auto">${esc(o.body)}</p>` : ''}<p class="field-hint">Reviews can be edited for 30 days.</p>`}
      ${o.reply ? `<div class="review-reply"><p class="review-reply-head">Reply from the seller</p><p dir="auto">${esc(o.reply)}</p></div>` : ''}</article>`;
    body.innerHTML = `<h2 class="account-section-title">Review your orders</h2><div class="review-orders">${data.map(card).join('')}</div>`;
    body.querySelectorAll('.review-form').forEach(f => f.onsubmit = async e => {
      e.preventDefault();
      const out = f.querySelector('.form-feedback'), b = f.querySelector('.order-button');
      b.disabled = true; out.textContent = 'Saving…'; out.className = 'form-feedback is-pending';
      const {error} = await c.rpc('submit_review', {p_order: f.dataset.order, p_rating: Number(f.elements.rating.value), p_body: f.elements.body.value});
      b.disabled = false;
      if (error) { out.textContent = cleanError(error); out.className = 'form-feedback is-error'; return; }
      window.FINDS_INVALIDATE?.();
      UI.toast('Thanks! Your review is on the shop page.');
      accountReviews(body);
    });
  }

  // ---------- Dashboards ----------
  let reviewFilter = 'all';
  async function dashboardPage(ctx) {
    let q = c.from('shop_reviews').select('*').order('created_at', {ascending: false}).limit(500);
    if (!ctx.admin) q = q.eq('shop_id', ctx.shop?.id || '');
    const {data, error} = await q;
    if (error) return `<p class="message is-error">${esc(cleanError(error))}</p>`;
    const shopName = id => ctx.allShops.find(s => s.id === id)?.name || id;
    const visible = data.filter(r => r.status === 'visible'), hidden = data.filter(r => r.status === 'hidden'), removed = data.filter(r => r.status === 'removed');
    const avg = visible.length ? (visible.reduce((t, r) => t + r.rating, 0) / visible.length).toFixed(1) : '—';
    const show = reviewFilter === 'all' ? data : data.filter(r => r.status === reviewFilter);
    const tag = {hidden: '<span class="piece-state is-archived">Hidden</span>', removed: '<span class="piece-state is-sold">Removed</span>'};
    const modForm = r => r.status === 'removed' ? '' : `<form class="review-mod-form" data-mod="${r.id}" data-hide="${r.status === 'visible'}"><label>Reason<input name="reason" maxlength="300" required minlength="5" placeholder="${r.status === 'visible' ? 'Why it breaks the rules' : 'Why it can be shown again, or why it goes'}"></label><div class="dash-row"><button type="submit" value="moderate" class="${r.status === 'visible' ? 'danger' : ''}">${r.status === 'visible' ? 'Hide review' : 'Restore review'}</button><button type="submit" value="remove" class="is-danger">Remove for good</button></div></form>`;
    const row = r => `<article class="dash-review${r.status !== 'visible' ? ' is-hidden' : ''}" data-review="${r.id}"><header>${stars(r.rating)}<b dir="auto">${esc(r.display_name)}</b><span>${esc(day(r.created_at))}</span>${ctx.admin ? `<span>· <span dir="auto">${esc(shopName(r.shop_id))}</span></span>` : ''}${tag[r.status] || ''}</header>
      ${r.status === 'removed' ? '<p class="dash-note">Removed by Finds. The text was deleted and it no longer counts towards the rating.</p>' : r.body ? `<p dir="auto">${esc(r.body)}</p>` : '<p class="dash-note">Rating only, no text.</p>'}
      ${r.status !== 'visible' && r.hidden_reason ? `<p class="dash-note">${r.status === 'removed' ? 'Reason' : 'Hidden'}: <span dir="auto">${esc(r.hidden_reason)}</span></p>` : ''}
      ${r.reply ? `<div class="review-reply"><p class="review-reply-head">${ctx.admin ? 'Seller’s reply' : 'Your reply'}</p><p dir="auto">${esc(r.reply)}</p></div>`
        : !ctx.admin && r.status !== 'removed' ? `<form class="review-reply-form" data-reply="${r.id}"><label>Reply once, publicly<textarea name="reply" maxlength="600" rows="2" dir="auto" required></textarea></label><button type="submit">Post reply</button></form>` : ''}
      ${ctx.admin ? modForm(r) : ''}</article>`;
    const chips = ctx.admin ? `<div class="dash-chips" role="group" aria-label="Filter reviews">${[['all', 'All', data.length], ['visible', 'Shown', visible.length], ['hidden', 'Hidden', hidden.length], ['removed', 'Removed', removed.length]].map(([k, label, n]) => `<button type="button" class="dash-chip" data-rfilter="${k}" aria-pressed="${k === reviewFilter}">${label} <span>${n}</span></button>`).join('')}</div>` : '';
    return `<div class="dash-stats"><span class="dash-stat${visible.length ? '' : ' is-zero'}"><strong>${avg}</strong><span>average rating</span></span><span class="dash-stat${visible.length ? '' : ' is-zero'}"><strong>${visible.length}</strong><span>${visible.length === 1 ? 'review' : 'reviews'} shown</span></span>${ctx.admin ? `<span class="dash-stat${hidden.length ? ' is-hot' : ' is-zero'}"><strong>${hidden.length}</strong><span>hidden</span></span><span class="dash-stat${removed.length ? '' : ' is-zero'}"><strong>${removed.length}</strong><span>removed</span></span>` : ''}</div>
      <p class="dash-note">${ctx.admin ? 'Every review across Finds. Hide a review you may want to bring back; remove spam or abuse for good. Both need a reason, are logged, and the buyer is told why.' : 'Reviews come only from buyers whose order was completed. You can reply once to each; replies are public.'}</p>
      ${chips}${show.length ? show.map(row).join('') : `<p class="dash-empty">${data.length ? 'No reviews here.' : 'No reviews yet.'}</p>`}`;
  }
  function bindDashboard(root, refresh) {
    root.querySelectorAll('.review-reply-form').forEach(f => f.onsubmit = async e => {
      e.preventDefault();
      const {error} = await c.rpc('reply_to_review', {p_review: Number(f.dataset.reply), p_reply: f.elements.reply.value});
      refresh(error ? cleanError(error) : 'Reply posted.', !!error);
    });
    root.querySelectorAll('[data-rfilter]').forEach(b => b.onclick = () => { reviewFilter = b.dataset.rfilter; refresh('', false, true); });
    root.querySelectorAll('.review-mod-form').forEach(f => f.onsubmit = async e => {
      e.preventDefault();
      if (e.submitter?.value === 'remove') {
        if (!await UI.confirm({title: 'Remove this review for good?', body: 'Its text and the seller’s reply are deleted, it leaves the rating, and it can’t be restored or posted again. The buyer is told the reason.', confirm: 'Remove review', danger: true})) return;
        const {error} = await c.rpc('admin_remove_review', {p_review: Number(f.dataset.mod), p_reason: f.elements.reason.value});
        refresh(error ? cleanError(error) : 'Review removed.', !!error);
        return;
      }
      const hide = f.dataset.hide === 'true';
      if (hide && !await UI.confirm({title: 'Hide this review?', body: 'It leaves the shop page and the rating. The buyer is told the reason.', confirm: 'Hide review', danger: true})) return;
      const {error} = await c.rpc('moderate_review', {p_review: Number(f.dataset.mod), p_hide: hide, p_reason: f.elements.reason.value});
      refresh(error ? cleanError(error) : hide ? 'Review hidden.' : 'Review restored.', !!error);
    });
  }
  async function verifyPanel(shop) {
    const {data} = await c.from('shop_verifications').select('*').eq('shop_id', shop.id).maybeSingle();
    return `<form id="verify-form" class="stage-panel"><h2>Verified by Finds</h2>
      <p class="dash-note">Only mark a shop verified for something Finds actually checked. Buyers see this note word for word.</p>
      ${data ? `<p>Verified on ${esc(day(data.verified_at))}: “${esc(data.note)}”</p>` : '<p>Not verified.</p>'}
      <div class="rows"><label>What Finds checked<input name="note" maxlength="200" minlength="10" value="${esc(data?.note || '')}" placeholder="For example: ID checked and met in person in Alexandria"></label></div>
      <button type="submit">${data ? 'Update note' : 'Mark verified'}</button>${data ? '<button type="button" class="danger" id="unverify">Remove the mark</button>' : ''}</form>`;
  }
  function bindVerify(root, shop, refresh) {
    const f = root.querySelector('#verify-form');
    if (!f) return;
    f.onsubmit = async e => {
      e.preventDefault();
      const {error} = await c.rpc('set_shop_verified', {p_shop: shop.id, p_verified: true, p_note: f.elements.note.value});
      refresh(error ? cleanError(error) : 'Shop marked verified.', !!error);
    };
    f.querySelector('#unverify')?.addEventListener('click', async () => {
      if (!await UI.confirm({title: 'Remove the verified mark?', confirm: 'Remove', danger: true})) return;
      const {error} = await c.rpc('set_shop_verified', {p_shop: shop.id, p_verified: false, p_note: null});
      refresh(error ? cleanError(error) : 'Verified mark removed.', !!error);
    });
  }

  window.FINDS_REVIEWS = {stars, verifiedBadge, verifiedMark, verifiedNote, trustList, reviewsSection, bindShopReviews, accountReviews, dashboardPage, bindDashboard, verifyPanel, bindVerify};
})();
