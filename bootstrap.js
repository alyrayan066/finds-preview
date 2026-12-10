(() => {
  const config = window.FINDS_CONFIG;
  // The site's root address. Product and shop pages live below it (p/<id>/, s/<id>/) and carry a <base> pointing here.
  window.FINDS_SITE = new URL(document.querySelector('base')?.href || location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, ''));
  // Auth may remove the URL fragment before the router runs; remember why the visitor came back.
  // Buyer links carry ?finds_buyer=confirm or ?finds_buyer=reset; seller invites and seller resets don't.
  const authHash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const buyerReturn = new URLSearchParams(location.search).get('finds_buyer');
  const authType = authHash.get('type') || '';
  window.FINDS_AUTH_ERROR = authHash.get('error_description') || (authHash.get('error') ? 'That link is no longer valid.' : '');
  window.FINDS_BUYER_RETURN = buyerReturn === 'reset' ? 'reset' : buyerReturn === 'confirm' || ['signup','email_change'].includes(authType) ? 'confirm' : '';
  window.FINDS_INVITE_RETURN = !window.FINDS_BUYER_RETURN && (['invite','recovery'].includes(authType) || !!window.FINDS_AUTH_ERROR);
  // Invite and password links made by Finds carry the token here. It is redeemed only when the
  // person saves a password, so link previews in chat apps can't use it up.
  const query = new URLSearchParams(location.search), linkToken = query.get('finds_link') || '', linkType = query.get('finds_type');
  window.FINDS_LINK = /^[a-f0-9]{20,200}$/i.test(linkToken) && ['invite','recovery'].includes(linkType) ? {token: linkToken, type: linkType} : null;
  if (window.FINDS_LINK) { window.FINDS_BUYER_RETURN = ''; window.FINDS_INVITE_RETURN = true; window.FINDS_AUTH_ERROR = ''; }
  // Photos uploaded as name_m.webp have a small preview at name_t.webp for grids and lists.
  window.FINDS_PREVIEW = src => /\/product-photos\/[^?#]+_m\.webp$/.test(String(src || '')) ? String(src).replace(/_m\.webp$/, '_t.webp') : src;
  window.FINDS_DATA = {brand:'finds',logoImage:'images/finds-logo-blue.svg',tagline:'Your style. All in one place.',policyEmail:config.contactDetails,styles:[],productTypes:[],shops:[],products:[],stats:{}};
  window.findsClient = window.supabase.createClient(config.supabaseUrl,config.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  async function allRows(table,order) {
    const result=[]; let offset=0;
    for (;;) {
      const {data,error}=await window.findsClient.from(table).select('*').order(order).range(offset,offset+999);
      if(error)throw error; result.push(...data); if(data.length<1000)break; offset+=1000;
    }
    return result;
  }
  const CACHE_MS=60000; let pending=null;
  window.FINDS_INVALIDATE = () => { window.FINDS_DATA.loadedAt=0; };
  window.FINDS_LOAD = async ({force=false}={}) => {
    const cached=window.FINDS_DATA;
    if(!force && cached.loadedAt && Date.now()-cached.loadedAt<CACHE_MS) return;
    if(pending) return pending;
    pending=fetchCatalogue().finally(()=>{pending=null});
    return pending;
  };
  async function fetchCatalogue() {
    const [shops,products,stats,open] = await Promise.all([allRows('buyer_shops','id'),allRows('buyer_products','id'),allRows('buyer_shop_stats','shop_id').catch(()=>[]),window.findsClient.rpc('finds_ordering_open').then(r=>r.error?true:r.data!==false,()=>true)]);
    shops.sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
    const d=window.FINDS_DATA;
    d.shops=shops.map(s=>({id:s.id,name:s.name,description:s.description,logo:s.logo,cover:s.cover,instagram:s.instagram,deliveryTimes:s.delivery_times,otherCitiesDays:s.other_cities_days,paymentNote:s.payment_note||''}));
    d.products=products.map(p=>({id:p.id,shop:p.shop_id,name:p.name,price:p.price,size:p.size,condition:p.condition,style:p.style,itemType:p.item_type,status:p.status,image:p.image,alternateImage:p.alternate_image,description:p.description||'',photos:Array.isArray(p.photos)&&p.photos.length?p.photos:[p.image,p.alternate_image].filter(Boolean)}));
    // Both public browsing and seller forms use these same editable lists.
    d.styles=[...config.styles]; d.productTypes=[...config.itemTypes];
    d.stats=Object.fromEntries(stats.map(x=>[x.shop_id,{completed:x.completed_orders,reviews:x.review_count,rating:x.rating==null?null:Number(x.rating),dispatchHours:x.dispatch_hours,verifiedAt:x.verified_at,verifiedNote:x.verified_note||''}]));
    d.orderingOpen=open;
    document.documentElement.toggleAttribute('data-ordering-paused',!open);
    d.loadedAt=Date.now();
  }
})();
// Shared interface helpers: toasts, a styled confirmation dialog and page transitions.
(() => {
  const esc = x => String(x ?? '').replace(/[&<>"']/g, a => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function toast(text, type = 'success') {
    const region = document.getElementById('toast-region');
    if (!region || !text) return;
    const el = document.createElement('div');
    el.className = `toast${type === 'error' ? ' is-error' : ''}`;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.innerHTML = `<p>${esc(text)}</p><button type="button" aria-label="Dismiss">×</button>`;
    const close = () => { if (el.classList.contains('is-leaving')) return; el.classList.add('is-leaving'); setTimeout(() => el.remove(), reduced() ? 0 : 280); };
    el.querySelector('button').onclick = close;
    region.appendChild(el);
    while (region.children.length > 3) region.firstElementChild.remove();
    if (type !== 'error') setTimeout(close, 5200);
  }
  // Resolves true when the person confirms. Falls back to window.confirm without <dialog> support.
  function confirmAction({title = 'Are you sure?', body = '', confirm = 'Confirm', cancel = 'Keep it', danger = false} = {}) {
    const d = document.createElement('dialog');
    if (typeof d.showModal !== 'function') return Promise.resolve(window.confirm([title, body].filter(Boolean).join('\n\n')));
    d.className = 'confirm-dialog';
    d.setAttribute('aria-labelledby', 'confirm-title');
    d.innerHTML = `<h2 id="confirm-title">${esc(title)}</h2>${body ? `<p>${esc(body)}</p>` : ''}<form method="dialog" class="confirm-actions"><button class="finds-btn is-quiet" value="no">${esc(cancel)}</button><button class="finds-btn${danger ? ' is-danger' : ''}" value="yes" data-confirm-yes>${esc(confirm)}</button></form>`;
    document.body.appendChild(d);
    return new Promise(resolve => {
      d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); }, {once: true});
      d.addEventListener('click', e => { if (e.target === d) d.close('no'); });
      d.showModal();
      d.querySelector(danger ? 'button[value=no]' : '[data-confirm-yes]').focus();
    });
  }
  // Runs a DOM update inside a view transition where the browser supports it.
  function transition(update, onFinish) {
    if (!document.startViewTransition || reduced() || document.hidden) { update(); if (onFinish) onFinish(); return Promise.resolve(); }
    const t = document.startViewTransition(update);
    t.ready.catch(() => {});
    t.finished.catch(() => {}).finally(() => { if (onFinish) onFinish(); });
    return t.updateCallbackDone.catch(() => {});
  }
  window.FINDS_UI = {toast, confirm: confirmAction, transition, esc};
})();
