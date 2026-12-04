(() => {
  const config = window.FINDS_CONFIG;
  // Auth may remove the URL fragment before the router runs; preserve invite intent.
  window.FINDS_INVITE_RETURN = /(?:^#|&)type=(?:invite|recovery)(?:&|$)/.test(location.hash);
  // Photos uploaded as name_m.webp have a small preview at name_t.webp for grids and lists.
  window.FINDS_PREVIEW = src => /\/product-photos\/[^?#]+_m\.webp$/.test(String(src || '')) ? String(src).replace(/_m\.webp$/, '_t.webp') : src;
  window.FINDS_DATA = {brand:'finds',logoImage:'images/finds-logo-blue.svg',tagline:'Your style. All in one place.',policyEmail:config.contactDetails,styles:[],productTypes:[],shops:[],products:[]};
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
    const [shops,products] = await Promise.all([allRows('buyer_shops','id'),allRows('buyer_products','id')]);
    shops.sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
    const d=window.FINDS_DATA;
    d.shops=shops.map(s=>({id:s.id,name:s.name,description:s.description,logo:s.logo,cover:s.cover,instagram:s.instagram,deliveryTimes:s.delivery_times,otherCitiesDays:s.other_cities_days,paymentNote:s.payment_note||''}));
    d.products=products.map(p=>({id:p.id,shop:p.shop_id,name:p.name,price:p.price,size:p.size,condition:p.condition,style:p.style,itemType:p.item_type,status:p.status,image:p.image,alternateImage:p.alternate_image,description:p.description||'',photos:Array.isArray(p.photos)&&p.photos.length?p.photos:[p.image,p.alternate_image].filter(Boolean)}));
    // Both public browsing and seller forms use these same editable lists.
    d.styles=[...config.styles]; d.productTypes=[...config.itemTypes];
    d.loadedAt=Date.now();
  }
})();
