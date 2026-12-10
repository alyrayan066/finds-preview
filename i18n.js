// Arabic for the whole interface, right to left.
// The pages are written in English; when Arabic is chosen, every interface phrase is swapped for its
// Arabic version as it is drawn (exact phrases from AR, phrases with numbers or names from RULES).
// What sellers and buyers write (piece names, descriptions, reviews, shop names) is never translated
// and keeps its own direction. The choice is remembered on this device.
(() => {
  const KEY = 'finds-lang';
  // Pages under ar/ (ar/, ar/p/<id>/, ar/s/<id>/) are the Arabic addresses search engines index; they always show Arabic.
  const SITE_PATH = (() => { const b = document.querySelector('base'); try { return b ? new URL(b.href).pathname : location.pathname.replace(/[^/]*$/, ''); } catch { return '/'; } })();
  const sitePart = () => location.pathname.startsWith(SITE_PATH) ? location.pathname.slice(SITE_PATH.length) : '';
  const onArabicPath = /^ar(\/|$)/.test(sitePart());
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) === 'ar' ? 'ar' : 'en'; } catch {}
  if (onArabicPath) { lang = 'ar'; try { localStorage.setItem(KEY, 'ar'); } catch {} }
  const AR = window.FINDS_AR || {};
  const RULES = [
    [/^(\d+) available, (\d+) sold$/, m => `${m[1]} متاحة، ${m[2]} مُباعة`],
    [/^, (\d+) available$/, m => `، ${m[1]} متاحة`],
    [/^(\d+) pieces? waiting for the right person\.$/, m => `${m[1]} قطعة بانتظار الشخص المناسب.`],
    [/^See all (\d+)$/, m => `عرض الكل (${m[1]})`],
    [/^(\d+)[–-](\d+) days$/, m => `${m[1]}–${m[2]} أيام`],
    [/^(\d+) days$/, m => `${m[1]} أيام`],
    [/^We share your name, phone and address with the seller only to deliver your order\. The Finds admin can see order history\. For complaints or questions about your data, contact (.+)\.$/, m => `نشارك اسمك وهاتفك وعنوانك مع البائع فقط لتوصيل طلبك. يمكن لمشرف Finds رؤية سجل الطلبات. للشكاوى أو الأسئلة عن بياناتك تواصل مع ${m[1]}.`],
    [/^EGP ([\d,.]+)$/, m => `${m[1]} ج.م`],
    [/^EGP ([\d,.]+) owed to Finds$/, m => `${m[1]} ج.م مستحقة لـ Finds`],
    [/^Credit EGP ([\d,.]+)$/, m => `رصيد ${m[1]} ج.م`],
    [/^Size (.+)$/, m => `مقاس ${m[1]}`],
    [/^(\d+) (pieces|piece)$/, m => `${m[1]} ${m[1] === '1' ? 'قطعة' : 'قطع'}`],
    [/^(\d+) (pieces|piece) for sale$/, m => `${m[1]} ${m[1] === '1' ? 'قطعة' : 'قطع'} للبيع`],
    [/^(\d+) available now$/, m => `${m[1]} متاحة الآن`],
    [/^\((\d+) (reviews|review)\)$/, m => `(${m[1]} ${m[1] === '1' ? 'تقييم' : 'تقييمات'})`],
    [/^Usually ships within (\d+) days$/, m => `يُشحن عادةً خلال ${m[1]} أيام`],
    [/^Hi, (.+)$/, m => `أهلاً، ${m[1]}`],
    [/^(\d+) unread\.$/, m => `${m[1]} غير مقروءة.`],
    [/^Following (.+)\. New pieces show up in your notifications\.$/, m => `أنت تتابع ${m[1]}. ستظهر القطع الجديدة في إشعاراتك.`],
    [/^Follow (.+)\?$/, m => `متابعة ${m[1]}؟`],
    [/^Save (.+)$/, m => `حفظ ${m[1]}`, el => el && el.matches?.('[data-save]')],
    [/^(.+) added (\d+) new pieces?$/, m => `${m[1]} أضاف ${m[2]} ${m[2] === '1' ? 'قطعة جديدة' : 'قطع جديدة'}`],
    [/^New (\d)-star review$/, m => `تقييم جديد ${m[1]} نجوم`],
    [/^A buyer reviewed order (\S+) \((.+)\)\.$/, m => `أحد المشترين قيّم الطلب ${m[1]} (${m[2]}).`],
    [/^New order (\S+): (.+)$/, m => `طلب جديد ${m[1]}: ${m[2]}`],
    [/^Order (\S+) placed and confirmed$/, m => `تم تقديم الطلب ${m[1]} وتأكيده`],
    [/^Order (\S+)$/, m => `الطلب ${m[1]}`],
    [/^Showing the latest (\d+)/, m => `عرض أحدث ${m[1]}`],
    [/^Verified on (.+): “(.+)”$/, m => `تم التحقق في ${m[1]}: «${m[2]}»`],
    [/^on (.+): $/, m => `في ${m[1]}: `],
    [/^Show photo (\d+) of (\d+)$/, m => `عرض الصورة ${m[1]} من ${m[2]}`],
    [/^(\d+) out of 5 stars$/, m => `${m[1]} من 5 نجوم`],
    [/^(\d+) stars?$/, m => `${m[1]} ${m[1] === '1' ? 'نجمة' : 'نجوم'}`],
    [/^(.+), photo (\d+)$/, m => `${m[1]}، صورة ${m[2]}`],
    [/^Photos of (.+)$/, m => `صور ${m[1]}`],
    [/^More from (.+)$/, m => `المزيد من ${m[1]}`],
    [/^Remove (.+)$/, m => `إزالة ${m[1]}`, el => el && el.closest?.('[data-unsave]')],
    [/^(.+) — Finds$/, m => `${tr(m[1]) || m[1]} — Finds`],
    [/^(\d+) need attention$/, m => `${m[1]} تحتاج متابعة`],
    [/^(\d+) orders need action$/, m => `${m[1]} طلبات تحتاج إجراء`],
    [/^You’re signed in as (.+)\. Manage your (shop|marketplace) from the dashboard\.$/, m => `أنت مسجّل الدخول باسم ${m[1]}. أدِر ${m[2] === 'shop' ? 'متجرك' : 'السوق'} من لوحة التحكم.`],
    [/^We sent a confirmation link to (.+)\. Your email changes once you open it\.$/, m => `أرسلنا رابط تأكيد إلى ${m[1]}. سيتغير بريدك بعد فتحه.`],
    [/^Waiting for you to confirm (.+)\. Check that inbox for the link\.$/, m => `بانتظار تأكيد ${m[1]}. افتح ذلك البريد لتجد الرابط.`],
    [/^No pieces or shops match “(.+)”$/, m => `لا توجد قطع أو متاجر تطابق «${m[1]}»`],
    [/^See every result for “(.+)”$/, m => `عرض كل النتائج لـ «${m[1]}»`],
    [/^(\d+) pieces?, (\d+) available$/, m => `${m[1]} قطعة، ${m[2]} متاحة`],
    [/^Delivery estimate: (\S+) days$/, m => `مدة التوصيل المتوقعة: ${m[1]} أيام`],
    [/^Delivery estimate: (\S+) days · Courier:$/, m => `مدة التوصيل المتوقعة: ${m[1]} أيام · شركة الشحن:`],
    [/^Emails \((\d+) sent\)$/, m => `الرسائل (${m[1]} مُرسلة)`],
    [/^Emails \((\d+) sent, (\d+) failed\)$/, m => `الرسائل (${m[1]} مُرسلة، ${m[2]} فشلت)`],
    [/^Owed EGP ([\d,.]+)$/, m => `مستحق ${m[1]} ج.م`],
    [/^(\d+) buyer accounts · (\d+) sellers · (\d+) admins$/, m => `${m[1]} حساب مشترٍ · ${m[2]} بائع · ${m[3]} مشرف`],
    [/^You have (\d+) open orders?\.$/, m => `لديك ${m[1]} ${m[1] === '1' ? 'طلب مفتوح' : 'طلبات مفتوحة'}.`],
    [/^(\d+) orders, not counting cancelled or returned$/, m => `${m[1]} طلب، دون احتساب الملغاة أو المُرتجعة`],
    [/^You owe Finds EGP ([\d,.]+) in commission\.$/, m => `عليك لـ Finds عمولة ${m[1]} ج.م.`],
    [/^Signed in as$/, () => 'مسجّل الدخول باسم'],
    [/^, an? (seller|admin|buyer)\.$/, m => `، ${({seller: 'بائع', admin: 'مشرف', buyer: 'مشترٍ'})[m[1]]}.`],
    [/^due in (.+)$/, m => `مستحق خلال ${m[1]}`],
    [/^due now$/, () => 'مستحق الآن'],
    [/^Last (\d+) days$/, m => `آخر ${m[1]} يوماً`],
    [/^Commission start: (.+) · first (\d+) days free$/, m => `بداية العمولة: ${m[1]} · أول ${m[2]} يومًا مجانًا`],
    [/^(?:· )?EGP ([\d,.]+) · ordered (.+)$/, m => `${m[0].startsWith('·') ? '· ' : ''}${m[1]} ج.م · طُلب ${m[2]}`],
    [/^(.+) You can’t undo this\.$/, m => AR[m[1]] ? `${AR[m[1]]} لا يمكن التراجع عن ذلك.` : null],
    [/^The same login works here and in the Finds Importer app\. (.+)$/, m => AR[m[1]] ? `${AR['The same login works here and in the Finds Importer app.']} ${AR[m[1]]}` : null],
    [/^Your commission period starts when your shop goes live, beginning with (\d+) free days\.$/, m => `تبدأ فترة العمولة عند نشر متجرك، بدءًا بـ ${m[1]} يومًا مجانيًا.`],
    [/^(.+) ·$/, m => AR[m[1]] ? `${AR[m[1]]} ·` : null],
    [/^· (.+)$/, m => AR[m[1]] ? `· ${AR[m[1]]}` : null],
  ];
  const norm = s => s.replace(/\s+/g, ' ').trim();
  function tr(text, el) {
    const key = norm(text);
    if (!key) return null;
    if (Object.prototype.hasOwnProperty.call(AR, key)) return AR[key];
    for (const [re, fn, only] of RULES) {
      if (only && !only(el)) continue;
      const m = key.match(re);
      if (m) return fn(m);
    }
    return null;
  }
  // Text the person wrote stays as written.
  const KEEP = '[translate="no"],[dir="auto"],script,style,textarea,code,.product-name,.product-shop,.shop-name,.store-identity h1,.detail-copy h1,.detail-description,.store-description,.review-body,.review-who,.saved-name,.saved-shop,.rail-label,.detail-shop,.sticky-order-copy span,.search-hit-name,.dash-piece-name,.account-order-name,.summary-name,.order-detail-meta,.dash-review p,.search-hit strong';
  const done = new WeakMap();
  function textNode(node) {
    const el = node.parentElement;
    if (!el || el.closest(KEEP)) return;
    const value = node.nodeValue;
    if (done.get(node) === value) return;
    const out = tr(value, el);
    if (out != null) {
      if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', norm(value));
      const lead = value.match(/^\s*/)[0], trail = value.match(/\s*$/)[0];
      node.nodeValue = lead + out + trail;
    }
    done.set(node, node.nodeValue);
  }
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
  function attrs(el) {
    if (el.closest(KEEP) && !el.matches('[data-save],[data-unsave]')) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const out = tr(v, el);
      if (out != null && out !== v) el.setAttribute(a, out);
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { textNode(root); return; }
    if (root.nodeType !== 1) return;
    attrs(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n;
    while ((n = it.nextNode())) n.nodeType === 3 ? textNode(n) : attrs(n);
  }

  function switcher() {
    document.querySelectorAll('[data-lang-toggle]').forEach(b => {
      b.textContent = lang === 'ar' ? 'English' : 'العربية';
      b.lang = lang === 'ar' ? 'en' : 'ar';
      b.setAttribute('aria-label', lang === 'ar' ? 'View Finds in English' : 'عرض Finds بالعربية');
      b.onclick = () => set(lang === 'ar' ? 'en' : 'ar');
    });
  }
  function set(next) {
    try { localStorage.setItem(KEY, next); } catch {}
    const rest = sitePart().replace(/^ar(\/|$)/, '');
    const path = /^([ps]\/[^/]+\/?)?$/.test(rest) ? SITE_PATH + (next === 'ar' ? 'ar/' : '') + rest : location.pathname;
    if (path === location.pathname) location.reload();
    else location.assign(path + location.search + location.hash);
  }
  function start() {
    switcher();
    if (lang !== 'ar') return;
    walk(document.body);
    if (document.title) document.title = tr(document.title) || document.title;
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') textNode(m.target);
        else if (m.type === 'attributes') attrs(m.target);
        else m.addedNodes.forEach(walk);
      }
    }).observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS});
    const title = document.querySelector('title');
    if (title) new MutationObserver(() => { const t = tr(document.title); if (t && t !== document.title) document.title = t; }).observe(title, {childList: true, characterData: true, subtree: true});
  }
  if (lang === 'ar') { document.documentElement.lang = 'ar'; document.documentElement.dir = 'rtl'; }
  window.FINDS_I18N = {lang, locale: lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', t: s => (lang === 'ar' && tr(s)) || s, set};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
