(() => {
  const config = window.FINDS_CONFIG;
  // Auth may remove the URL fragment before the router runs; preserve invite intent.
  window.FINDS_INVITE_RETURN = /(?:^#|&)type=invite(?:&|$)/.test(location.hash);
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
  window.FINDS_LOAD = async () => {
    const [shops,products] = await Promise.all([allRows('buyer_shops','id'),allRows('buyer_products','id')]);
    shops.sort((a,b)=>a.sort_order-b.sort_order || a.id.localeCompare(b.id));
    const d=window.FINDS_DATA;
    d.shops=shops.map(s=>({id:s.id,name:s.name,description:s.description,logo:s.logo,cover:s.cover,instagram:s.instagram,deliveryTimes:s.delivery_times,otherCitiesDays:s.other_cities_days}));
    d.products=products.map(p=>({id:p.id,shop:p.shop_id,name:p.name,price:p.price,size:p.size,condition:p.condition,style:p.style,itemType:p.item_type,status:p.status,image:p.image,alternateImage:p.alternate_image}));
    const preferredStyles=['Grunge','Coquette','Streetwear','90s Vintage','Old Money'];
    const preferredItems=['Skirts','Tops','Blouses','Dresses','Hoodies','Trousers','T-shirts','Jeans','Shirts','Knitwear','Blazers'];
    const sort = (all,preferred)=>[...new Set(all.filter(Boolean))].sort((a,b)=>{const ai=preferred.indexOf(a),bi=preferred.indexOf(b);return (ai<0?999:ai)-(bi<0?999:bi)||a.localeCompare(b)});
    d.styles=sort(d.products.map(p=>p.style),preferredStyles);d.productTypes=sort(d.products.map(p=>p.itemType),preferredItems);
  };
})();
