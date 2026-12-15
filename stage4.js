// Commissions and seller balances. The server owns all ledger writes; payments happen outside Finds.
(() => {
  const esc = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
  const money = x => Number(x || 0).toFixed(2);
  const date = x => x ? new Date(x).toLocaleString((window.FINDS_I18N?.locale || 'en-GB'), {day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'}) : '—';
  async function all(query) { let out = []; for (let i = 0; ; i += 1000) { const {data, error} = await query.range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; } }
  const table = (rows, orders) => `<div class="stage-table"><table><thead><tr><th>Completed</th><th>Order</th><th>Piece</th><th>Price</th><th>Rate</th><th>Commission</th><th>Status</th><th>Paid / void date</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(date(r.sold_at))}</td><td>${esc(orders.find(o => o.id === r.order_id)?.order_number || (r.order_id ? '#' + r.order_id : 'Before orders'))}</td><td>${esc(r.product_name)}</td><td>EGP ${money(r.price)}</td><td>${Number(r.rate) * 100}%${Number(r.rate) === 0 ? ' <small>free period</small>' : ''}</td><td>EGP ${money(r.amount)}</td><td>${esc(r.status)}</td><td>${esc(date(r.status === 'Void' ? r.voided_at : r.paid_at))}</td></tr>`).join('')}</tbody></table></div>`;
  const eventsTable = events => events.length ? `<details><summary>Activity history (who and when)</summary><ul>${events.map(e => `<li>${esc(date(e.occurred_at))} — ${esc(e.action.replaceAll('_', ' '))} — ${esc(e.actor_id || 'system')} ${e.commission_id ? '· sale #' + esc(e.commission_id) : ''} ${e.payment_id ? '· payment #' + esc(e.payment_id) : ''}</li>`).join('')}</ul></details>` : '<p>No activity recorded.</p>';
  const paymentsTable = (payments, admin) => payments.length ? `<div class="stage-table"><table><thead><tr><th>Shop</th><th>Amount</th><th>Reference</th><th>Status</th><th>Sent</th><th>Received</th><th></th></tr></thead><tbody>${payments.map(p => `<tr><td>${esc(p.shop_name)}</td><td>EGP ${money(p.amount)}</td><td>${esc(p.reference || '—')}${p.method ? `<br><small>${esc(METHODS[p.method] || p.method)}${p.note ? ': ' + esc(p.note) : ''}</small>` : ''}</td><td>${esc(p.status)}</td><td>${p.method ? 'Recorded by Finds' : esc(date(p.sent_at))}</td><td>${esc(p.paid_on || date(p.received_at))}</td><td>${admin && p.status === 'Sent' ? `<button type="button" data-receive="${p.id}">Mark received</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p>No payments reported.</p>';
  const METHODS = {instapay: 'InstaPay', bank_transfer: 'Bank transfer', cash: 'Cash', other: 'Other'};
  // InstaPay: copy the address and the exact amount. An official payment link from the InstaPay app (ipn.eg)
  // is offered only when the owner has set one in config.js; nothing is ever marked paid from here.
  const payLink = () => { const l = String(window.FINDS_CONFIG.instaPayLink || ''); return /^https:\/\/ipn\.eg\/S\//.test(l) ? l : ''; };
  const copyButton = (value, label) => `<button type="button" class="pay-copy" data-copy="${esc(value)}" aria-label="Copy ${esc(label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg><span>Copy</span></button>`;
  function payBox(bal, sentPending) {
    const ipa = String(window.FINDS_CONFIG.instaPayDetails || ''), link = payLink(), due = bal > 0 && !sentPending;
    return `<section class="pay-box" aria-labelledby="pay-title"><h2 id="pay-title">${due ? 'Pay your Commission Fees' : 'How to pay Finds'}</h2>
      <dl class="pay-rows">${due ? `<div><dt>Amount</dt><dd><strong class="pay-amount">EGP ${money(bal)}</strong>${copyButton(money(bal), 'amount')}</dd></div>` : ''}
        <div><dt>InstaPay address</dt><dd>${link ? `<a class="pay-ipa" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(ipa)}</a>` : `<button type="button" class="pay-ipa" data-copy="${esc(ipa)}">${esc(ipa)}</button>`}${copyButton(ipa, 'InstaPay address')}</dd></div></dl>
      ${link ? `<a class="pay-open" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open InstaPay</a>` : ''}
      <ol class="pay-steps"><li>${link ? 'Tap Open InstaPay, or copy the address into the InstaPay app.' : 'Copy the address and open the InstaPay app.'}</li><li>${due ? 'Send the exact amount shown above.' : 'Send your Commission Fees when you have a balance.'}</li><li>Then tap “I sent payment” below. Finds confirms it once it arrives; nothing is marked paid until then.</li></ol>
      <p class="dash-note">Payments happen in InstaPay, outside Finds. We recommend paying every week.</p></section>`;
  }
  const cairoToday = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Africa/Cairo'}).format(new Date());
  const adjustmentsTable = list => list.length ? `<div class="stage-table"><table><thead><tr><th>When</th><th>Shop</th><th>Amount</th><th>Reason</th></tr></thead><tbody>${list.map(a => `<tr><td>${esc(date(a.created_at))}</td><td>${esc(a.shop_name)}</td><td>${Number(a.amount) < 0 ? 'Credit EGP ' + money(-a.amount) : 'EGP ' + money(a.amount)}</td><td>${esc(a.reason)}</td></tr>`).join('')}</tbody></table></div>` : '<p>No adjustments.</p>';
  const pendingTable = list => list.length ? `<div class="stage-table"><table><thead><tr><th>Order</th><th>Piece</th><th>Price</th><th>Status</th><th>Completes</th></tr></thead><tbody>${list.map(o => `<tr><td>${esc(o.order_number)}</td><td>${esc(o.product_name)}</td><td>EGP ${money(o.price)}</td><td>${o.status === 'disputed' ? 'Problem reported' : 'Buyer protection'}</td><td>${o.status === 'disputed' ? 'After Finds resolves it' : esc(date(o.protection_ends_at))}</td></tr>`).join('')}</tbody></table></div>` : '<p>No sales waiting.</p>';

  window.FINDS_STAGE4 = {async render(root, {client: c, admin, shops, shop, orders = [], notice, refresh}) {
    root.innerHTML = window.FINDS_LOADER('Loading balances…');
    try {
      const [commissions, payments, balances, events, adjustments] = await Promise.all([
        all(c.from('finds_commissions').select('*').order('sold_at', {ascending: false})),
        all(c.from('finds_commission_payments').select('*').order('sent_at', {ascending: false})),
        all(c.rpc('finds_commission_balances')),
        all(c.from('finds_commission_events').select('*').order('occurred_at', {ascending: false})),
        all(c.from('finds_commission_adjustments').select('*').order('created_at', {ascending: false})).catch(() => [])]);
      const name = id => shops.find(s => s.id === id)?.name || id;
      payments.forEach(p => p.shop_name = name(p.shop_id));
      adjustments.forEach(a => a.shop_name = name(a.shop_id));
      const balance = id => Number(balances.find(b => b.shop_id === id)?.balance || 0);
      const label = n => n < 0 ? `Credit EGP ${money(-n)}` : `Commission Fees EGP ${money(n)}`;
      const message = notice ? `<p class="message" role="status">${esc(notice)}</p>` : '';
      const pending = orders.filter(o => ['delivered', 'disputed'].includes(o.status));
      if (admin) {
        const toConfirm = payments.filter(p => p.status === 'Sent'), history = payments.filter(p => p.status !== 'Sent');
        const totalOwed = balances.reduce((t, b) => t + Math.max(0, Number(b.balance)), 0);
        const tile = (value, text, hot = false) => `<div class="dash-stat is-static${hot ? ' is-hot' : ''}${value === 0 || value === '0.00' ? ' is-zero' : ''}"><strong${typeof value === 'string' ? ' class="is-money"' : ''}>${value}</strong><span>${text}</span></div>`;
        root.innerHTML = `<div class="stage4">${message}<div class="dash-stats">${tile(money(totalOwed), 'EGP in Commission Fees')}${tile(toConfirm.length, 'payments to confirm', toConfirm.length > 0)}${tile(pending.length, 'sales waiting to complete')}${tile(shops.filter(s => balance(s.id) > 0).length, 'shops with a balance')}</div><p class="dash-note">Commission is 10% of the order price, charged only when an order completes. Orders placed in a shop’s first free days are recorded at 0%. Credits are shown per shop, not netted against other shops.</p>
          ${toConfirm.length ? `<section class="stage-attention"><h2>Payments to confirm</h2><p>Sellers say they sent these. Confirm receipt only after checking InstaPay outside the site.</p>${paymentsTable(toConfirm, true)}</section>` : ''}
          <h2>Shop balances</h2>${shops.map(s => `<article class="stage-panel"><h3><span dir="auto">${esc(s.name)}</span> · <span>${label(balance(s.id))}</span></h3><p>${s.commission_live_at ? `Commission start: ${esc(date(s.commission_live_at))} · first ${esc(s.commission_free_days)} days free` : s.status === 'live' ? '<strong class="stage-warning">Live without a commission start date, so completed orders are not being charged. Finds never guesses this date: set the day the shop actually went live below.</strong>' : 'Commission starts when the shop goes live.'}</p><details><summary>${s.commission_live_at ? 'Change' : 'Set'} commission start</summary><p>Use the date the shop actually went live. Changing it doesn’t rewrite past commissions.</p><form data-terms="${esc(s.id)}"><label>Commission start date and time<input name="live" type="datetime-local" required></label><label>Free days<input name="days" type="number" min="0" max="3650" step="1" required value="${esc(s.commission_free_days)}"></label><button>Save commission terms</button></form></details>
            <details><summary>Record a payment received</summary><p>Only record money that has arrived. It lowers this shop’s balance and never changes a buyer’s order.</p><form data-pay="${esc(s.id)}"><label>Amount received (EGP)<input name="amount" inputmode="decimal" required pattern="\\d+(\\.\\d{1,2})?"></label><label>Date received<input name="date" type="date" required max="${cairoToday()}" value="${cairoToday()}"></label><label>Method<select name="method">${Object.entries(METHODS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label>Reference (optional)<input name="reference" maxlength="200"></label><label>Note (optional)<input name="note" maxlength="500"></label><button>Record payment</button></form></details>
            <details><summary>Adjust balance</summary><p>For agreed corrections. Logged with your account and the time; to undo one, add the opposite adjustment.</p><form data-adjust="${esc(s.id)}"><label>Type<select name="kind"><option value="1">Add to what they owe</option><option value="-1">Credit (reduce what they owe)</option></select></label><label>Amount (EGP)<input name="amount" inputmode="decimal" required pattern="\\d+(\\.\\d{1,2})?"></label><label>Reason<input name="reason" required minlength="3" maxlength="500"></label><button>Save adjustment</button></form></details></article>`).join('')}
          <h2>Waiting to complete</h2><p class="dash-note">Delivered orders inside buyer protection, and disputed orders. Not charged yet.</p>${pendingTable(pending)}
          <h2>Payment history</h2>${history.length ? paymentsTable(history, true) : '<p>No payments yet.</p>'}
          <h2>Adjustments</h2>${adjustmentsTable(adjustments)}
          <h2>All sales</h2>${commissions.length ? shops.filter(s => commissions.some(x => x.shop_id === s.id)).map(s => `<h3 dir="auto">${esc(s.name)}</h3>${table(commissions.filter(x => x.shop_id === s.id), orders)}`).join('') : '<p>No commission sales yet. Earlier sales were not reconstructed.</p>'}
          <h2>Activity</h2>${eventsTable(events)}</div>`;
        root.querySelectorAll('[data-terms]').forEach(f => f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('button'); b.disabled = true; const {error} = await c.rpc('finds_set_commission_terms', {p_shop: f.dataset.terms, p_live_at: new Date(f.elements.live.value).toISOString(), p_free_days: Number(f.elements.days.value)}); refresh(error ? error.message : 'Commission terms saved.', !!error); });
        const ask = (title, body, confirm) => window.FINDS_UI ? window.FINDS_UI.confirm({title, body, confirm, cancel: 'Cancel'}) : Promise.resolve(window.confirm(title));
        root.querySelectorAll('[data-pay]').forEach(f => f.onsubmit = async e => {
          e.preventDefault(); const el = f.elements, amount = Number(el.amount.value);
          if (!(amount > 0)) return refresh('Enter an amount above 0.', true);
          if (!await ask(`Record EGP ${money(amount)} from ${name(f.dataset.pay)}?`, `Received ${el.date.value} by ${METHODS[el.method.value]}. Only confirm money that has arrived.`, 'Record payment')) return;
          f.querySelector('button').disabled = true;
          const {error} = await c.rpc('admin_record_commission_payment', {p_shop: f.dataset.pay, p_amount: amount, p_paid_on: el.date.value, p_method: el.method.value, p_reference: el.reference.value.trim() || null, p_note: el.note.value.trim() || null});
          refresh(error ? error.message : 'Payment recorded.', !!error);
        });
        root.querySelectorAll('[data-adjust]').forEach(f => f.onsubmit = async e => {
          e.preventDefault(); const el = f.elements, amount = Number(el.amount.value) * Number(el.kind.value);
          if (!amount) return refresh('Enter an amount above 0.', true);
          if (!await ask('Save this adjustment?', `${amount > 0 ? 'Add' : 'Credit'} EGP ${money(Math.abs(amount))} for ${name(f.dataset.adjust)}. Adjustments can’t be edited.`, 'Save adjustment')) return;
          f.querySelector('button').disabled = true;
          const {error} = await c.rpc('admin_commission_adjustment', {p_shop: f.dataset.adjust, p_amount: amount, p_reason: el.reason.value.trim()});
          refresh(error ? error.message : 'Adjustment saved.', !!error);
        });
        root.querySelectorAll('[data-receive]').forEach(b => b.onclick = async () => { const ok = window.FINDS_UI ? await window.FINDS_UI.confirm({title: 'Mark this payment received?', body: 'Only confirm after you’ve checked it arrived in InstaPay. The amount is deducted from the shop’s balance.', confirm: 'Mark received', cancel: 'Not yet'}) : window.confirm('Have you verified this payment in InstaPay?'); if (!ok) return; b.disabled = true; const {error} = await c.rpc('finds_payment_received', {p_payment: Number(b.dataset.receive)}); refresh(error ? error.message : 'Payment marked received.', !!error); });
      } else if (shop) {
        const sentPending = payments.some(p => p.shop_id === shop.id && p.status === 'Sent'), bal = balance(shop.id);
        const freeUntil = shop.commission_live_at ? new Date(Date.parse(shop.commission_live_at) + shop.commission_free_days * 86400000) : null;
        root.innerHTML = `<div class="stage4">${message}<p class="dash-balance"><span>${bal < 0 ? 'Your credit with Finds' : 'Your Commission Fees'}</span><strong>EGP ${money(Math.abs(bal))}</strong></p>
          <p>${freeUntil ? freeUntil > new Date() ? `Your free period runs until <strong>${esc(date(freeUntil))}</strong>: orders placed before then carry no commission.` : 'Finds charges 10% of the order price on completed orders.' : 'Your commission period starts when your shop goes live, beginning with ' + esc(shop.commission_free_days) + ' free days.'}</p>
          ${payBox(bal, sentPending)}
          ${sentPending ? '<p class="dash-note">A payment is awaiting admin confirmation. Its amount is deducted once confirmed.</p>' : ''}${bal > 0 && !sentPending ? '<form id="sent-form"><label>Optional reference<input name="reference" maxlength="200"></label><button>I sent payment</button></form>' : ''}
          <h2>Waiting to complete</h2><p class="dash-note">Orders you marked delivered are charged only after the buyer confirms or the protection period ends.</p>${pendingTable(pending)}
          <h2>Sales</h2>${commissions.length ? table(commissions, orders) : '<p>No commission sales yet.</p>'}<h2>Payments</h2>${paymentsTable(payments, false)}${adjustments.length ? `<h2>Adjustments</h2>${adjustmentsTable(adjustments)}` : ''}<h2>Activity</h2>${eventsTable(events)}</div>`;
        root.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
          const value = b.dataset.copy;
          try { await navigator.clipboard.writeText(value); } catch { const t = document.createElement('textarea'); t.value = value; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
          window.FINDS_UI?.toast(`Copied ${value}`);
        });
        const form = root.querySelector('#sent-form'); if (form) form.onsubmit = async e => { e.preventDefault(); const b = form.querySelector('button'); b.disabled = true; const {error} = await c.rpc('finds_payment_sent', {p_shop: shop.id, p_reference: form.elements.reference.value.trim() || null}); refresh(error ? error.message : 'Payment reported as sent; awaiting admin confirmation.', !!error); };
      } else root.innerHTML = '<p>No shop assigned.</p>';
    } catch (error) { root.innerHTML = `<p class="message is-error">Commissions unavailable: ${esc(error.message || error)}</p>`; }
  }};
})();
