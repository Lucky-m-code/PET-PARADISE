/* Pet Paradise storefront — zero dependency client, same-origin authenticated API */
const $ = (q, root=document)=>root.querySelector(q);
const $$ = (q, root=document)=>[...root.querySelectorAll(q)];
const esc = s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n=>`${Number(n||0).toLocaleString('en-ET')} ETB`;
const photo=(url,alt='',cls='')=> url ? `<img class="${cls}" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer">`:'';
// The launch catalogue is intentionally limited to dog/cat houses and food.
const quickCollections=[
 {slug:'dog-houses',label:'Dog Houses',species:'Dogs',category:'Dog Houses',icon:'🏡',caption:'Handmade wooden homes'},
 {slug:'cat-houses',label:'Cat Houses',species:'Cats',category:'Dog Houses',icon:'🐈',caption:'Cosy spaces for cats'},
 {slug:'dog-food',label:'Dog Food',species:'Dogs',category:'Food',icon:'🥣',caption:'Everyday dog essentials'},
 {slug:'cat-food',label:'Cat Food',species:'Cats',category:'Food',icon:'🐟',caption:'Everyday cat essentials'}
];
const isLaunchProduct=p=>p&&['Dogs','Cats'].includes(p.species)&&
 ((p.category==='Dog Houses')||(p.category==='Food'&&p.subcategory!=='dog-treats'));
const quickCollectionBySlug=Object.fromEntries(quickCollections.map(c=>[c.slug,c]));
const staffPath='/caninecontrollers',supplierPath='/supplier';
function dashPath(role){return role==='admin'?staffPath:supplierPath;}
const state={collection:'',config:{demoMode:true,liveCommerce:false,paymentConfigured:false,paymentDetails:null},user:null,destination:null,csrf:'',products:[],services:[],cart:[],route:location.pathname,filter:'All',species:'All Pets',serviceCategory:'All',search:'',accountTab:'overview',dashTab:'overview',dashboard:null,orders:[],bookings:[],quotes:[],pets:[],adoptionInterests:[],supplierApplication:null,authTab:'login',modal:null,addresses:[],pendingBasket:false};
try{state.cart=JSON.parse(localStorage.getItem('cp-cart')||'[]');if(!Array.isArray(state.cart))state.cart=[];}catch{state.cart=[];}
const persist=()=>{localStorage.setItem('cp-cart',JSON.stringify(state.cart));$('#cart-count').textContent=state.cart.reduce((n,x)=>n+x.quantity,0);};
function toast(message,error=false){const root=$('#toast-root');const el=document.createElement('div');el.className='toast'+(error?' error':'');el.textContent=message;root.append(el);setTimeout(()=>el.remove(),4600);}
async function request(path,options={}){
 const headers={'Accept':'application/json',...(options.body?{'Content-Type':'application/json'}:{}),...(options.method&&!['GET','HEAD'].includes(options.method.toUpperCase())?{'X-CSRF-Token':state.csrf}:{})};
 let r;try{r=await fetch('/api'+path,{...options,credentials:'same-origin',headers:{...headers,...options.headers},body:options.body&&typeof options.body!=='string'?JSON.stringify(options.body):options.body});}catch{throw Error('Cannot connect to the server. Try again.');}
 let result;try{result=await r.json();}catch{result={};}
 if(!r.ok)throw Error(result.error||`Request failed (${r.status})`);
 if(result.csrf)state.csrf=result.csrf;
 return result;
}
const api=(path,method='GET',body)=>request(path,{method,...(body!==undefined?{body}:{})});
async function refresh(){const [products,services,me,csrf,config]=await Promise.all([api('/products'),api('/services'),api('/auth/me'),api('/csrf'),api('/config')]);state.products=products.products.filter(isLaunchProduct);state.cart=state.cart.filter(item=>state.products.some(p=>p.id===item.id));state.services=services.services;state.user=me.user;state.destination=me.destination;state.csrf=csrf.csrf;state.config=config;updateSiteShell();await loadAddresses();persist();render();}
function syncRoute(route){
 const url=new URL(route,location.origin);
 state.route=url.pathname;state.collection='';state.search='';state.filter='All';state.species='All Pets';
 if(url.pathname==='/shop'){
  const collection=url.searchParams.get('collection');
  if(collection&&quickCollectionBySlug[collection]){
   state.collection=collection;state.filter=quickCollectionBySlug[collection].category;
   state.species=quickCollectionBySlug[collection].species;
  }else{
   const species=url.searchParams.get('species'),category=url.searchParams.get('category');
   if(['Dogs','Cats','Birds','Fish','Small Pets'].includes(species))state.species=species;
   if(['Food','Dog Houses'].includes(category))state.filter=category;
  }
  state.search=(url.searchParams.get('q')||'').slice(0,100);
 }else if(url.pathname==='/services'){
  const species=url.searchParams.get('species');
  if(['Dogs','Cats','Birds','Fish','Small Pets'].includes(species))state.species=species;
 }
}
function updateShopUrl(){
 if(state.route!=='/shop')return;
 const params=new URLSearchParams();
 if(state.collection)params.set('collection',state.collection);
 else{
  if(state.species!=='All Pets')params.set('species',state.species);
  if(state.filter!=='All')params.set('category',state.filter);
 }
 if(state.search)params.set('q',state.search);
 history.replaceState(null,'','/shop'+(params.size?'?'+params.toString():''));
}
function nav(route){history.pushState(null,'',route);syncRoute(route);closeOverlay();render();window.scrollTo({top:0,behavior:'instant'});}
window.addEventListener('popstate',()=>{syncRoute(location.pathname+location.search);closeOverlay();render();});
function closeOverlay(){$('#overlay-root').innerHTML='';state.modal=null;document.body.style.overflow='';}
function drawer(content){document.body.style.overflow='hidden';$('#overlay-root').innerHTML=`<div class="drawer-backdrop" data-action="close-overlay"><aside class="drawer" role="dialog" aria-modal="true" aria-label="Shopping basket">${content}</aside></div>`;}
function modal(title,content,large=false,variant=''){state.modal=title;document.body.style.overflow='hidden';$('#overlay-root').innerHTML=`<div class="modal-backdrop ${variant}" data-action="close-overlay"><div class="modal ${large?'modal-large':''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-top"><h2>${esc(title)}</h2><button class="close-btn" data-action="close-overlay" aria-label="Close dialog">×</button></div><div class="modal-content">${content}</div></div></div>`;}
const shell=(title,subtitle='')=>`<section class="page-hero page-hero-compact"><div class="wrap"><div class="breadcrumbs"><a href="/" data-nav="home">Home</a> / ${esc(title)}</div></div></section>`;
const button=(text,action,attrs='')=>`<button class="button button-primary" data-action="${action}" ${attrs}>${esc(text)}</button>`;
const siteFields={
 "announcement": [
  "Header announcement",
  "We confirm stock and delivery details before processing your order.",
  "text"
 ],
 "headerTagline": [
  "Header tagline",
  "Dog & cat houses · Pet food",
  "text"
 ],
 "footerIntro": [
  "Footer introduction",
  "Beginning with handmade dog and cat houses, plus food for dogs and cats. Other collections are coming soon.",
  "text"
 ],
 "footerNote": [
  "Footer note",
  "We are beginning with dog and cat houses and pet food. Care services, adoption and accessories are coming soon. Stock, delivery and prices must be confirmed before fulfilling real orders.",
  "text"
 ],
 "homeHeading": [
  "Home headline",
  "Good things for every pet.",
  "text"
 ],
 "homeSubtitle": [
  "Home subtitle",
  "Trending products, services & deals",
  "text"
 ],
 "petHeading": [
  "Pet category heading",
  "Who are we shopping for?",
  "text"
 ],
 "petIntro": [
  "Pet category introduction",
  "Pick your pet and we will show what suits them.",
  "text"
 ],
 "catalogueNote": [
  "Home catalogue note",
  "Dog houses first, then cat houses and pet food.",
  "text"
 ],
 "comingNote": [
  "Coming-soon note",
  "We're working on a few more things for your pets. These aren't available to book or buy yet.",
  "text"
 ],
 "aboutHeading": [
  "Story page heading",
  "Built with our hands. Growing with our community.",
  "text"
 ],
 "aboutStory": [
  "Story page paragraphs",
  "Pet Paradise started as a wooden dog-house workshop in Ethiopia. More than 800 customers trusted us to build a place for their dogs to call home.\n\nWe’re growing into something broader: one place to find pet essentials, thoughtful care and dependable delivery — for dogs, cats, birds, fish and small pets.",
  "text"
 ],
 "aboutProducts": [
  "Story product note",
  "Our own wooden homes and a carefully chosen catalogue of everyday goods.",
  "text"
 ],
 "aboutService": [
  "Story service note",
  "We confirm the details of your order and keep you informed.",
  "text"
 ],
 "aboutDelivery": [
  "Story delivery note",
  "Practical, scheduled deliveries and sensible transport for heavier orders.",
  "text"
 ],
 "faqDelivery": [
  "FAQ delivery answer",
  "We deliver to selected areas of Addis Ababa. Choose your delivery location at checkout to see the delivery fee.",
  "text"
 ],
 "faqQuotes": [
  "FAQ custom houses answer",
  "Yes. Sign in and submit your dimensions and preferences for a quotation.",
  "text"
 ],
 "faqProviders": [
  "FAQ pet care answer",
  "Check the care page for service updates.",
  "text"
 ],
 "faqPayment": [
  "FAQ payment answer",
  "Checkout shows the Pet Paradise bank or Telebirr details. Transfer the displayed total and attach your receipt when you place the order.",
  "text"
 ],
 "deliveryIntro": [
  "Delivery page introduction",
  "Orders will be consolidated, packed and delivered on planned routes in selected Addis Ababa zones.",
  "text"
 ],
 "careIntro": [
  "Care page introduction",
  "General tips to get you started. Every animal is different, so ask your vet about your own pet.",
  "text"
 ],
 "careNote": [
  "Care page note",
  "This is general information, not veterinary advice.",
  "text"
 ],
 "petsNote": [
  "My pets page note",
  "Care reminders are personal notes only. Follow your veterinarian's advice for vaccinations, treatments and health decisions.",
  "text"
 ],
 "petsImage": [
  "My pets account photo",
  "https://images.unsplash.com/photo-1573865526739-10659fec78a5?w=1000&q=85",
  "image"
 ],
 "petsGuestImage": [
  "My pets sign-in photo",
  "https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=1100&q=85",
  "image"
 ],
 "aboutImage": [
  "Story page photo",
  "https://images.unsplash.com/photo-1517849845537-4d257902454a?w=1200&q=85",
  "image"
 ],
 "servicesImage": [
  "Services page photo",
  "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=1100&q=85",
  "image"
 ],
 "vetImage": [
  "Veterinary feature photo",
  "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?w=700&q=82",
  "image"
 ],
 "groomingImage": [
  "Grooming feature photo",
  "https://images.unsplash.com/photo-1517849845537-4d257902454a?w=700&q=82",
  "image"
 ],
 "accessoriesImage": [
  "Accessories feature photo",
  "https://images.unsplash.com/photo-1537151625747-768eb6cf92b2?w=700&q=82",
  "image"
 ],
 "dogImage": [
  "Dog category photo",
  "/images/pets/dog.webp",
  "image"
 ],
 "catImage": [
  "Cat category photo",
  "/images/pets/cat.webp",
  "image"
 ],
 "rabbitImage": [
  "Rabbit category photo",
  "/images/pets/rabbit.webp",
  "image"
 ],
 "fishImage": [
  "Fish category photo",
  "/images/pets/fish.webp",
  "image"
 ],
 "birdImage": [
  "Other pets category photo",
  "/images/pets/bird.webp",
  "image"
 ],
 "dogOfferImage": [
  "Dog houses feature photo",
  "",
  "image"
 ],
 "catOfferImage": [
  "Cat houses feature photo",
  "",
  "image"
 ],
 "foodOfferImage": [
  "Food feature photo",
  "",
  "image"
 ],
 "brandImage": [
  "Store logo",
  "",
  "image"
 ],
 "comingHeading": [
  "Upcoming features heading",
  "Coming soon",
  "text"
 ],
 "homeCatalogueHeading": [
  "Home catalogue heading",
  "All products",
  "text"
 ],
 "offersHeading": [
  "Offers section heading",
  "Special offers",
  "text"
 ],
 "trustDelivery": [
  "Home delivery note",
  "Pin your address once, reuse it every time",
  "text"
 ],
 "trustPayment": [
  "Home payment note",
  "Send your screenshot while ordering",
  "text"
 ],
 "trustVerification": [
  "Home order processing note",
  "Your order is processed once it is approved",
  "text"
 ],
 "trustProducts": [
  "Home product note",
  "Handmade houses and everyday food",
  "text"
 ]
};
const siteValue=key=>state.config.siteContent?.[key]??siteFields[key][1];
const siteText=key=>esc(siteValue(key));
const siteImage=key=>esc(siteValue(key));
const siteParagraphs=key=>siteValue(key).split(/\n\s*\n/).map(p=>`<p>${esc(p)}</p>`).join('');
function updateSiteShell(){
 for(const element of $$('[data-site-text]')){element.textContent=siteValue(element.dataset.siteText);element.hidden=!element.textContent;}
 for(const mark of $$('[data-brand-mark]')){
  const url=siteValue('brandImage');
  mark.innerHTML=url?photo(url,'','brand-upload'):'✿';
 }
}
function siteContentPanel(){
 const sections=[['Text and notices','text'],['Images and logo','image']];
 return sections.map(([heading,kind])=>`<section class="panel content-panel"><div class="panel-header"><h3>${heading}</h3></div><div class="panel-body content-grid">${Object.entries(siteFields).filter(([,field])=>field[2]===kind).map(([key,[label]])=>`<form id="site-content-${key}" data-key="${key}" class="content-entry site-content-form"><label class="form-field">${esc(label)}${kind==='image'?'<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required>':`<textarea name="value" maxlength="1200" rows="3">${siteText(key)}</textarea>`}</label>${kind==='image'?photo(siteValue(key),label,'content-preview'):''}${kind==='image'&&['dogImage','catImage','rabbitImage','fishImage','birdImage'].includes(key)?'<p class="hint">Use a transparent PNG or WebP cutout so the pet can extend above the tile.</p>':''}<div class="content-actions"><button type="submit" class="button button-primary button-small">${kind==='image'?'Upload photo':'Save text'}</button>${Object.hasOwn(state.config.siteContent||{},key)?`<button type="button" data-action="restore-site-content" data-id="${key}" class="button button-outline button-small">Restore default</button>`:''}</div></form>`).join('')}</div></section>`).join('');
}
async function saveSiteContent(key,value){
 const response=await api('/dashboard/site-content','PATCH',{key,value});
 state.config.siteContent=response.content;updateSiteShell();render();toast(response.message);
}
function editProductCopy(id){
 const product=state.dashboard?.products?.find(p=>p.id===id);
 if(!product)return;
 modal('Edit product listing',`${photo(product.imageUrl,product.title,'content-preview')}<form id="edit-product-copy-form" data-product="${esc(id)}"><label class="form-field">Product name<input name="title" minlength="3" maxlength="120" required value="${esc(product.title)}"></label><label class="form-field">Product description<textarea name="description" minlength="8" maxlength="600" required>${esc(product.description)}</textarea></label><label class="form-field">Replacement photo<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>${product.isDemo?'<label class="check-row"><input type="checkbox" name="publishSample"> Convert to a live listing using verified product details and an uploaded photo</label>':''}<button type="submit" class="button button-primary full-width">Save listing</button></form>`);
}
const sampleTag=isDemo=>isDemo?'<span class="product-tag">SAMPLE LISTING</span>':'';
const cartQuantity=id=>state.cart.find(x=>x.id===id)?.quantity||0;
function cardCartControls(p){const q=cartQuantity(p.id),limit=Math.min(20,p.stock||0);return q?`<div class="card-quantity" role="group" aria-label="${esc(p.title)} basket quantity"><button type="button" data-action="card-minus" data-id="${esc(p.id)}" aria-label="Remove one ${esc(p.title)}">−</button><span class="card-quantity-count" aria-live="polite">✓ ${q} in basket</span><button type="button" data-action="add-cart" data-id="${esc(p.id)}" aria-label="Add another ${esc(p.title)}" ${q>=limit?'disabled':''}>+</button></div>`:`<button class="card-add-button" type="button" data-action="add-cart" data-id="${esc(p.id)}" ${limit<1?'disabled':''}>${limit?'＋ Add to basket':'Out of stock'}</button>`;}
function productCard(p){const onSale=p.salePrice>0&&p.regularPrice>p.price,q=cartQuantity(p.id);return `<article class="product-card" data-product-id="${esc(p.id)}"><div class="product-image ${p.imageUrl?'':'product-image-empty'}">${photo(p.imageUrl,p.title)}${sampleTag(p.isDemo)}${onSale?`<span class="sale-ribbon">${p.isDemo?'DEMO OFFER':'SPECIAL OFFER'}</span>`:''}<span class="basket-photo-count" ${q?'':'hidden'} aria-live="polite">✓ ${q} in basket</span></div><div class="product-info"><span class="cat-label">${esc(p.species||'Dogs')} · ${esc(p.category==='Dog Houses'?(p.species==='Cats'?'Cat Houses':'Dog Houses'):p.category)}</span><h3>${esc(p.title)}</h3><p>${esc(p.description)}</p><div class="product-price"><div class="price-stack">${onSale?`<del>${money(p.regularPrice)}</del>`:''}<strong>${money(p.price)}</strong></div></div><div class="card-cart-controls">${cardCartControls(p)}</div><small class="small-caption">${p.stock>0?`${p.fulfillmentMode==='made_to_order'?'Made to order · ':p.fulfillmentMode==='partner'?'Partner sourced · ':''}${p.isDemo?'Sample stock':'Available'}`:'Currently unavailable'}</small></div></article>`;}
function syncCartCards(id){const p=state.products.find(p=>p.id===id);if(!p)return;for(const card of $$('.product-card')){if(card.dataset.productId!==id)continue;const count=cartQuantity(id),badge=$('.basket-photo-count',card),controls=$('.card-cart-controls',card);if(badge){badge.hidden=!count;badge.textContent=`✓ ${count} in basket`;}if(controls)controls.innerHTML=cardCartControls(p);}const live=$('#basket-live');if(live)live.textContent=`${cartQuantity(id)} ${p.title} in basket. ${state.cart.reduce((n,x)=>n+x.quantity,0)} items total.`;}

function serviceCard(s){const symbols={Veterinary:'🩺',Grooming:'✂',Training:'🎓',Boarding:'🏡',Walking:'🐕','Pet Sitting':'💚','Pet Transport':'🚗'};return `<article class="service-card"><span class="service-icon" aria-hidden="true">${symbols[s.category]||'✿'}</span><span class="cat-label">${esc(s.species||'Dogs')} · ${esc(s.category)}${s.is_demo?' · Sample':''}</span><h3>${esc(s.title)}</h3><p>${esc(s.description)}</p><button data-action="book" data-id="${esc(s.id)}" class="plain-link">Request this service ↗</button></article>`;}
function shelfSection({id,eyebrow,title,subtitle,items,theme='',emptyText='No products available in this collection yet.'}){
 return `<section class="shelf-section ${theme}" aria-labelledby="${id}-title"><div class="wrap"><div class="shelf-head"><div><span class="eyebrow">${esc(eyebrow)}</span><h2 id="${id}-title">${esc(title)}</h2><p>${esc(subtitle)}</p></div><div class="shelf-controls"><button type="button" class="shelf-arrow" data-action="scroll-shelf" data-shelf="${id}" data-direction="-1" aria-label="Scroll ${esc(title)} left">←</button><button type="button" class="shelf-arrow" data-action="scroll-shelf" data-shelf="${id}" data-direction="1" aria-label="Scroll ${esc(title)} right">→</button></div></div><div class="shelf-track" id="shelf-${id}" role="region" aria-label="${esc(title)} products" tabindex="0">${items.length?items.map(productCard).join(''):`<div class="shelf-empty"><span>✦</span><strong>${esc(emptyText)}</strong><a href="/shop" data-nav class="plain-link">Browse the shop ↗</a></div>`}</div></div></section>`;
}
function comingSoonCards(){return `<div class="coming-photo-grid">
  <article class="coming-photo-card"><img src="${siteImage('accessoriesImage')}" alt="Dog with everyday pet accessories" loading="lazy"><div><strong>Pet accessories</strong><span>Coming soon</span></div></article>
  <article class="coming-photo-card"><img src="${siteImage('groomingImage')}" alt="A dog ready for gentle care" loading="lazy"><div><strong>Pet grooming</strong><span>Coming soon</span></div></article>
  <article class="coming-photo-card"><img src="${siteImage('vetImage')}" alt="Pet receiving a veterinary check" loading="lazy"><div><strong>Veterinary care</strong><span>Coming soon</span></div></article>
 </div>`;}
// ----- v2.8 home page blocks: trending strip, pet picker, trust strip, care page -----
function trendingStrip(products){
 const onSale=x=>x.salePrice>0&&x.regularPrice>x.price;
 const picks=[...products.filter(onSale),...products.filter(x=>!onSale(x))].slice(0,10);
 const kindOf=x=>(x.species||'Dogs')+' · '+(x.category==='Dog Houses'?(x.species==='Cats'?'Cat house':'Dog house'):x.category==='Food'?'Food':String(x.category||'Product'));
 const productTile=x=>{const deal=onSale(x),pct=deal?Math.round((1-x.price/x.regularPrice)*100):0;
  return `<article class="trend-card" data-trend-id="${esc(x.id)}"><div class="trend-img">${photo(x.imageUrl,x.title)}<span class="trend-badge ${deal?'is-deal':''}">${deal?'DEAL −'+pct+'%':'FEATURED'}</span></div><div class="trend-info"><span class="trend-kind">${esc(kindOf(x))}</span><h3>${esc(x.title)}</h3><div class="trend-bottom"><span class="trend-price"><strong>${money(x.price)}</strong>${deal?`<del>${money(x.regularPrice)}</del>`:''}</span><button type="button" class="button button-primary button-small" data-action="add-cart" data-id="${esc(x.id)}">Add</button></div></div></article>`;};
 const services=[['✂️','Grooming'],['🩺','Vet visits'],['🏡','Pet sitting']];
 const serviceTile=([icon,name])=>`<a href="/services" data-nav class="trend-card trend-service"><div class="trend-img trend-emoji" aria-hidden="true">${icon}</div><div class="trend-info"><span class="trend-kind">SERVICE</span><h3>${esc(name)}</h3><div class="trend-bottom"><span class="trend-soon">Coming soon</span></div></div></a>`;
 const tiles=[...picks.map(productTile),...services.map(serviceTile)].join('');
 const copy=tiles.replace(/<a href="\/services" data-nav/g,'<a tabindex="-1" href="/services" data-nav').replace(/<button type="button"/g,'<button type="button" tabindex="-1"');
 return `<section class="trend" aria-label="Trending products, services and deals"><div class="wrap trend-head"><div><span class="eyebrow">PET PARADISE · TRENDING NOW</span><h1>${siteText('homeHeading')}</h1><p class="trend-sub">${siteText('homeSubtitle')}</p></div><a href="/shop" data-nav class="plain-link">See everything ↗</a></div><div class="trend-viewport" aria-label="Scrolling list. Hover or touch to pause."><div class="trend-track" style="--trend-time:${Math.max(30,(picks.length+services.length)*6)}s"><div class="trend-set">${tiles}</div><div class="trend-set" aria-hidden="true">${copy}</div></div></div></section>`;
}
function shoppingFor(products){
 const pets=[['Dogs','dog','Dog','#bfe3f2'],['Cats','cat','Cat','#fbe48b'],['Rabbits','rabbit','Rabbit','#c8e8a8'],['Fish','fish','Fish','#e3dcf5'],['Others','bird','Others','#f7c6d2']];
 const tile=([key,file,label,bg])=>{const n=products.filter(x=>x.species===key).length;
  return `<button type="button" class="pet-tile ${n?'':'is-soon'}" data-action="shop-for" data-pet="${key}" style="--tile:${bg}"><span class="pet-art"><img src="${siteImage(file+'Image')}" alt="" width="640" height="440" loading="lazy" decoding="async"></span><strong>${label}</strong><small>${n?n+' item'+(n>1?'s':''):'Coming soon'}</small></button>`;};
 return `<section class="shop-for"><div class="wrap"><div class="shop-for-head"><h2>${siteText('petHeading')}</h2><p>${siteText('petIntro')}</p></div><div class="pet-picker">${pets.map(tile).join('')}</div></div></section>`;
}
function offerCards(products){
 const first=(cat,sp)=>products.find(x=>x.category===cat&&(!sp||x.species===sp));
 const cards=[['Cozy homes','For happy dogs','/houses',first('Dog Houses','Dogs'),'dogOfferImage'],['Warm hideaways','For happy cats','/cat-houses',first('Dog Houses','Cats'),'catOfferImage'],['Everyday meals','Pet food','/shop',first('Food'),'foodOfferImage']];
 return `<section class="offers"><div class="wrap"><div class="offers-head"><h2>${siteText('offersHeading')}</h2><a href="/shop" data-nav class="plain-link">Shop now →</a></div><div class="offer-grid">${cards.map(([sub,title,href,p,slot])=>`<a href="${href}" data-nav class="offer-card"><span class="offer-text"><small>${esc(sub)}</small><strong>${esc(title)}</strong>${p?`<em>From ${money(Math.min(...products.filter(x=>x.category===p.category&&x.species===p.species).map(x=>x.price)))}</em>`:''}</span><span class="offer-art">${photo(state.config.siteContent?.[slot]||p?.imageUrl,'')}</span><span class="offer-go" aria-hidden="true">→</span></a>`).join('')}</div></div></section>`;
}
const trustStrip=()=>`<section class="trust-strip"><div class="wrap trust-grid"><div><span>🚚</span><strong>Delivery in Addis Ababa</strong><small>${siteText('trustDelivery')}</small></div><div><span>🏦</span><strong>Pay by bank or Telebirr</strong><small>${siteText('trustPayment')}</small></div><div><span>✅</span><strong>We check every payment</strong><small>${siteText('trustVerification')}</small></div><div><span>🐾</span><strong>Made for pets we love</strong><small>${siteText('trustProducts')}</small></div></div></section>`;
function renderCare(){
 const guides=[['🐕','Dogs',['Fresh water at all times and meals at regular times.','Daily walks and play that match the breed and age.','Regular vet check-ups and vaccinations as your vet advises.']],['🐈','Cats',['Fresh water and a clean litter tray in a quiet place.','Scratching posts and high places to climb and hide.','Regular vet check-ups and vaccinations as your vet advises.']],['🐇','Rabbits',['Unlimited hay should be the biggest part of the diet.','Fresh leafy greens every day and clean water.','Space to hop, a hiding place, and company of their own kind.']],['🐠','Fish',['Set up and cycle the tank before the fish arrive.','Test the water regularly and change part of it often.','Feed small amounts: too much food spoils the water.']],['🐾','Other pets',['Learn what your species needs before you buy.','Choose a home that is the right size and kept clean.','Find a vet who treats your type of animal.']]];
 return `${shell('Pet care','Simple, friendly care basics.')}<section class="page-content wrap"><div class="care-intro"><h2>Care basics for happy pets</h2><p>${siteText('careIntro')}</p></div><div class="care-grid">${guides.map(([icon,name,tips])=>`<article class="care-card"><div class="care-icon" aria-hidden="true">${icon}</div><h3>${esc(name)}</h3><ul>${tips.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></article>`).join('')}</div><p class="hint" style="margin-top:22px">${siteText('careNote')}</p></section>`;
}
function renderHome(){
 // One simple catalogue with dog houses first. Navigation and category pages remain unchanged.
 const priority=p=>p.category==='Dog Houses'?(p.species==='Dogs'?0:1):2;
 const products=state.products.filter(isLaunchProduct).slice().sort((a,b)=>priority(a)-priority(b));
 return `${trendingStrip(products)}${shoppingFor(products)}${offerCards(products)}
 <section class="section wrap home-shop" id="shop-products" aria-labelledby="home-shop-title"><div class="section-heading home-shop-heading"><div>
   <span class="eyebrow">WHAT WE HAVE TODAY</span><h2 id="home-shop-title">${siteText('homeCatalogueHeading')}</h2><p>${siteText('catalogueNote')}</p>
 </div></div>
 <div class="home-shopping-help" aria-label="How to order"><span><strong>1</strong> Pick what you need</span><span><strong>2</strong> Tap Add to basket</span><span><strong>3</strong> Order from your basket</span></div>
 <div class="product-grid home-product-grid">${products.length?products.map(productCard).join(''):'<div class="empty-state"><h3>No products listed yet</h3><p>Please check back soon.</p></div>'}</div>
 <p class="home-account-note">You can look around without signing in. To order, <a href="/signup" data-nav>create an account</a> or sign in.</p></section>
 ${trustStrip()}
 <section class="home-coming-soon"><div class="wrap"><div class="section-heading home-soon-heading"><div><span class="eyebrow">MORE IS ON THE WAY</span><h2>${siteText('comingHeading')}</h2><p>${siteText('comingNote')}</p></div></div>${comingSoonCards()}</div></section>`;
}
function renderAdoption(){
 const pets=[['Dogs','🐕','Active companions who thrive with attention, play and routine.'],['Cats','🐈','Independent spirits who still need safe homes and loving care.'],['Birds','🦜','Feathered companions with specialist space and enrichment needs.'],['Small Pets','🐇','Small friends who deserve thoughtful housing and everyday care.']];
 return `<section class="adoption-hero"><div class="wrap adoption-hero-inner"><div><span class="eyebrow">A NEW CHAPTER OF CARE</span><h1>Every pet deserves <em>their person.</em></h1><p>We're preparing a responsible adoption directory with vetted rescue partners in Ethiopia. No animals are listed as available until their information and welfare requirements have been confirmed.</p><div class="hero-actions"><button class="button button-primary" data-action="adoption-interest">Register adoption interest ↗</button><a href="#adoption-process" class="button button-outline">How adoption will work ↓</a></div></div><div class="adoption-graphic" aria-hidden="true"><span class="graphic-halo">♡</span><span class="adoption-dog">🐶</span><span class="adoption-cat">🐱</span><span class="adoption-paw">🐾</span></div></div></section>
 <section class="section wrap adoption-content"><div class="section-heading"><div><span class="eyebrow">FIND THE RIGHT COMPANION</span><h2>Who might join your family?</h2><p class="section-description">Explore the categories we hope to support as verified rescue partners join.</p></div></div><div class="adoption-kinds">${pets.map(([name,emoji,detail])=>`<article class="adoption-kind"><span class="adoption-kind-icon">${emoji}</span><h3>${esc(name)}</h3><p>${esc(detail)}</p><button data-action="adoption-interest" data-species="${esc(name)}" class="plain-link">Register interest ↗</button></article>`).join('')}</div><div class="notice adoption-notice"><strong>Adoption listings are not live.</strong> We're not advertising real animals or promising placements until an authorised rescue or rehoming partner has been verified.</div></section>
 <section class="section section-tinted" id="adoption-process"><div class="wrap"><div class="section-heading"><div><span class="eyebrow">RESPONSIBLE REHOMING</span><h2>Good homes, thoughtful matches.</h2></div></div><div class="adoption-steps"><article><span>01</span><h3>Tell us your interests</h3><p>Register which kind of pet you would consider and what kind of home you can provide.</p></article><article><span>02</span><h3>Meet verified partners</h3><p>Once partnerships exist, approved organisations will explain eligibility, health information and animal welfare needs.</p></article><article><span>03</span><h3>Meet and assess</h3><p>Talk through temperament, environment, care costs and any required adoption checks before deciding.</p></article><article><span>04</span><h3>Plan their arrival</h3><p>Prepare a safe home, appropriate food and a care plan, with qualified advice when needed.</p></article></div></div></section>
 <section class="section wrap"><div class="adoption-bottom"><div><span class="eyebrow">A PLACE FOR SECOND CHANCES</span><h2>Interested in adopting?</h2><p>Leave a private expression of interest. This does not reserve an animal or submit a formal application.</p></div><button data-action="adoption-interest" class="button button-primary">Register your interest ↗</button></div></section>`;
}


// ----- home hero slideshow -----
let heroTimer=null,heroIndex=0;
function heroSlider(products){
 const slides=[
  {img:siteValue('dogImage'),alt:'A friendly dog',eyebrow:'PET PARADISE · ADDIS ABABA',title:'Good things for every pet.',text:'Shop dog houses, cat houses and food for your pets. Everything in one place, without the fuss.',cta:'Shop products',href:'#shop-products',h1:true},
  {img:siteValue('catImage'),alt:'A curious cat',eyebrow:'FOR CATS',title:'Cozy houses for cats.',text:'Warm, comfortable places for your cat to rest and play.',cta:'Browse cat houses',href:'/cat-houses',nav:true},
  ...products.filter(x=>x.imageUrl).slice(0,3).map(x=>({img:x.imageUrl,alt:x.title,eyebrow:(x.species||'Dogs')+' · '+(x.category==='Dog Houses'?(x.species==='Cats'?'CAT HOUSES':'DOG HOUSES'):String(x.category||'').toUpperCase()),title:x.title,text:money(x.price),cta:'Shop now',href:'#shop-products'}))
 ];
 heroIndex=0;
 return `<section class="hero-slider" aria-roledescription="carousel" aria-label="Featured at Pet Paradise"><div class="hero-track">${slides.map((x,i)=>`<div class="hero-slide ${i===0?'is-active':''}" role="group" aria-roledescription="slide" aria-label="${i+1} of ${slides.length}"><img src="${esc(x.img)}" alt="${esc(x.alt)}" ${i?'loading="lazy"':'fetchpriority="high"'}><div class="hero-slide-shade"></div><div class="wrap hero-slide-copy"><span class="eyebrow">${esc(x.eyebrow)}</span>${x.h1?`<h1>${esc(x.title)}</h1>`:`<h2 class="hero-slide-title">${esc(x.title)}</h2>`}<p>${esc(x.text)}</p><a href="${esc(x.href)}" ${x.nav?'data-nav':''} class="button button-gold">${esc(x.cta)}</a></div></div>`).join('')}</div><button type="button" class="hero-arrow prev" data-action="hero-prev" aria-label="Previous slide">‹</button><button type="button" class="hero-arrow next" data-action="hero-next" aria-label="Next slide">›</button><div class="hero-dots">${slides.map((x,i)=>`<button type="button" data-action="hero-go" data-i="${i}" class="${i===0?'active':''}" aria-label="Show slide ${i+1}"></button>`).join('')}</div></section>`;
}
function setHeroSlide(i){
 const slides=$$('.hero-slide');if(!slides.length)return;heroIndex=(i+slides.length)%slides.length;
 slides.forEach((el,n)=>el.classList.toggle('is-active',n===heroIndex));$$('.hero-dots button').forEach((el,n)=>el.classList.toggle('active',n===heroIndex));
}
function startHero(){
 if(typeof setInterval!=='function'||typeof clearInterval!=='function')return;
 clearInterval(heroTimer);heroTimer=null;
 if(!$('.hero-slider')||typeof setInterval!=='function'||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
 heroTimer=setInterval(()=>{if(!$('.hero-slider')){clearInterval(heroTimer);return;}if(document.querySelector?.('.hero-slider:hover')||document.hidden)return;setHeroSlide(heroIndex+1);},5000);
}
function renderShop(houses=false,catHouses=false){
 const products=getFilteredProducts(houses,catHouses);
 const housePage=houses||catHouses;
 const title=catHouses?'Cat houses':houses?'Handmade dog houses':'The pet shop';
 const subtitle=catHouses?'Comfortable houses for cats, made with care.':houses?'Our original handmade wooden dog houses.':'We are starting with houses and food for dogs and cats.';
 return `${shell(title,subtitle)}<section class="page-content wrap">
 ${housePage?`<div class="shop-bridge"><a href="${catHouses?'/houses':'/cat-houses'}" data-nav class="button button-outline button-small">${catHouses?'Browse dog houses':'Browse cat houses'} ↗</a>${!catHouses?`<button class="button button-primary button-small" data-action="custom-house">Request a custom dog house</button>`:''}</div>`:`
 <div class="species-filters">${['All Pets','Dogs','Cats'].map(x=>`<button data-action="species" data-species="${esc(x)}" class="chip ${state.species===x?'active':''}">${x==='Dogs'?'🐕 ':x==='Cats'?'🐈 ':''}${esc(x)}</button>`).join('')}</div>
 <div class="shop-tools"><div class="filters">${['All','Dog Houses','Food'].map(c=>`<button class="chip ${state.filter===c?'active':''}" data-action="filter" data-category="${esc(c)}">${c==='All'?'Everything':c==='Dog Houses'?'Houses':esc(c)}</button>`).join('')}</div><form id="shop-search-form" class="shop-search-form" role="search"><label class="search-field"><span aria-hidden="true">⌕</span><input type="search" id="shop-search" name="q" maxlength="100" placeholder="Search houses and pet food" value="${esc(state.search)}" aria-label="Search products" enterkeyhint="search"></label><button type="submit" class="button button-primary button-small">Search</button></form></div>`}
 ${!housePage&&state.collection?`<div class="collection-context"><div><span class="eyebrow">YOU'RE BROWSING</span><strong>${esc(quickCollectionBySlug[state.collection].label)}</strong><p>${esc(quickCollectionBySlug[state.collection].caption)}</p></div><a href="/shop" data-nav class="button button-outline button-small">All products ↗</a></div>`:''}
 <div class="results-count" id="shop-result-count" role="status">${shopResultCount(products)}</div>
 <div class="product-grid" id="shop-results">${shopResultCards(products)}</div>
 ${housePage?`<div class="notice">Houses are subject to stock and size confirmation. Custom designs can be requested through our team.</div>`:''}
 ${!housePage?`<div class="launch-shop-more"><h3>More products are coming soon</h3><p>Accessories, toys, grooming products and supplies for other pets will be added later.</p><a href="/coming-soon" data-nav class="plain-link">What's next? ↗</a></div>`:''}
 </section>`;
}
const searchWords=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
const searchAliases={dogs:'dog',cats:'cat',houses:'house',kennels:'house',kennel:'house',shelters:'house',shelter:'house',foods:'food',kibble:'food'};
const searchTerm=word=>searchAliases[word]||word;
function getFilteredProducts(houses=false,catHouses=false){
 const terms=searchWords(state.search).map(searchTerm);
 return state.products.filter(p=>isLaunchProduct(p)).filter(p=>houses?p.category==='Dog Houses'&&p.species==='Dogs':catHouses?p.category==='Dog Houses'&&p.species==='Cats':(state.filter==='All'||p.category===state.filter)&&(state.species==='All Pets'||p.species===state.species)&&(!state.collection||p.subcategory===state.collection)).filter(p=>{
  const category=p.category==='Dog Houses'?'house':p.category;
  const words=searchWords([p.title,p.description,p.species,category,p.subcategory,'pet'].filter(Boolean).join(' ')).map(searchTerm);
  return terms.every(term=>words.some(word=>term.length>=2?word.startsWith(term):word===term));
 });
}
function shopResultCount(products){
 return `${products.length} product${products.length===1?'':'s'}${state.search.trim()?' found':' to explore'}${state.config.demoMode?' · Sample catalogue':''}`;
}
function shopResultCards(products){
 if(products.length)return products.map(productCard).join('');
 if(state.search.trim())return '<div class="empty-state"><h3>No matching products</h3><p>Try a different search or browse the full catalogue.</p><a href="/shop" data-nav class="plain-link">Browse all products</a></div>';
 return '<div class="empty-state"><h3>No products in this collection yet</h3></div>';
}
function updateShopSearch(query){
 const grid=$('#shop-results'),count=$('#shop-result-count');
 if(state.route!=='/shop'||!grid||!count)return;
 state.search=String(query||'').slice(0,100);updateShopUrl();
 const products=getFilteredProducts();
 grid.innerHTML=shopResultCards(products);count.textContent=shopResultCount(products);
}
function renderComingSoon(section='More pet services and products'){
 return `${shell('Coming soon','We are starting small and growing with care.')}<section class="page-content wrap"><div class="coming-soon-panel"><span class="coming-soon-icon" aria-hidden="true">🐾</span><span class="eyebrow">NEXT CHAPTER</span><h2>${esc(section)} are on the way.</h2><p>Right now we're focusing on dog houses, cat houses, dog food and cat food. Accessories, pet-care services, adoption and products for other pets are planned for later. They are not currently available to order or book.</p>${comingSoonCards()}<div class="hero-actions"><a href="/houses" data-nav class="button button-primary">Shop dog houses</a><a href="/shop?category=Food" data-nav class="button button-outline">Browse pet food</a></div></div></section>`;
}
function renderServices(){
 const categories=['All','Veterinary','Grooming','Walking','Training','Boarding','Pet Sitting','Pet Transport'];
 const visible=state.services.filter(s=>(state.serviceCategory==='All'||s.category===state.serviceCategory)&&(state.species==='All Pets'||s.species===state.species||s.species==='All Pets'));
 return `${shell('Care for every companion','Vets, grooming, walking, training, boarding and more — in one thoughtful place.')}
 <section class="page-content wrap"><div class="care-intro"><div><span class="eyebrow">A LITTLE MORE PEACE OF MIND</span><h2>Great care starts with good connections.</h2><p>Discover care categories and request an appointment with a professional. We confirm identity, qualifications and availability before activating real partners.</p><span class="badge">Service requests ≠ confirmed bookings</span></div><img src="${siteImage('servicesImage')}" alt="Pet receiving professional attention" loading="lazy"></div>
 <div class="notice">${state.config.demoMode?'All providers shown are illustrative examples, not verified businesses. ':''}Service enquiries are never automatically confirmed. Clinical services must be supplied by appropriately licensed professionals.</div>
 <div class="species-filters">${['All Pets','Dogs','Cats','Birds','Fish','Small Pets'].map(x=>`<button class="chip ${state.species===x?'active':''}" data-action="species" data-species="${esc(x)}">${esc(x)}</button>`).join('')}</div>
 <div class="service-filter-panel">${categories.map(c=>`<button class="chip ${state.serviceCategory===c?'active':''}" data-action="service-filter" data-category="${esc(c)}">${c==='All'?'All services':esc(c)}</button>`).join('')}</div>
 <div class="service-grid">${visible.length?visible.map(serviceCard).join(''):'<div class="empty-state"><h3>No services match these filters</h3><p>Try another pet or service.</p></div>'}</div></section>`;
}
function renderAbout(){return `${shell('Our story','A little business with a big love for animals.')}
 <section class="page-content wrap"><div class="story-layout"><div><span class="eyebrow">HOW IT ALL STARTED</span><h2>${siteText('aboutHeading')}</h2>${siteParagraphs('aboutStory')}<a href="/shop" data-nav class="button button-primary">Explore our new world ↗</a></div><img src="${siteImage('aboutImage')}" alt="A dog looking at its owner" loading="lazy"></div><div class="values-grid"><div class="value-card"><h3>✿ Thoughtful by nature</h3><p>${siteText('aboutProducts')}</p></div><div class="value-card"><h3>♡ Trust over hype</h3><p>${siteText('aboutService')}</p></div><div class="value-card"><h3>🚚 Local first</h3><p>${siteText('aboutDelivery')}</p></div></div><div id="faq" class="faq-details"><details><summary>Where do you deliver?</summary><p>${siteText('faqDelivery')}</p></details><details><summary>Can I order a customised wooden house?</summary><p>${siteText('faqQuotes')}</p></details><details><summary>Are pet-care providers verified?</summary><p>${siteText('faqProviders')}</p></details><details><summary>How do I pay?</summary><p>${siteText('faqPayment')}</p></details></div></section>`;}
function renderMyPets(){
 if(!state.user)return `${shell('My pets','A personal little corner for the companions you love.') }<section class="page-content wrap"><div class="pet-hero"><div class="pet-hero-copy"><span class="eyebrow">MEET MY PETS</span><h2>Their world, beautifully organised.</h2><p>Make a profile for each companion, save care notes and keep track of important reminders.</p><button class="button button-primary" data-action="auth">Sign in to begin ↗</button></div><img src="${siteImage('petsGuestImage')}" alt="Relaxed cat" /></div></section>`;
 return `${shell('My pets','Their names, their details, the little things you never want to forget.') }<section class="page-content wrap"><div class="pet-hero"><div class="pet-hero-copy"><span class="eyebrow">A SPECIAL PLACE FOR THEM</span><h2>All their important little details.</h2><p>Profiles, optional owner-entered care notes and reminders. These records are not verified veterinary records.</p><button class="button button-primary" data-action="add-pet">+ Register a pet</button></div><img src="${siteImage('petsImage')}" alt="Cat sitting comfortably" /></div><div class="panel"><div class="panel-header"><h3>My companions (${state.pets.length})</h3><button class="button button-primary button-small" data-action="add-pet">+ Add pet</button></div><div class="panel-body"><div class="pet-cards">${state.pets.length?state.pets.map(petProfileCard).join(''):'<div class="empty-state"><span class="empty-icon">🐾</span><h3>No pet profiles yet</h3><p>Add your first pet to personalise your experience.</p></div>'}</div></div></div><div class="notice">${siteText('petsNote')}</div></section>`;
}
function petProfileCard(p){const icons={Dogs:'🐕',Cats:'🐈',Birds:'🦜',Fish:'🐠','Small Pets':'🐇'};return `<div class="pet-card"><button type="button" class="pet-delete" data-action="delete-pet" data-id="${esc(p.id)}" title="Delete pet profile" aria-label="Delete ${esc(p.name)}">×</button><span class="pet-emoji">${icons[p.species]||'🐾'}</span><h3>${esc(p.name)}</h3><small>${esc(p.species||'Dogs')} · ${esc(p.breed)}${p.age?' · '+esc(p.age):''}</small>${p.reminder_date?`<p class="small-caption" style="margin:10px 0 0">🔔 Reminder: ${esc(p.reminder_date)}</p>`:''}${p.notes?`<p class="small-caption" style="margin:5px 0 0">${esc(p.notes)}</p>`:''}</div>`;}
function renderDelivery(){return `${shell('Delivery, made easier','The little essentials should reach your door without the hassle.')}
<section class="page-content wrap"><div class="section-heading"><div><span class="eyebrow">OUR DELIVERY APPROACH</span><h2>Local routes. Less running around.</h2><p class="muted">${siteText('deliveryIntro')}</p></div></div><div class="delivery-steps"><div class="delivery-step"><span class="step-num">01</span><h3>Build your basket</h3><p>Pick products from our catalogue, including partner-sourced essentials.</p></div><div class="delivery-step"><span class="step-num">02</span><h3>We confirm stock</h3><p>Our team coordinates workshop stock and supplier availability.</p></div><div class="delivery-step"><span class="step-num">03</span><h3>Choose a delivery slot</h3><p>Scheduled delivery is grouped by area; priority delivery is subject to availability.</p></div><div class="delivery-step"><span class="step-num">04</span><h3>Track progress</h3><p>See dispatch updates and contact support if anything changes.</p></div></div>
<div class="section-heading"><div><span class="eyebrow">THE RIGHT VEHICLE FOR THE JOB</span><h2>Small or bulky, we've got a plan.</h2></div></div><div class="vehicle-grid"><div class="vehicle-card"><span class="vehicle-icon">🛵</span><strong>Electric motorbike</strong><p>Planned for lighter food and accessories, where the route, package dimensions and rated cargo capacity allow.</p></div><div class="vehicle-card"><span class="vehicle-icon">🚗</span><strong>Existing car</strong><p>For heavier, oversized and handmade wooden house orders, plus supplier collections.</p></div></div>
<div class="calculator-box"><div><span class="eyebrow">PLAN YOUR DELIVERY</span><h2>Estimate your delivery fee.</h2><p class="muted">Add products to your basket first. The estimate uses actual catalogue weights plus the road distance you enter. Final fees must be confirmed by our team.</p><form id="delivery-calc-form"><div class="two-cols"><label class="form-field">Estimated road distance (km)<input type="number" name="distanceKm" min="0.5" max="30" step="0.5" value="6" required></label><label class="form-field">Preferred delivery<select name="deliverySlot"><option value="scheduled">Scheduled</option><option value="priority">Priority</option></select></label></div><button class="button button-primary" type="submit">Calculate estimate ↗</button> <a href="/shop" data-nav class="button button-outline">Shop first</a></form></div><div class="calculator-result" id="delivery-calc-result"><span class="eyebrow">DELIVERY ESTIMATE</span><h3>Ready when you are.</h3><p class="calc-line">Add products to your basket and enter an estimated driving distance to see a provisional quote.</p></div></div>
<div class="notice" style="margin-top:23px">Delivery is not live yet. The estimate is a planning tool and does not guarantee service coverage, a final price or a delivery time.</div></section>`;}
function renderAccount(){if(!state.user)return `${shell('Your account','Sign in to see your orders, pets and requests.') }<section class="page-content wrap"><div class="panel" style="max-width:600px;margin:auto"><div class="panel-body" style="text-align:center;padding:60px 25px"><div style="font-size:40px">♡</div><h2>Welcome back.</h2><p>Keep your orders, pet profiles and care requests in one place.</p><div class="hero-actions" style="justify-content:center"><button class="button button-outline" data-action="auth">Sign in</button><a href="/signup" data-nav class="button button-primary">Create an account</a></div></div></div></section>`;
 const tabs=[['overview','Overview'],['orders','My orders'],['addresses','My addresses'],['bookings','Service requests'],['quotes','House quotations'],['pets','My pets'],['adoptions','Adoption interest'],['security','Security']];return `${shell('Your account','Your little home for everything pet-related.') }<section class="page-content wrap"><div class="profile-header"><span class="profile-avatar">${esc(state.user.name.charAt(0).toUpperCase())}</span><div><h2>Hello, ${esc(state.user.name.split(' ')[0])}.</h2><p>${esc(state.user.email)} · ${esc(state.user.role)}</p></div></div><div class="account-grid"><aside class="profile-actions">${tabs.map(([id,label])=>`<button data-action="account-tab" data-tab="${id}" class="${state.accountTab===id?'active':''}">${label}</button>`).join('')}${state.user.role!=='customer'?'<button data-action="goto-dashboard">Partner / admin dashboard ↗</button>':''}<button data-action="logout">Sign out ↗</button></aside><div id="account-panel">${accountPanel()}</div></div></section>`;}
function table(headers,rows){return `<div class="table-scroll"><table class="data-table"><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${headers.length}" class="muted">No records yet.</td></tr>`}</tbody></table></div>`;}
const badge=(status)=>`<span class="badge">${esc(status)}</span>`;
function accountPanel(){switch(state.accountTab){
case 'orders':return `<div class="panel"><div class="panel-header"><h3>Your orders & payments</h3><button class="button button-small" data-action="load-account">Refresh</button></div><div class="panel-body"><p class="hint">Your payment screenshot is sent when you place an order. We check the transfer in our account, then process the order. If a receipt is rejected you can send a new one here.</p>${table(['Order','Items','Final total / estimate','Order status','Payment','Action'],state.orders.map(o=>[esc(o.id.slice(0,8)),o.items.map(i=>`${esc(i.title)} × ${i.quantity}`).join('<br>'),money(o.subtotal+o.delivery_fee)+(o.payment_status==='awaiting_confirmation'?'<br><small>Provisional; do not pay yet</small>':''),badge(o.status)+(o.is_demo?' · DEMO':''),badge((o.payment_status||'not_required').replaceAll('_',' ')),['awaiting_proof','rejected'].includes(o.payment_status)?`<button class="button button-primary button-small" data-action="pay-order" data-order="${esc(o.id)}" ${!state.config.paymentConfigured?'disabled':''}>${o.payment_status==='rejected'?'Resubmit receipt':'Pay & upload screenshot'}</button>`:o.payment_status==='awaiting_confirmation'?'Waiting for final price confirmation':o.payment_status==='submitted'?`<a class="plain-link" href="/api/orders/${esc(o.id)}/payment-proof">Receipt uploaded · under review</a>`:o.payment_status==='verified'?'✓ Payment verified':'—']))}</div></div>`;
case 'addresses':return `<div class="panel"><div class="panel-header"><h3>Saved delivery addresses</h3><button class="button button-primary button-small" data-action="add-address">+ Add address</button></div><div class="panel-body"><p class="hint">Name an address once (Home, Office…) and pick it at checkout next time.</p>${table(['Name','Address','Map pin',''],state.addresses.map(a=>[`<strong>${esc(a.label)}</strong>`,esc(a.address)+'<br><small>'+esc(a.area)+'</small>',a.lat!=null?'📍 Pinned':'—',`<button class="button button-outline button-small" data-action="delete-address" data-id="${esc(a.id)}">Remove</button>`]))}</div></div>`;
case 'quotes':return `<div class="panel"><div class="panel-header"><h3>My custom-house enquiries</h3><button class="button button-small" data-action="custom-house">New enquiry</button></div><div class="panel-body">${table(['Dog size','Dimensions','Date','Status'],state.quotes.map(q=>[esc(q.dog_size),esc(q.dimensions||'To discuss'),esc(q.created_at?.slice(0,10)),badge(q.status)]))}</div></div>`;
case 'bookings':return `<div class="panel"><div class="panel-header"><h3>Care requests</h3></div><div class="panel-body">${table(['Service','Date','Status'],state.bookings.map(b=>[esc(b.title),esc(b.preferred_date),badge(b.status)]))}</div></div>`;
case 'adoptions':return `<div class="panel"><div class="panel-header"><h3>My adoption interests</h3><button class="button button-small" data-action="adoption-interest">Register interest</button></div><div class="panel-body"><p class="hint">These are only expressions of interest. No pet placement is promised.</p>${table(['Pet category','Date','Status'],state.adoptionInterests.map(i=>[esc(i.species),esc(i.created_at?.slice(0,10)),badge(i.status)]))}</div></div>`;
case 'pets':return `<div class="panel"><div class="panel-header"><h3>My pets</h3><button class="button button-primary button-small" data-action="add-pet">+ Add a pet</button></div><div class="panel-body"><div class="pet-cards">${state.pets.length?state.pets.map(petProfileCard).join(''):'<p class="muted">Register your pet to keep their details together.</p>'}</div></div></div>`;
case 'security':return `<div class="panel"><div class="panel-header"><h3>Account security</h3></div><div class="panel-body"><p>Your account uses encrypted password hashing, secure session cookies and CSRF protection.</p><div class="notice"><strong>Authenticator protection:</strong> ${state.user.mfaEnabled?'Enabled ✓':'Not enabled yet. Consider enabling this for an extra layer of protection.'}</div><div class="stack-actions"><button class="button button-primary button-small" data-action="password-form">Change password</button>${state.user.mfaEnabled?'':`<button class="button button-outline button-small" data-action="mfa-setup">Set up authenticator</button>`}</div></div></div>`;
default:return `<div class="panel"><div class="panel-header"><h3>Welcome to your paradise</h3></div><div class="panel-body"><p>Everything about your pets, orders and care requests lives here. Browse the collection, request services and keep track of your purchases.</p><div class="stat-grid"><div class="stat"><span>Your orders</span><strong>${state.orders.length}</strong></div><div class="stat"><span>My pets</span><strong>${state.pets.length}</strong></div><div class="stat"><span>Care requests</span><strong>${state.bookings.length}</strong></div></div><a href="/shop" data-nav="shop" class="button button-primary">Browse products ↗</a></div></div>`;}}
function renderSupplierArea(){
 if(state.user?.role==='partner')return renderSupplierDashboard();
 const u=state.user;
 return `${shell('Supplier area','Restricted area')}<div class="page-content wrap"><div class="notice">This area is for approved suppliers.${u?(u.role==='admin'?' Administrators use the staff address.':' Customers manage their orders and addresses in their account.'):' Sign in with your supplier account, or apply to become a supplier.'}</div><div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap">${u?'<a href="/account" data-nav class="button button-primary">Go to my account</a>':'<a href="/signin/supplier" data-nav class="button button-primary">Supplier sign-in</a><a href="/signup/supplier" data-nav class="button button-outline">Supplier sign-up</a>'}</div></div>`;
}
function renderStaffPage(){
 if(state.user?.role==='admin')return renderDashboard();
 return `${shell('Staff sign-in','')}<section class="page-content wrap"><div class="panel staff-box"><div class="panel-body"><h2>Staff sign-in</h2><p class="muted">For Pet Paradise administrators. You need your password and the 6-digit code from your authenticator app.</p><form id="staff-login-form" class="stack-form"><label class="form-field">Email<input name="email" type="email" autocomplete="username" required maxlength="254"></label><label class="form-field">Password<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label><label class="form-field">Authenticator code<input name="otp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="123456" required></label><button type="submit" class="button button-primary full-width">Sign in ↗</button></form></div></div></section>`;
}
function renderDashboard(){if(state.user?.role==='partner')return renderSupplierDashboard();if(!state.user||!['admin','partner'].includes(state.user.role))return `${shell('Partner dashboard','Restricted area') }<div class="page-content wrap"><div class="notice">This dashboard is for approved suppliers and Pet Paradise administrators. Customers manage orders and addresses in their account.</div>${state.user?'<a href="/account" data-nav class="button button-primary">Go to my account</a>':'<button data-action="auth" class="button button-primary">Sign in</button> <a href="/signup/supplier" data-nav class="button button-outline">Supplier sign-up</a>'}</div>`;
 const d=state.dashboard,admin=state.user.role==='admin',tabs=[['overview','Overview'],['orders','Orders'],['products','Products'],['bookings','Bookings'],['services','Services'],...(admin?[['deliveries','Delivery operations'],['quotes','House quotes'],['adoptions','Adoption interests'],['users','Users'],['supplier-applications','Suppliers'],['supplier-payouts','Supplier payouts'],['site-content','Website content']]:[])];return `${shell(admin?'Business dashboard':'Partner dashboard','Manage listings, order fulfilment and customer requests.') }<div class="page-content wrap dashboard-layout"><aside class="dash-sidebar"><h4>MANAGEMENT</h4>${tabs.map(([key,value])=>`<button data-action="dash-tab" data-tab="${key}" class="${state.dashTab===key?'active':''}">${esc(value)}</button>`).join('')}</aside><main class="dash-main"><div class="dash-head"><div><span class="eyebrow">${admin?'ADMINISTRATION':'PARTNER MANAGEMENT'}</span><h2>${tabs.find(x=>x[0]===state.dashTab)?.[1]||'Overview'}</h2></div><button data-action="load-dashboard" class="button button-outline button-small">↻ Refresh</button></div>${d?dashboardPanel(d,admin):'<div class="panel panel-body">Loading dashboard…</div>'}</main></div>`;}
function dashboardPanel(d,admin){const items=d.orders||[], products=d.products||[],bookings=d.bookings||[],services=d.services||[];
 switch(state.dashTab){case 'deliveries':return `<div class="panel"><div class="panel-header"><h3>Dispatch & delivery management</h3></div><div class="panel-body"><p class="hint">Only administrators can assign drivers. Order delivery distances are customer estimates, not verified road routes. Changes are audited.</p>${table(['Order','Area & address','Vehicle','Estimated fee','Dispatch status / assignment'],items.map(o=>[esc(o.id.slice(0,8)),pinCell(o),esc((o.delivery_vehicle||'unassigned').replaceAll('_',' ')),money(o.delivery_fee||0),`<form class="delivery-admin-form" data-order="${esc(o.id)}"><label class="form-field">Assigned rider / driver<input name="rider" value="${esc(o.assigned_rider||'')}" placeholder="Staff / operator"></label><label class="form-field">Status<select name="status">${['awaiting_dispatch','assigned','picked_up','out_for_delivery','delivered','failed'].map(v=>`<option ${o.delivery_status===v?'selected':''} value="${v}">${v.replaceAll('_',' ')}</option>`).join('')}</select></label><button class="button button-small button-primary" type="submit">Update dispatch</button></form>`]))}</div></div>`;case 'orders':return `<div class="panel"><div class="panel-header"><h3>Orders & manual payment verification</h3></div><div class="panel-body"><p class="hint">Customers attach their payment screenshot when they order. Check the transfer in your bank or Telebirr account, then press Verify payment: that approves the order for preparation. Screenshots alone do not prove payment.</p>${table(['Order / customer','Products','Total','Status & final fee','Payment verification'],items.map(o=>[esc(o.id.slice(0,8))+'<br>'+esc(o.customer_name)+'<br><small>'+pinCell(o)+'</small>',o.items.map(i=>`${esc(i.title)} × ${i.quantity}`).join('<br>'),money(o.subtotal+o.delivery_fee)+(o.status==='pending'?'<br>Provisional':''),admin?o.status==='pending'&&o.payment_status!=='submitted'?`<form class="confirm-order-form" data-order="${esc(o.id)}"><label class="form-field">Final delivery fee (ETB)<input type="number" name="deliveryFee" min="0" max="100000" step="1" value="${o.delivery_fee}" required></label><button class="button button-primary button-small" type="submit">Confirm final amount</button></form><button class="button button-small" type="button" data-action="cancel-order" data-order="${esc(o.id)}">Cancel</button>`:`${badge(o.status)}<br><select aria-label="Update order ${esc(o.id.slice(0,8))}" data-order="${esc(o.id)}" data-action="order-status">${[...(o.status==='pending'?['pending']:[]),'confirmed','preparing','dispatched','completed','cancelled'].map(v=>`<option value="${v}" ${o.status===v?'selected':''}>${v}</option>`).join('')}</select>`:badge(o.status),admin?`${badge((o.payment_status||'not_required').replaceAll('_',' '))}${['submitted','verified','rejected'].includes(o.payment_status)?`<br><a class="plain-link" href="/api/orders/${esc(o.id)}/payment-proof">Download screenshot</a>`:''}${o.payment_status==='submitted'?`<div class="payment-review-actions"><button type="button" class="button button-primary button-small" data-action="verify-payment" data-order="${esc(o.id)}">Verify transfer</button><button type="button" class="button button-outline button-small" data-action="reject-payment" data-order="${esc(o.id)}">Reject</button></div>`:''}`:badge((o.payment_status||'not_required').replaceAll('_',' '))]))}</div></div>`;
case 'adoptions':return `<div class="panel"><div class="panel-header"><h3>Adoption interests</h3></div><div class="panel-body"><p class="hint">Private customer requests only. No public adoption listings are active.</p>${table(['Customer','Email','Category','Notes','Date','Status'],(d.adoptionInterests||[]).map(i=>[esc(i.customer_name),esc(i.email),esc(i.species),esc(i.notes||'—'),esc(i.created_at?.slice(0,10)),`<select data-action="adoption-status" data-interest="${i.id}" aria-label="Update adoption interest status">${['received','reviewing','contacted','closed'].map(v=>`<option value="${v}" ${i.status===v?'selected':''}>${v}</option>`).join('')}</select>`]))}</div></div>`;
case 'quotes':return `<div class="panel"><div class="panel-header"><h3>Custom wooden house enquiries</h3></div><div class="panel-body">${table(['Customer','Dog size','Dimensions','Contact','Notes','Status'],(d.quotes||[]).map(q=>[esc(q.customer_name),esc(q.dog_size),esc(q.dimensions||'Not specified'),esc(q.phone),esc(q.details||'—'),`<select data-action="quote-status" data-quote="${q.id}" aria-label="House enquiry status">${['requested','contacted','quoted','accepted','closed'].map(s=>`<option value="${s}" ${q.status===s?'selected':''}>${s}</option>`).join('')}</select>`]))}</div></div>`;
case 'supplier-applications':return `<div class="panel"><div class="panel-header"><h3>Dog-food supplier applications</h3></div><div class="panel-body"><p class="hint">Confirm the company, contact details and product claims before approving. Approved suppliers can only change availability on products assigned to them.</p>${table(['Company','Contact','Products','Status','Action'],(d.supplierApplications||[]).map(a=>[esc(a.company_name)+'<br>'+esc(a.address),esc(a.contact_name)+'<br>'+esc(a.phone)+'<br>'+esc(a.email),esc(a.products_summary),badge(a.status),a.status==='pending'?`<button class="button button-primary button-small" data-action="approve-supplier" data-id="${esc(a.id)}">Approve</button> <button class="button button-outline button-small" data-action="decline-supplier" data-id="${esc(a.id)}">Decline</button>`:'Reviewed']))}</div></div>`;
case 'supplier-payouts':return `<div class="panel"><div class="panel-header"><h3>Supplier payments (manual record)</h3></div><div class="panel-body"><p class="hint">Record completed supplier transfers against paid, completed orders.</p><form id="supplier-payout-form" class="stack-form payout-entry"><div class="two-cols"><label class="form-field">Completed paid order<select name="orderId" required><option value="">Choose an order</option>${items.filter(o=>o.status==='completed'&&o.payment_status==='verified'&&!o.is_demo&&o.items.some(i=>i.supplier_id)).map(o=>`<option value="${esc(o.id)}">${esc(o.id.slice(0,8))} · ${esc(o.customer_name)} · ${money(o.subtotal)}</option>`).join('')}</select></label><label class="form-field">Supplier<select name="supplierId" required><option value="">Choose supplier</option>${(d.users||[]).filter(u=>u.role==='partner').map(u=>`<option value="${esc(u.id)}">${esc(u.full_name)} — ${esc(u.email)}</option>`).join('')}</select></label></div><div class="two-cols"><label class="form-field">Amount sent (ETB)<input name="amountEtb" type="number" min="1" max="2000000" step="1" required></label><label class="form-field">Transfer reference<input name="transferReference" required minlength="4" maxlength="120"></label></div><label class="form-field">Notes (optional)<textarea name="note" maxlength="300"></textarea></label><button type="submit" class="button button-primary">Record transfer</button></form>${table(['Supplier','Order','Amount','Reference','Date'],(d.supplierPayouts||[]).map(p=>[esc(p.supplier_name),esc(p.order_id.slice(0,8)),money(p.amount_etb),esc(p.transfer_reference),esc(p.created_at?.slice(0,10)||'')]))}</div></div>`;
case 'site-content':return siteContentPanel();
case 'products':return `<div class="panel"><div class="panel-header"><h3>Product catalogue</h3><button data-action="new-product" class="button button-primary button-small">+ New product</button></div><div class="panel-body">${table(['Product','Category','Popular shortcut','Regular price','Deal price','Stock','Approval','Action'],products.map(p=>[(p.imageUrl?`<img class="admin-thumb" src="${esc(p.imageUrl)}" alt="">`:'')+esc(p.title)+(p.isDemo?' · Demo':'')+`<br><button type="button" class="button button-outline button-small" data-action="change-photo" data-id="${esc(p.id)}">📷 ${p.imageUrl?'Change':'Add'} photo</button> <button class="button button-small" data-action="edit-product-copy" data-id="${esc(p.id)}">Edit listing</button>`,esc(p.category),admin?`<select id="subcategory-${p.id}" aria-label="Popular category for ${esc(p.title)}" style="max-width:135px"><option value="">Not featured</option>${quickCollections.filter(c=>c.category===p.category&&c.species===p.species).map(c=>`<option value="${c.slug}" ${c.slug===p.subcategory?'selected':''}>${esc(c.label)}</option>`).join('')}</select>`:(quickCollectionBySlug[p.subcategory]?.label||'—'),admin?`<input type="number" min="0" max="2000000" value="${p.regularPrice??p.price}" id="price-${p.id}" aria-label="Price for ${esc(p.title)}" style="width:96px">`:money(p.price),admin?`<input type="number" min="0" max="2000000" value="${p.salePrice||0}" id="sale-${p.id}" aria-label="Offer price for ${esc(p.title)}" style="width:96px" title="0 means no deal">`:p.salePrice?money(p.salePrice):'—',`<input class="stock-input" type="number" min="0" max="1000000" value="${p.stock}" id="stock-${p.id}" aria-label="Stock for ${esc(p.title)}" style="width:77px">`,badge(p.approved?'Approved':'Pending')+(p.active?'':' · Hidden')+(p.supplierPaused?' · Supplier: out of stock':''),`${admin?`<select id="supplier-${p.id}" aria-label="Supplier for ${esc(p.title)}"><option value="">Pet Paradise stock</option>${(d.users||[]).filter(u=>u.role==='partner').map(u=>`<option value="${esc(u.id)}" ${u.id===p.ownerId?'selected':''}>${esc(u.full_name)}</option>`).join('')}</select>`:''}<button class="button button-small" data-action="save-stock" data-id="${p.id}">Save</button> ${admin?`<button class="button button-small" data-action="toggle-product" data-id="${p.id}">${p.active?'Hide':'Show'}</button>`:''} ${admin&&!p.approved?`<button class="button button-small" data-action="approve-product" data-id="${p.id}">Approve</button>`:''}`]))}</div></div>`;
case 'quotes':return `<div class="panel"><div class="panel-header"><h3>My custom-house enquiries</h3><button class="button button-small" data-action="custom-house">New enquiry</button></div><div class="panel-body">${table(['Dog size','Dimensions','Date','Status'],state.quotes.map(q=>[esc(q.dog_size),esc(q.dimensions||'To discuss'),esc(q.created_at?.slice(0,10)),badge(q.status)]))}</div></div>`;
case 'bookings':return `<div class="panel"><div class="panel-header"><h3>Service requests</h3></div><div class="panel-body">${table(['Service','Customer','Requested date','Status','Action'],bookings.map(b=>[esc(b.service_title),esc(b.customer_name),esc(b.preferred_date),badge(b.status),`<select aria-label="Update booking" data-action="booking-status" data-booking="${b.id}">${['requested','confirmed','completed','cancelled'].map(s=>`<option value="${s}" ${b.status===s?'selected':''}>${s}</option>`).join('')}</select>`]))}</div></div>`;
case 'services':return `<div class="panel"><div class="panel-header"><h3>Services and providers</h3><button data-action="new-service" class="button button-primary button-small">+ Add service</button></div><div class="panel-body">${table(['Service','Category','Approval','Action'],services.map(s=>[esc(s.title),esc(s.category),badge(s.approved?'Approved':'Pending')+(s.active?'':' · Hidden'),admin?`${!s.approved?`<button class="button button-small" data-action="approve-service" data-id="${s.id}">Approve</button>`:''} <button class="button button-small" data-action="toggle-service" data-id="${s.id}">${s.active?'Hide':'Show'}</button>`:'—']))}</div></div>`;
case 'users':return `<div class="panel"><div class="panel-header"><h3>Customer & partner accounts</h3></div><div class="panel-body"><p class="hint">Create partners by promoting an existing registered customer after verifying their business.</p>${table(['Name','Email','Role','Joined','Action'],(d.users||[]).map(u=>[esc(u.full_name),esc(u.email),badge(u.role),esc(u.created_at?.slice(0,10)),u.role==='admin'?'—':`<select aria-label="Change user role" data-action="change-role" data-user="${u.id}"><option value="customer" ${u.role==='customer'?'selected':''}>Customer</option><option value="partner" ${u.role==='partner'?'selected':''}>Partner</option></select>`]))}</div></div>`;
default:return `<div class="stat-grid"><div class="stat"><span>Recent orders</span><strong>${items.length}</strong></div><div class="stat"><span>Service requests</span><strong>${bookings.length}</strong></div><div class="stat"><span>Listed products</span><strong>${products.length}</strong></div><div class="stat"><span>Pending products</span><strong>${products.filter(p=>!p.approved).length}</strong></div></div><div class="panel"><div class="panel-header"><h3>Recent orders</h3><button class="plain-link" data-action="dash-tab" data-tab="orders">View all ↗</button></div><div class="panel-body">${table(['Order','Customer','Value','Status'],items.slice(0,5).map(o=>[esc(o.id.slice(0,8)),esc(o.customer_name),money(o.items.reduce((n,i)=>n+i.unit_price*i.quantity,0)),badge(o.status)]))}</div></div>`;}}
function renderSupplierPage(){
 const application=state.supplierApplication;
 return `${shell('Supply dog food','Are you a dog-food producer or distributor? Work with Pet Paradise in Addis Ababa.')}<section class="page-content wrap supplier-page">
  <div class="supplier-intro"><h2>Work with us</h2><p>We list and sell your approved products. Our team handles orders and customer payments, then pays you directly under an agreed supply arrangement.</p><p><strong>Your access stays simple:</strong> you'll only be able to mark products we assign to you as <em>In stock</em> or <em>Out of stock</em>. Our team controls descriptions, prices, customers and payments.</p></div>
  ${!state.user?`<div class="panel panel-body"><h3>Create your supplier account</h3><p>Create a supplier account with your company details and verify your email. We review every application before giving access.</p><a href="/signup/supplier" data-nav class="button button-primary">Supplier sign-up</a> <a href="/signin/supplier" data-nav class="button button-outline">Supplier sign-in</a></div>`:
   state.user.role==='partner'?`<div class="panel panel-body"><h3>Your supplier account is active</h3><p>Manage stock availability for the products assigned to you.</p><button data-action="goto-dashboard" class="button button-primary">Open supplier stock page</button></div>`:
   state.user.role==='admin'?`<div class="panel panel-body"><h3>Administrator account</h3><p>Review supplier applications from your dashboard.</p><button data-action="goto-dashboard" class="button button-primary">Open dashboard</button></div>`:
   application?`<div class="panel panel-body"><h3>Application ${esc(application.status)}</h3><p><strong>${esc(application.company_name)}</strong> · Applied ${esc(application.created_at?.slice(0,10)||'')}</p><p>${application.status==='pending'?'We have received your details. We will review your application and contact you.':application.status==='declined'?'Your application was not approved. Contact Pet Paradise if you need clarification.':'Your account has been approved. Please sign in again to access your stock page.'}</p></div>`:
   `<div class="panel panel-body supplier-application"><h3>Tell us about your company</h3><form id="supplier-application-form" class="stack-form"><label class="form-field">Company name<input name="companyName" required minlength="3" maxlength="120" placeholder="Registered company name"></label><label class="form-field">Contact person<input name="contactName" required minlength="2" maxlength="90" placeholder="Full name"></label><label class="form-field">Phone number<input name="phone" required minlength="8" maxlength="24" placeholder="+251 ..."></label><label class="form-field">Business location<input name="address" required minlength="6" maxlength="240" placeholder="City, area and business address"></label><label class="form-field">Dog-food brands or products you supply<textarea name="productsSummary" required minlength="10" maxlength="500" placeholder="Tell us which dog-food products you distribute or manufacture"></textarea></label><button class="button button-primary" type="submit">Send application</button><p class="hint">Submitting does not give seller access. Our team reviews every company first.</p></form></div>`}
 </section>`;
}
function renderSupplierDashboard(){
 const products=state.dashboard?.products||[];return `${shell('Supplier stock','Only product availability can be changed from this account.')}<section class="page-content wrap supplier-dashboard"><h2>Your products</h2><p>Mark an item out of stock if you can't supply it. Contact Pet Paradise to change prices, product information or quantities.</p>${products.length?`<div class="supplier-stock-grid">${products.map(p=>`<article class="supplier-stock-card"><h3>${esc(p.title)}</h3><p class="stock-status ${p.available?'available':'unavailable'}">${p.available?'In stock':'Out of stock'}</p>${!p.approved||!p.active?'<p class="hint">This listing is not currently published.</p>':''}<div class="supplier-stock-actions"><button class="button button-outline button-small" data-action="supplier-availability" data-id="${esc(p.id)}" data-available="false" ${!p.available?'disabled':''}>Mark out of stock</button><button class="button button-primary button-small" data-action="supplier-availability" data-id="${esc(p.id)}" data-available="true" ${p.available||!p.canEnable?'disabled':''}>Mark in stock</button></div></article>`).join('')}</div>`:'<div class="panel panel-body"><h3>No products assigned yet</h3><p>Pet Paradise will add and assign your approved dog-food listings. You’ll be able to update availability here afterwards.</p></div>'}</section>`;
}
function renderSignup(){
 if(state.user)return `${shell('You are signed in','Your account is ready.')}<section class="page-content wrap"><div class="coming-soon-panel"><h2>Welcome back!</h2><p>You already have a Pet Paradise account.</p><a href="/account" data-nav class="button button-primary">Go to my account ↗</a></div></section>`;
 return `${shell('Create your account','Join Pet Paradise and stay ready for our first collections.')}
 <section class="page-content wrap">${signupTabs('/signup')}${basketNotice()}<div class="signup-layout"><div class="signup-intro"><span class="eyebrow">WELCOME TO PET PARADISE</span><h2>Houses, food & a little more joy.</h2><p>Create one account for your orders and updates. Registration is free and uses email verification.</p><div class="signup-perks"><p>🏡 Handmade dog and cat houses</p><p>🥣 Food for dogs and cats</p><p>🔒 Secure account and order history</p></div><p class="hint">We’ll email you a link to verify your address.</p></div>
 <div class="panel signup-panel"><div class="panel-body"><h2>Sign up</h2><p class="muted">Already have an account? <a href="/signin" data-nav class="text-link">Customer sign-in</a> · <a href="/signin/supplier" data-nav class="text-link">Supplier sign-in</a></p>
 <form id="signup-form" class="stack-form"><label class="form-field">Full name<input name="name" autocomplete="name" required minlength="2" maxlength="90" placeholder="Your full name"></label>
 <label class="form-field">Email address<input name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@example.com"></label>
 <label class="form-field">Password<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="128" placeholder="At least 12 characters"></label>
 <label class="form-field">Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="128" placeholder="Re-enter your password"></label>
 <button type="submit" class="button button-primary full-width">Create account ↗</button><p class="hint">We'll send an email to verify your address. No payment details are collected during registration.</p></form></div></div></div></section>`;
}
function linkPage(type){return `${shell(type==='verify'?'Verify your email':'Reset your password') }<section class="page-content wrap"><div class="panel" style="max-width:600px;margin:auto"><div class="panel-body">${type==='verify'?`<p>Confirm your email address to activate your Pet Paradise account.</p><button data-action="verify-email" class="button button-primary">Verify email address ↗</button>`:`<form id="reset-password-form"><p>Choose a strong new password (12–128 characters).</p><label class="form-field">New password<input type="password" name="password" autocomplete="new-password" required minlength="12" maxlength="128"></label><button class="button button-primary full-width">Reset password ↗</button></form>`}</div></div></section>`;}
function render(){const pages={'/verify':()=>linkPage('verify'),'/reset':()=>linkPage('reset'),'/':renderHome,'/shop':()=>renderShop(false),'/houses':()=>renderShop(true),'/cat-houses':()=>renderShop(false,true),'/signup':renderSignup,'/signup/supplier':renderSignupSupplier,'/signin':()=>renderSignIn('customer'),'/signin/supplier':()=>renderSignIn('supplier'),'/suppliers':renderSupplierPage,'/coming-soon':()=>renderComingSoon(),'/services':()=>renderComingSoon('Pet-care services'),'/care':renderCare,'/my-pets':renderMyPets,'/adoption':()=>renderComingSoon('Pet adoption'),'/delivery':renderDelivery,'/about':renderAbout,'/account':renderAccount,'/supplier':renderSupplierArea,'/caninecontrollers':renderStaffPage};$('#app').innerHTML=(pages[state.route]||renderHome)();document.title=(state.route==='/'?'Pet Paradise':((state.route===staffPath?'Staff':state.route.slice(1)).replace(/\b\w/g,x=>x.toUpperCase())+' · Pet Paradise'));$$('[data-nav]').forEach(x=>x.classList.toggle('active',x.getAttribute('href')===state.route));$('#copyright-year').textContent=new Date().getFullYear();startHero();const so=$('#signout-link'),mso=$('#mobile-signout');if(so)so.hidden=!state.user;if(mso)mso.hidden=!state.user;const dl=$('#dash-link');if(dl){dl.hidden=!['admin','partner'].includes(state.user?.role);dl.href=dashPath(state.user?.role);}const su=$('#signup-link');if(su)su.hidden=!!state.user;}
function cartDrawer(){const items=state.cart.map(x=>({product:state.products.find(p=>p.id===x.id),quantity:x.quantity})).filter(x=>x.product);const subtotal=items.reduce((n,x)=>n+x.product.price*x.quantity,0);drawer(`<div class="drawer-head"><h2>Your basket <small>(${state.cart.reduce((n,x)=>n+x.quantity,0)})</small></h2><button class="close-btn" data-action="close-overlay" aria-label="Close basket">×</button></div><div class="drawer-body">${items.length?items.map(({product:p,quantity:q})=>`<div class="cart-line"><div class="cart-line-image">${photo(p.imageUrl,p.title)}</div><div class="cart-line-body"><strong>${esc(p.title)}</strong><small>${money(p.price)} each${p.isDemo?' · Demo item':''}</small><div class="qty-row"><button data-action="cart-minus" data-id="${p.id}" aria-label="Remove one">−</button><span>${q}</span><button data-action="cart-plus" data-id="${p.id}" aria-label="Add one">+</button><button data-action="cart-remove" data-id="${p.id}" style="width:auto;padding:0 8px">Remove</button></div></div></div>`).join(''):`<div class="empty-cart"><span>♧</span><h3>Your basket is empty</h3><p>Your dog's next favourite thing is waiting.</p><button data-action="close-overlay" class="button button-primary">Keep browsing</button></div>`}</div>${items.length?`<div class="drawer-bottom"><div class="summary-row"><span>Subtotal</span><strong>${money(subtotal)}</strong></div><div class="summary-row"><span>Delivery</span><span>Calculated at checkout</span></div><p class="hint">${state.config.demoMode?'Sample catalogue.':state.config.liveCommerce?'Pay by bank or Telebirr transfer and attach your screenshot when you place the order.':'Ordering is not yet activated.'}</p><button data-action="checkout" class="button button-primary full-width" ${!state.config.demoMode&&!state.config.liveCommerce?'disabled':''}>${!state.config.demoMode&&!state.config.liveCommerce?'Ordering opening soon':'Continue to checkout ↗'}</button></div>`:''}`);}
function authModal(tab='login'){state.authTab=tab;const inputs=tab==='register'?`<label class="form-field">Full name<input name="name" autocomplete="name" required minlength="2" maxlength="90" placeholder="Your full name"></label>`:'';modal('Your account',`<div class="modal-tabs"><button data-action="auth-tab" data-tab="login" class="${tab==='login'?'active':''}">Sign in</button><button data-action="auth-tab" data-tab="register" class="${tab==='register'?'active':''}">Create account</button></div><form id="auth-form" class="stack-form">${inputs}<label class="form-field">Email address<input name="email" type="email" required autocomplete="email" placeholder="you@example.com" maxlength="254"></label><label class="form-field">Password<input name="password" type="password" required minlength="12" maxlength="128" autocomplete="${tab==='login'?'current-password':'new-password'}" placeholder="Minimum 12 characters"></label>${tab==='login'?`<label class="form-field">Authenticator code <span class="hint">(only if enabled)</span><input name="otp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="123456"></label>`:''}<button class="button button-primary full-width" type="submit">${tab==='login'?'Sign in':'Create your account'} ↗</button></form>${tab==='login'?'<p class="login-foot"><a href="/signin/supplier" data-nav class="text-link">Are you a supplier? Supplier sign-in</a></p>':''}<p class="login-foot">${tab==='login'?'New here? Welcome to the pack.':'Already part of the pack?'}<br>${tab==='login'?'<button class="text-link" data-action="forgot-password">Forgot your password?</button> · <button class="text-link" data-action="resend-verification">Resend verification</button><br>':''}<span class="hint">We never store your password in plain text.</span></p>`);}
function emailLinkModal(type){modal(type==='reset'?'Reset your password':'Verify your email',`<p class="modal-intro">${type==='reset'?'We will send a password reset link if an account exists for this address.':'If your account still needs verification, we will send a new confirmation link.'}</p><form id="${type==='reset'?'request-reset-form':'resend-verification-form'}"><label class="form-field">Email address<input name="email" type="email" autocomplete="email" required placeholder="you@example.com"></label><button type="submit" class="button button-primary full-width">Send secure link ↗</button></form>`);}
function linkSentModal(result,email,{registered=false,supplier=false}={}){
 const signIn=supplier||state.route==='/signin/supplier'?'/signin/supplier':'/signin';
 const message=registered?'Open the verification link in your inbox to activate your account.':result.message;
 modal(registered?'Verify your email':'Check your inbox',`
 <div class="email-confirmation">
  <p class="email-recipient">${esc(email)}</p>
  <p>${esc(message)}</p>
  ${registered&&supplier?'<p class="hint">Your supplier application is awaiting review.</p>':''}
  <p class="hint">If the email doesn’t arrive, check your spam folder or request another link from sign-in.</p>
  <a class="button button-primary full-width" href="${signIn}" data-nav>Go to sign-in</a>
 </div>`,false,'email-confirmation-backdrop');
 $('.email-confirmation a')?.focus();
}
const pinCell=o=>esc(o.delivery_zone||'Unspecified')+' · '+esc(o.address||'Not shared')+(o.address_label?' ('+esc(o.address_label)+')':'')+(o.delivery_lat!=null?' <a class="plain-link" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/?mlat='+Number(o.delivery_lat)+'&mlon='+Number(o.delivery_lng)+'#map=17/'+Number(o.delivery_lat)+'/'+Number(o.delivery_lng)+'">📍 Open pin</a>':'');
const signupTabs=active=>`<div class="role-tabs" role="tablist" aria-label="Choose account type">${[['/signup','🛍 Customer'],['/signup/supplier','🏭 Supplier']].map(([href,label])=>`<a href="${href}" data-nav role="tab" aria-selected="${active===href}" class="${active===href?'active':''}">${label}</a>`).join('')}</div>`;
const basketNotice=()=>{const n=state.cart.reduce((t,x)=>t+x.quantity,0);return !state.user&&n?`<div class="inline-alert">🛒 Your basket is saved (${n} item${n>1?'s':''}). Create an account, or <a href="/signin" data-nav class="text-link">sign in</a>, to continue to checkout.</div>`:'';};
const signedInPage=()=>`${shell('You are signed in','Your account is ready.')}<section class="page-content wrap"><div class="coming-soon-panel"><h2>Welcome back!</h2><p>You already have a Pet Paradise account.</p><a href="${state.destination&&state.destination!=='/shop'?state.destination:'/account'}" data-nav class="button button-primary">${['admin','partner'].includes(state.user.role)?'Open dashboard':'Go to my account'} ↗</a></div></section>`;
const passwordFields=`<label class="form-field">Password<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="128" placeholder="At least 12 characters"></label><label class="form-field">Confirm password<input name="confirmPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="128" placeholder="Re-enter your password"></label>`;
async function finishLogin(response){
 state.user=response.user;state.destination=response.destination;closeOverlay();toast('Welcome to Pet Paradise!');
 if(response.destination===supplierPath||response.destination===staffPath){nav(response.destination);await loadDashboard();return;}
 if(response.destination==='/suppliers'){nav('/suppliers');await loadSupplierApplication();return;}
 await loadAddresses();await loadAccount();
 if(state.route.startsWith('/sign'))nav('/shop');else render();
 if(state.pendingBasket&&state.cart.length){state.pendingBasket=false;cartDrawer();}
}
const signinTabs=active=>`<div class="role-tabs" role="tablist" aria-label="Choose sign-in type">${[['/signin','🛍 Customer'],['/signin/supplier','🏭 Supplier']].map(([href,label])=>`<a href="${href}" data-nav role="tab" aria-selected="${active===href}" class="${active===href?'active':''}">${label}</a>`).join('')}</div>`;
function renderSignIn(role){
 const sup=role==='supplier';
 if(state.user&&sup){const target=state.user.role==='partner'?supplierPath:'/suppliers';return `${shell('Supplier sign-in','')}<section class="page-content wrap"><div class="panel panel-body"><a href="${target}" data-nav class="button button-primary">Open supplier area</a> <button data-action="logout" class="button">Sign out to switch accounts</button></div></section>`;}
 if(state.user)return signedInPage();
 return `${shell(sup?'Supplier sign-in':'Customer sign-in','')}<section class="page-content wrap">${signinTabs(sup?'/signin/supplier':'/signin')}${basketNotice()}<div class="signup-layout"><div class="panel signup-panel"><div class="panel-body"><h2>${sup?'Supplier sign-in':'Customer sign-in'}</h2><p class="muted">${sup?'New supplier?':'New here?'} <a href="${sup?'/signup/supplier':'/signup'}" data-nav class="plain-link">${sup?'Apply to become a supplier':'Create an account'}</a></p><form id="signin-form" data-role="${sup?'supplier':'customer'}" class="stack-form"><label class="form-field">Email address<input name="email" type="email" required autocomplete="username" maxlength="254" placeholder="you@example.com"></label><label class="form-field">Password<input name="password" type="password" required autocomplete="current-password" maxlength="128" placeholder="Your password"></label><label class="form-field">Authenticator code <span class="hint">(only if you turned it on)</span><input name="otp" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="123456"></label><button type="submit" class="button button-primary full-width">Sign in ↗</button><p class="hint"><button type="button" class="text-link" data-action="forgot-password">Forgot your password?</button> · <button type="button" class="text-link" data-action="resend-verification">Resend verification email</button></p></form></div></div><div class="signup-intro"><span class="eyebrow">${sup?'FOR COMPANIES':'WELCOME BACK'}</span><h2>${sup?'Supplier area':'Good to see you again.'}</h2><p>${sup?'Approved suppliers manage their stock here. If your application is still waiting, you will see its status after signing in.':'Sign in to check out faster, reuse your saved addresses and follow your orders.'}</p></div></div></section>`;
}
function renderSignupSupplier(){
 if(state.user)return signedInPage();
 return `${shell('Supplier sign-up','Register your company to supply Pet Paradise.')}<section class="page-content wrap">${signupTabs('/signup/supplier')}<div class="signup-layout"><div class="signup-intro"><span class="eyebrow">FOR COMPANIES</span><h2>Supply products to Pet Paradise.</h2><p>Create your supplier account and tell us about your company. We review every application and verify the business before approving access.</p><div class="signup-perks"><p>✅ After approval you sign in to your own supplier dashboard</p><p>📦 You mark your assigned products in stock or out of stock</p><p>🔒 You never see customers, addresses or payments</p></div></div><div class="panel signup-panel"><div class="panel-body"><h2>Create supplier account</h2><p class="muted">Already registered? <a href="/signin/supplier" data-nav class="text-link">Supplier sign-in</a> · <a href="/signin" data-nav class="text-link">Customer sign-in</a></p><form id="supplier-signup-form" class="stack-form"><label class="form-field">Company name<input name="companyName" required minlength="3" maxlength="120" placeholder="Registered company name"></label><label class="form-field">Contact person<input name="name" autocomplete="name" required minlength="2" maxlength="90" placeholder="Full name"></label><div class="two-cols"><label class="form-field">Email address<input name="email" type="email" autocomplete="email" required maxlength="254" placeholder="you@company.com"></label><label class="form-field">Phone<input name="phone" type="tel" required minlength="8" maxlength="24" placeholder="+251 ..."></label></div><label class="form-field">Business location<input name="address" required minlength="6" maxlength="240" placeholder="City, area and business address"></label><fieldset class="choice-group"><legend>What do you supply? <small>(choose all that apply)</small></legend><div class="choice-chips">${[['Pet houses','🏠'],['Accessories','🦴'],['Grooming','✂️'],['Veterinary','🩺'],['Food','🥣']].map(([c,i])=>`<label class="choice-chip"><input type="checkbox" name="category" value="${c}"><span>${i} ${c}</span></label>`).join('')}</div></fieldset><label class="form-field">Tell us more (optional)<textarea name="productsSummary" maxlength="400" placeholder="Brands, sizes, how much stock you can supply..."></textarea></label>${passwordFields}<button type="submit" class="button button-primary full-width">Create supplier account ↗</button><p class="hint">You will verify your email, then wait for admin approval. Submitting does not give seller access.</p></form></div></div></div></section>`;
}
// ----- map pin picker (Leaflet + OpenStreetMap, loaded only when needed) -----
let leafletPromise=null,pickMap=null;
function loadLeaflet(){
 if(window.L)return Promise.resolve(window.L);if(leafletPromise)return leafletPromise;
 leafletPromise=new Promise((resolve,reject)=>{const css=document.createElement('link');css.rel='stylesheet';css.href='https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';document.head.appendChild(css);
  const js=document.createElement('script');js.src='https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';js.onload=()=>window.L?resolve(window.L):reject(Error('Map library missing'));js.onerror=()=>{leafletPromise=null;reject(Error('Map could not load'));};document.head.appendChild(js);});
 return leafletPromise;
}
async function mountPinMap(el,start,onPick){
 try{
  const L=await loadLeaflet(),shop=state.config.shop||{lat:9.0108,lng:38.7613};
  const map=L.map(el,{scrollWheelZoom:false}).setView(start?[start.lat,start.lng]:[shop.lat,shop.lng],start?16:12);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
  const icon=L.divIcon({className:'pin-icon',html:'📍',iconSize:[30,30],iconAnchor:[15,28]});let marker=null;
  const place=(lat,lng,recenter=true)=>{if(marker)marker.setLatLng([lat,lng]);else{marker=L.marker([lat,lng],{icon,draggable:true}).addTo(map);marker.on('dragend',()=>{const q=marker.getLatLng();onPick(q.lat,q.lng);});}if(recenter)map.setView([lat,lng],Math.max(map.getZoom(),16));onPick(lat,lng);};
  map.on('click',e=>place(e.latlng.lat,e.latlng.lng,false));setTimeout(()=>map.invalidateSize(),250);
  if(start)place(start.lat,start.lng);return {place,refresh:()=>map.invalidateSize()};
 }catch{el.innerHTML='<div class="notice" style="margin:0">The map could not load. Choose “Type my address” to enter the location manually.</div>';el.classList.add('map-failed');return null;}
}
let addrMode='map';
function pinAddressName(lat,lng){
 let name='Pinned location',nearestKm=4;
 for(const [area,areaLat,areaLng] of state.config.areaLocations||[]){
  const distanceKm=111*Math.hypot(lat-areaLat,(lng-areaLng)*Math.cos(lat*Math.PI/180));
  if(distanceKm<nearestKm){name='Near '+area;nearestKm=distanceKm;}
 }
 return name;
}
function pinFields(){
 const areas=(state.config.areas||['Other area']).map(a=>`<option value="${esc(a)}">${esc(a)}</option>`).join('');
 addrMode='map';
 return `<div class="seg" role="group" aria-label="How do you want to share your location?"><button type="button" class="active" data-action="addr-mode" data-mode="map">📍 Pin on map</button><button type="button" data-action="addr-mode" data-mode="manual">✍️ Type my address</button></div><div id="addr-map-box" class="map-box"><div id="map-pick" class="map-pick" role="application" aria-label="Map. Tap to drop a pin on your delivery location."></div><div class="map-tools"><button type="button" class="button button-outline button-small" data-action="use-location">📍 Use my current location</button><span id="pin-status" class="hint" role="status">Tap the map to drop a pin, then drag it to adjust.</span></div></div><input type="hidden" name="lat"><input type="hidden" name="lng"><label class="form-field" id="selected-location-field" hidden>Selected delivery location<input name="pinDisplay" readonly></label><label class="form-field" id="area-field" hidden>Your area<select name="deliveryZone"><option value="">Choose your area…</option>${areas}</select></label><label class="form-field"><span id="address-details-label">Delivery instructions (optional)</span><textarea name="address" maxlength="300" placeholder="Building entrance or nearby landmark"></textarea></label>`;
}
function setAddrMode(mode){
 addrMode=mode;$$('[data-action="addr-mode"]').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));
 const mb=$('#addr-map-box'),af=$('#area-field'),selected=$('#selected-location-field');if(mb)mb.hidden=mode!=='map';if(af)af.hidden=mode!=='manual';
 const f=$('#checkout-form')||$('#address-form');
 if(selected)selected.hidden=mode!=='map'||!f?.elements.lat.value;
 if(f?.elements.address){
  const manual=mode==='manual';
  $('#address-details-label').textContent=manual?'Street address':'Delivery instructions (optional)';
  f.elements.address.placeholder=manual?'Street, building or nearby landmark':'Building entrance or nearby landmark';
  f.elements.address.required=manual;
 }
 if(mode==='map'){if($('#map-pick')&&!$('#map-pick').dataset.ready)initPickMap(updateCheckoutTotal);else if(pickMap&&pickMap.refresh)setTimeout(()=>pickMap.refresh(),50);}
 updateCheckoutTotal();
}
async function initPickMap(onPicked){
 const el=$('#map-pick');if(!el||el.dataset.ready)return;el.dataset.ready='1';
 const map=await mountPinMap(el,null,(lat,lng)=>{
  const f=el.closest('form');if(!f||addrMode!=='map')return;
  f.elements.lat.value=lat.toFixed(6);f.elements.lng.value=lng.toFixed(6);
  f.elements.pinDisplay.value=pinAddressName(lat,lng);
  $('#selected-location-field',f).hidden=false;
  const status=$('#pin-status');if(status)status.textContent='Pin set. Drag it to adjust.';
  if(onPicked)onPicked();
 });
 if($('#map-pick')!==el)return;
 pickMap=map;
 if(!map){toast('The map is unavailable. Type your address instead.');setAddrMode('manual');}
}
function useCurrentLocation(button){
 const status=$('#pin-status'),map=pickMap;
 const show=message=>{if(status)status.textContent=message;};
 if(!window.isSecureContext){show('Open the site over HTTPS or localhost, or drop a pin manually.');return;}
 if(!navigator.geolocation){show('Device location is unavailable. Drop a pin manually.');return;}
 if(!map){show('The map is still loading. Try again in a moment.');return;}
 const active=()=>button.isConnected&&addrMode==='map'&&pickMap===map;
 const finish=()=>{button.disabled=false;return active();};
 button.disabled=true;show('Finding your location…');
 navigator.geolocation.getCurrentPosition(({coords})=>{
  if(!finish())return;
  const {latitude,longitude}=coords;
  if(latitude<3||latitude>15.5||longitude<32||longitude>48.5){
   show('Your device location is outside Ethiopia. Drop a pin at your delivery address.');return;
  }
  map.place(latitude,longitude);
  show('Current location selected. Drag the pin if needed.');
 },error=>{
  if(!finish())return;
  if(error.code===1)show('Location access is blocked. Allow Location in your browser’s site settings, or drop a pin.');
  else if(error.code===3)show('Finding your location timed out. Try again or drop a pin.');
  else show('Your device could not determine its location. Check location services or drop a pin.');
 },{enableHighAccuracy:false,timeout:15000,maximumAge:60000});
}
function readNewAddress(fields){
 const label=String(fields.addressLabel||'').trim(),address=String(fields.address||'').trim();
 if(label.length<2)throw Error('Give this address a name, for example Home or Office.');
 if(addrMode==='map'){
  if(!fields.lat||!fields.lng)throw Error('Drop a pin on the map or choose “Type my address”.');
  const lat=Number(fields.lat),lng=Number(fields.lng);
  return {label,address,area:pinAddressName(lat,lng),lat,lng};
 }
 const area=String(fields.deliveryZone||'').trim();
 if(!area)throw Error('Choose your area.');
 if(address.length<10)throw Error('Enter your street address with at least 10 characters.');
 return {label,address,area};
}
function addressModal(){
 modal('Add a delivery address',`<form id="address-form" class="stack-form"><label class="form-field">Name this address<input name="addressLabel" list="label-options" required minlength="2" maxlength="40" value="Home" placeholder="Home, Office…"></label><datalist id="label-options"><option value="Home"><option value="Office"><option value="Family"></datalist>${pinFields()}<button type="submit" class="button button-primary full-width">Save address ↗</button></form>`,true);
 pickMap=null;setTimeout(()=>initPickMap(),0);
}
const accountsHtml=()=>{const d=state.config.paymentDetails||{},out=[];
 if(d.bankName&&d.bankAccount&&d.accountHolder)out.push(`<div class="payment-method"><strong>🏦 ${esc(d.bankName)}</strong><div>Account name: <strong>${esc(d.accountHolder)}</strong></div><div>Account number: <strong class="payment-account-number">${esc(d.bankAccount)}</strong></div></div>`);
 if(d.telebirrNumber&&d.telebirrHolder)out.push(`<div class="payment-method"><strong>📱 Telebirr</strong><div>Account name: <strong>${esc(d.telebirrHolder)}</strong></div><div>Number: <strong class="payment-account-number">${esc(d.telebirrNumber)}</strong></div></div>`);
 return out.join('')||'<div class="notice">Payment is currently unavailable.</div>';};
const addressChip=(a,checked)=>`<label class="addr-chip" data-action="addr-pick" data-value="${esc(a.id)}"><input type="radio" name="addressId" value="${esc(a.id)}" ${checked?'checked':''}><span><strong>${esc(a.label)}</strong><small>${esc(a.address)}${a.lat!=null?' · 📍 pinned':''}</small></span></label>`;
async function updateCheckoutTotal(){
 const f=$('#checkout-form');if(!f)return;const fd=new FormData(f),pick=fd.get('addressId'),saved=pick&&pick!=='new'?state.addresses.find(a=>a.id===pick):null;
 const body={items:state.cart,deliverySlot:fd.get('deliverySlot')||'scheduled'};
 const total=$('#co-total'),note=$('#co-note'),payment=$('#checkout-payment'),submit=$('[type=submit]',f);
 const revision=String(Number(f.dataset.quoteRevision||0)+1);f.dataset.quoteRevision=revision;
 delete f.dataset.quotedTotal;total.textContent='—';payment.hidden=true;submit.disabled=true;
 const lat=saved?saved.lat:fd.get('lat'),lng=saved?saved.lng:fd.get('lng'),area=saved?saved.area:fd.get('deliveryZone');
 if((saved||addrMode==='map')&&lat!==null&&lat!==''&&lat!==undefined){body.lat=Number(lat);body.lng=Number(lng);}
 else if(area&&(saved||addrMode==='manual')){body.area=area;}
 else{note.textContent='Choose a delivery location to see your total.';return;}
 note.textContent='Calculating your total…';
 const current=()=>$('#checkout-form')===f&&f.dataset.quoteRevision===revision;
 try{
  const {estimate,subtotal}=await api('/delivery/estimate','POST',body);
  if(!current())return;
  const amount=subtotal+estimate.deliveryFee;
  f.dataset.quotedTotal=String(amount);total.textContent=money(amount);
  note.textContent='Includes delivery.';
  payment.hidden=false;submit.disabled=false;
 }catch(error){if(current())note.textContent=error.message;}
}
function checkoutModal(){
 if(!state.cart.length)return;
 if(!state.config.demoMode&&!state.config.liveCommerce){toast('Ordering is currently unavailable.');return;}
 if(!state.user){state.pendingBasket=true;closeOverlay();toast('Create your account to check out. Your basket is saved.');nav('/signup');return;}
 const first=state.addresses[0],needProof=state.config.paymentConfigured||!state.config.demoMode;
 modal('Checkout',`<p class="modal-intro">${state.config.demoMode?'Sample checkout.':'Pay by bank or Telebirr transfer, attach the screenshot, and place your order. We approve your payment, then process the order.'}</p><form id="checkout-form">
 <div class="checkout-step"><h3>1 · Delivery address</h3><div class="addr-list">${state.addresses.map((a,i)=>addressChip(a,i===0)).join('')}<label class="addr-chip" data-action="addr-pick" data-value="new"><input type="radio" name="addressId" value="new" ${first?'':'checked'}><span><strong>＋ New address</strong><small>Pin it on the map or type it, and save it as Home, Office…</small></span></label></div>
 <div id="new-address" ${first?'hidden':''}><label class="form-field">Name this address<input name="addressLabel" list="label-options" maxlength="40" value="Home" placeholder="Home, Office…"></label><datalist id="label-options"><option value="Home"><option value="Office"><option value="Family"></datalist>${pinFields()}<label class="check-row"><input type="checkbox" name="saveAddress" checked> Save this address for next time</label></div></div>
 <div class="checkout-step"><h3>2 · Contact & delivery</h3><div class="two-cols"><label class="form-field">Phone number<input name="phone" type="tel" required minlength="8" maxlength="30" placeholder="+251 9..." value="${esc(state.user.phone||'')}"></label><label class="form-field">Delivery option<select name="deliverySlot"><option value="scheduled">Scheduled · grouped route</option><option value="priority">Priority · when available</option></select></label></div><label class="form-field">Delivery notes (optional)<textarea name="notes" maxlength="500" placeholder="Gate, floor, call on arrival..."></textarea></label></div>
 <div class="checkout-step"><h3>3 · Total</h3><div class="summary-row total"><span>Total to pay</span><strong id="co-total">—</strong></div><p id="co-note" class="hint">Choose where to deliver to see your total, delivery included.</p></div>
 <div id="checkout-payment" class="checkout-step" hidden><h3>4 · Pay & attach your screenshot</h3>${accountsHtml()}<p class="hint">Check the recipient name against the payment details above.</p><label class="form-field">Payment screenshot (PNG, JPG or WebP, max 2 MB)<input name="proof" type="file" accept="image/png,image/jpeg,image/webp" ${needProof?'required':''}></label><div id="proof-preview-container"></div></div>
 <button class="button button-primary full-width" type="submit" disabled>Place order & send screenshot ↗</button><p class="hint" style="margin-top:12px">Uploading a screenshot is not payment confirmation. An admin checks the transfer in our account before your order is prepared.</p></form>`,true);
 pickMap=null;updateCheckoutTotal();if(!first)setTimeout(()=>initPickMap(updateCheckoutTotal),0);
}
function paymentModal(order){
 const d=state.config.paymentDetails||{},configured=state.config.paymentConfigured;
 const accounts=[];
 if(d.bankName&&d.bankAccount&&d.accountHolder)accounts.push(`<div class="payment-method"><strong>🏦 ${esc(d.bankName)}</strong><div>Account name: <strong>${esc(d.accountHolder)}</strong></div><div>Account number: <strong class="payment-account-number">${esc(d.bankAccount)}</strong></div></div>`);
 if(d.telebirrNumber&&d.telebirrHolder)accounts.push(`<div class="payment-method"><strong>📱 Telebirr</strong><div>Account name: <strong>${esc(d.telebirrHolder)}</strong></div><div>Number: <strong class="payment-account-number">${esc(d.telebirrNumber)}</strong></div></div>`);
 modal('Pay manually & upload your screenshot',`<div class="inline-alert">Order ${esc(order.id.slice(0,8))} · Confirmed total <strong>${money(order.subtotal+order.delivery_fee)}</strong></div><p>Choose a verified payment account below and transfer the confirmed total. Include your order ID in the transfer note where supported.</p>${accounts.join('')||'<div class="notice">Payment is currently unavailable.</div>'}<p class="hint">Check the recipient name and keep your transaction reference.</p><form id="payment-proof-form" data-order="${esc(order.id)}"><label class="form-field">Payment receipt screenshot (PNG, JPG or WebP; max 2 MB)<input name="proof" type="file" accept="image/png,image/jpeg,image/webp" required ${configured?'':'disabled'}></label><div id="proof-preview-container"></div><button class="button button-primary full-width" type="submit" ${configured?'':'disabled'}>Upload screenshot for verification</button></form><p class="hint">Uploading is not payment confirmation. An admin will check the transaction in the receiving account before marking it paid.</p>`,true);
}
async function prepareImage(file,preserveTransparency=false){
 if(!file||!String(file.type).startsWith('image/'))throw Error('Choose a photo (JPG, PNG or WebP).');
 const bmp=await createImageBitmap(file),max=1200,scale=Math.min(1,max/Math.max(bmp.width,bmp.height)),w=Math.max(1,Math.round(bmp.width*scale)),h=Math.max(1,Math.round(bmp.height*scale));
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');
 if(!preserveTransparency){ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);}
 ctx.drawImage(bmp,0,0,w,h);bmp.close();
 const blob=await new Promise(r=>canvas.toBlob(r,preserveTransparency?'image/webp':'image/jpeg',.88));
 if(!blob||blob.size>2*1024*1024)throw Error('Choose a smaller image.');
 return {contentType:blob.type,base64:await base64FromFile(blob)};
}
function base64FromFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(Error('Could not read the screenshot.'));reader.readAsDataURL(file);});}
function bookingModal(id){const service=state.services.find(x=>x.id===id);if(!service)return;if(!state.user){toast('Sign in to request a service.');authModal();return;}modal('Pet care request',`<p class="modal-intro">${esc(service.title)} · ${esc(service.category)}${service.is_demo?' · Sample category':''}</p><div class="inline-alert">Your request is not a confirmed booking. A verified provider must accept it first.</div><form id="booking-form" data-service="${esc(service.id)}"><label class="form-field">Preferred date<input type="date" name="date" required min="${new Date().toISOString().slice(0,10)}"></label><label class="form-field">Phone number<input name="phone" type="tel" required placeholder="+251 9..." minlength="8" maxlength="30"></label><label class="form-field">Tell us about your pet and the care needed<textarea name="details" maxlength="700" placeholder="Pet type, name, age, needs, and your preferred area..."></textarea></label><button class="button button-primary full-width" type="submit">Send care enquiry ↗</button></form>`);}
function adoptionInterestModal(preferred='Dogs'){
 if(!state.user){toast('Please sign in before registering adoption interest.');authModal();return;}
 modal('Adoption interest',`<p class="modal-intro">Tell us which pet category you're interested in. We will only use this information to follow up about potential verified adoption partnerships. No animals are currently available through this site.</p><form id="adoption-interest-form"><label class="form-field">Pet category<select name="species">${['Dogs','Cats','Birds','Fish','Small Pets'].map(x=>`<option value="${x}" ${x===preferred?'selected':''}>${x}</option>`).join('')}</select></label><label class="form-field">Notes (optional)<textarea name="notes" maxlength="500" placeholder="Tell us about your experience and the kind of companion you hope to adopt."></textarea></label><p class="hint">This is an expression of interest, not an adoption application. Your account email will be used only for this request.</p><button class="button button-primary full-width" type="submit">Register interest ↗</button></form>`);
}
function customHouseModal(){if(!state.user){toast('Sign in to request a custom house.');authModal();return;}modal('Request a custom dog house',`<p class="modal-intro">Tell us what you have in mind. Our team will follow up with a quotation and delivery details.</p><form id="quote-form"><label class="form-field">Your dog's size<select name="dogSize" required><option value="Small">Small</option><option value="Medium">Medium</option><option value="Large">Large</option><option value="Custom">Custom / Not sure</option></select></label><label class="form-field">Dimensions (optional)<input name="dimensions" maxlength="100" placeholder="e.g. 120 × 90 × 110 cm"></label><label class="form-field">Contact phone<input name="phone" type="tel" required minlength="8" maxlength="30" placeholder="+251 9..."></label><label class="form-field">Design preferences, materials and delivery location<textarea name="details" maxlength="700" placeholder="Tell us what you need"></textarea></label><button class="button button-primary full-width">Request quotation ↗</button></form>`);}
function petModal(){modal('Register your pet',`<p class="modal-intro">Create a personal record for your companion. Notes and reminders are entered by you and are not verified medical records.</p><form id="pet-form"><div class="two-cols"><label class="form-field">Pet's name<input name="name" required maxlength="70" placeholder="e.g. Milo"></label><label class="form-field">Pet type<select name="species" required><option>Dogs</option><option>Cats</option><option>Birds</option><option>Fish</option><option>Small Pets</option></select></label></div><div class="two-cols"><label class="form-field">Breed or description<input name="breed" required minlength="2" maxlength="90" placeholder="e.g. Persian / Mixed"></label><label class="form-field">Age (optional)<input name="age" maxlength="40" placeholder="e.g. 2 years"></label></div><label class="form-field">Care reminder date (optional)<input name="reminderDate" type="date"></label><label class="form-field">Personal notes (optional)<textarea name="notes" maxlength="400" placeholder="Food preferences, special considerations..."></textarea></label><button class="button button-primary full-width" type="submit">Save pet profile ↗</button></form>`);}
function passwordModal(){modal('Change password',`<form id="password-form"><label class="form-field">Current password<input name="oldPassword" type="password" required autocomplete="current-password"></label><label class="form-field">New password<input name="newPassword" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><button class="button button-primary full-width">Change password</button></form>`);}
function mfaModal(){modal('Authenticator setup',`<p>Protect your account with a six-digit authenticator code at sign-in.</p><form id="mfa-start-form"><label class="form-field">Current password<input name="password" type="password" required></label><button class="button button-primary full-width">Create authenticator key</button></form>`);}
function newProductModal(){const admin=state.user?.role==='admin';const options=(state.dashboard?.users||[]).filter(u=>u.role==='partner').map(u=>`<option value="${u.id}">${esc(u.full_name)} (${esc(u.email)})</option>`).join('');modal('New product',`<form id="product-form"><label class="form-field">Product name<input name="title" required minlength="3" maxlength="120"></label><label class="form-field">Description<textarea name="description" required minlength="8" maxlength="600"></textarea></label><div class="two-cols"><label class="form-field">Product category<select name="category"><option>Food</option><option>Accessories</option><option>Dog Houses</option><option>Care</option></select></label><label class="form-field">For which pet?<select name="species"><option>Dogs</option><option>Cats</option><option>Birds</option><option>Fish</option><option>Small Pets</option></select></label></div><label class="form-field">Popular category (optional)<select name="subcategory"><option value="">No featured shortcut</option>${quickCollections.map(c=>`<option value="${c.slug}">${esc(c.label)} (${c.species})</option>`).join('')}</select><small class="hint">Must match the selected product type and pet. These categories power the homepage shortcuts.</small></label><div class="two-cols"><label class="form-field">Price (ETB)<input type="number" name="price" required min="0" max="2000000"></label><label class="form-field">Quantity available<input type="number" name="stock" required min="0" max="1000000"></label></div>${admin?`<label class="form-field">Deal price (ETB; 0 = no offer)<input type="number" name="salePrice" min="0" max="2000000" value="0"></label>`:''}<div class="two-cols"><label class="form-field">Weight per item (kg)<input name="weightKg" type="number" min="0" max="200" step="0.1" value="1" required></label><label class="form-field">Package size<select name="sizeClass"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large (car)</option><option value="oversized">Oversized (car)</option></select></label><label class="form-field">Fulfilment<select name="fulfillmentMode"><option value="partner">Partner sourced</option><option value="stocked">In our stock</option><option value="made_to_order">Made to order</option></select></label></div>${admin?`<label class="form-field">Supplier<select name="ownerId"><option value="">pet Paradise (own stock)</option>${options}</select></label>`:''}<label class="form-field">Product photo<input name="photo" type="file" accept="image/*"><small class="hint">Any photo works. It is resized automatically and shown in a fixed frame (best: landscape 4:3).</small></label><input type="hidden" name="imageUrl"><p class="hint">Partners submit listings for approval. Verify product information, stock and regulatory requirements before publishing.</p><button class="button button-primary full-width" type="submit">Add product ↗</button></form>`,true);}
function newServiceModal(){const admin=state.user?.role==='admin';const options=(state.dashboard?.users||[]).filter(u=>u.role==='partner').map(u=>`<option value="${u.id}">${esc(u.full_name)} (${esc(u.email)})</option>`).join('');modal('Add care service',`<form id="service-form"><label class="form-field">Service title<input name="title" required minlength="3" maxlength="120"></label><div class="two-cols"><label class="form-field">Care category<select name="category">${['Veterinary','Grooming','Walking','Training','Boarding','Pet Sitting','Pet Transport'].map(x=>`<option>${x}</option>`).join('')}</select></label><label class="form-field">Pet type<select name="species"><option>Dogs</option><option>Cats</option><option>Birds</option><option>Fish</option><option>Small Pets</option><option>All Pets</option></select></label></div><label class="form-field">Service area<input name="area" value="Addis Ababa" maxlength="80"></label><label class="form-field">Service description<textarea name="description" required minlength="8" maxlength="700"></textarea></label>${admin?`<label class="form-field">Provider<select name="providerId"><option value="">Pet Paradise / pending provider</option>${options}</select></label>`:''}<p class="hint">Professional verification and compliance checks are required before a real provider goes live.</p><button class="button button-primary full-width" type="submit">Submit service ↗</button></form>`,true);}
async function loadAddresses(){if(!state.user){state.addresses=[];return;}try{state.addresses=(await api('/addresses')).addresses||[];}catch{state.addresses=[];}}
async function loadAccount(){if(!state.user)return;const results=await Promise.all([api('/orders'),api('/bookings'),api('/pets'),api('/quotes'),api('/adoption/interests')]);state.orders=results[0].orders;state.bookings=results[1].bookings;state.pets=results[2].pets;state.quotes=results[3].quotes;state.adoptionInterests=results[4].interests;if(['/account','/my-pets'].includes(state.route))render();}
async function loadSupplierApplication(){if(state.user?.role!=='customer')return;const result=await api('/supplier/application');state.supplierApplication=result.application;if(state.route==='/suppliers')render();}
async function loadDashboard(){if(!state.user||!['admin','partner'].includes(state.user.role))return;state.dashboard=await api('/dashboard');if([staffPath,supplierPath].includes(state.route))render();}
async function handleAction(el){const action=el.dataset.action,id=el.dataset.id;
 switch(action){case 'close-overlay':if(el.classList.contains('modal-backdrop')||el.classList.contains('drawer-backdrop')||el.classList.contains('close-btn')||el.classList.contains('button'))closeOverlay();break;
 case 'add-cart':{const p=state.products.find(p=>p.id===id);if(!isLaunchProduct(p)||p.stock<1)return;const line=state.cart.find(x=>x.id===id);if(line){if(line.quantity>=Math.min(p.stock,20))return;line.quantity++;}else state.cart.push({id,quantity:1});persist();syncCartCards(id);if(!state.user){state.pendingBasket=true;toast('Create your account to continue. Your basket is saved.');nav('/signup');break;}cartDrawer();break;}
 case 'card-minus':{const line=state.cart.find(x=>x.id===id);if(!line)return;line.quantity--;if(line.quantity<1)state.cart=state.cart.filter(x=>x.id!==id);persist();syncCartCards(id);break;}
 case 'cart-plus':{const p=state.products.find(x=>x.id===id),line=state.cart.find(x=>x.id===id);if(line)line.quantity=Math.min(line.quantity+1,20,p?.stock||20);persist();syncCartCards(id);cartDrawer();break;}
 case 'cart-minus':{const line=state.cart.find(x=>x.id===id);if(line){line.quantity--;if(line.quantity<1)state.cart=state.cart.filter(x=>x.id!==id);}persist();syncCartCards(id);cartDrawer();break;}
 case 'cart-remove':state.cart=state.cart.filter(x=>x.id!==id);persist();syncCartCards(id);cartDrawer();break;
 case 'reorder':{const order=state.orders.find(o=>o.id===el.dataset.order);if(!order)break;let added=0;for(const item of order.items){const p=state.products.find(x=>x.id===item.product_id);if(!isLaunchProduct(p)||p.stock<1)continue;let line=state.cart.find(x=>x.id===p.id);if(!line){line={id:p.id,quantity:0};state.cart.push(line);}const old=line.quantity;line.quantity=Math.min(20,p.stock,line.quantity+item.quantity);added+=line.quantity-old;}persist();if(!added){toast('These products are currently unavailable to reorder.',true);break;}toast('Available products added to your basket');cartDrawer();break;}
 case 'pay-order':{const o=state.orders.find(o=>o.id===el.dataset.order);if(o)paymentModal(o);break;}
 case 'verify-payment':{if(!confirm('Have you independently verified that the money arrived in the receiving account?'))break;await api('/dashboard/orders/'+el.dataset.order+'/payment','PATCH',{status:'verified'});toast('Payment marked verified');await loadDashboard();break;}
 case 'reject-payment':{if(!confirm('Reject this payment screenshot and allow the customer to resubmit?'))break;await api('/dashboard/orders/'+el.dataset.order+'/payment','PATCH',{status:'rejected'});toast('Receipt rejected');await loadDashboard();break;}
 case 'cancel-order':{if(!confirm('Cancel this order? If money was transferred, any refund must be handled manually.'))break;await api('/dashboard/orders/'+el.dataset.order,'PATCH',{status:'cancelled'});await loadDashboard();break;}
 case 'shop-for':{const pet=el.dataset.pet;if(['Dogs','Cats'].includes(pet)){nav('/shop?species='+pet);}else{toast(pet+' supplies are coming soon. Here are some care tips for now.');nav('/care');}break;}
 case 'hero-prev':setHeroSlide(heroIndex-1);startHero();break;
 case 'hero-next':setHeroSlide(heroIndex+1);startHero();break;
 case 'hero-go':setHeroSlide(Number(el.dataset.i)||0);startHero();break;
 case 'checkout':checkoutModal();break;
 case 'restore-site-content':await saveSiteContent(id,null);break;
 case 'edit-product-copy':editProductCopy(id);break;
 case 'change-photo':{const input=document.createElement('input');input.type='file';input.accept='image/*';input.onchange=async()=>{try{const f=input.files[0];if(!f)return;toast('Uploading photo…');const up=await api('/dashboard/product-image','POST',await prepareImage(f));await api('/dashboard/products/'+id,'PATCH',{imageUrl:up.url});toast('Photo updated');await loadDashboard();await reloadCatalogue();}catch(e){toast(e.message,true);}};input.click();break;}
 case 'add-address':addressModal();break;
 case 'delete-address':if(!confirm('Remove this saved address?'))break;await api('/addresses/'+id,'DELETE');toast('Address removed');await loadAddresses();render();break;
 case 'addr-pick':{const inp=el.querySelector('input');if(inp)inp.checked=true;const isNew=el.dataset.value==='new',box=$('#new-address');if(box)box.hidden=!isNew;if(isNew)setAddrMode(addrMode);else updateCheckoutTotal();break;}
 case 'addr-mode':setAddrMode(el.dataset.mode);break;
 case 'use-location':useCurrentLocation(el);break;
 case 'auth':authModal();break;
 case 'retry-load':location.reload();break;
 case 'auth-tab':authModal(el.dataset.tab);break;
 case 'forgot-password':emailLinkModal('reset');break;
 case 'resend-verification':emailLinkModal('verify');break;
 case 'verify-email':{const token=new URLSearchParams(location.search).get('token');if(!token)throw Error('Verification link is missing a token.');const r=await api('/auth/verify-email','POST',{token});history.replaceState(null,'',r.signInPath);syncRoute(r.signInPath);toast(r.message);render();break;}
 case 'logout':await api('/auth/logout','POST',{});state.user=null;state.destination=null;state.addresses=[];state.orders=[];state.bookings=[];state.pets=[];state.dashboard=null;state.supplierApplication=null;closeOverlay();toast('Signed out successfully.');nav(state.route==='/signin/supplier'?'/signin/supplier':'/');break;
 case 'filter':state.filter=el.dataset.category;state.collection='';updateShopUrl();render();break;
 case 'species':state.species=el.dataset.species;state.collection='';updateShopUrl();render();break;
 case 'service-filter':state.serviceCategory=el.dataset.category;render();break;
 case 'delete-pet':if(!confirm('Delete this pet profile? This cannot be undone.'))break;await api('/pets/'+id,'DELETE');toast('Pet profile removed');await loadAccount();render();break;
 case 'estimate-checkout':{const f=$('#checkout-form');if(!f)break;const fields=Object.fromEntries(new FormData(f));const r=await api('/delivery/estimate','POST',{items:state.cart,distanceKm:Number(fields.distanceKm),deliverySlot:fields.deliverySlot});$('#checkout-delivery-preview').innerHTML=`<strong>Provisional delivery: ${money(r.estimate.deliveryFee)}</strong> · ${esc(r.estimate.vehicle.replaceAll('_',' '))} · approx. ${esc(r.estimate.weightKg)} kg. Final price must be confirmed.`;break;}
 case 'scroll-shelf':{const track=document.getElementById('shelf-'+el.dataset.shelf);if(track){const card=track.querySelector('.product-card');const step=(card?.getBoundingClientRect().width||260)+18;track.scrollBy({left:step*Number(el.dataset.direction||1)*2,behavior:'smooth'});}break;}
 case 'adoption-interest':adoptionInterestModal(el.dataset.species||'Dogs');break;
 case 'book':bookingModal(id);break;
 case 'custom-house':customHouseModal();break;
 case 'account-tab':state.accountTab=el.dataset.tab;render();break;
 case 'load-account':await loadAccount();toast('Account refreshed');break;
 case 'goto-dashboard':nav(dashPath(state.user.role));await loadDashboard();break;
 case 'password-form':passwordModal();break;
 case 'mfa-setup':mfaModal();break;
 case 'add-pet':petModal();break;
 case 'dash-tab':state.dashTab=el.dataset.tab;render();break;
 case 'supplier-availability':{const available=el.dataset.available==='true';const r=await api('/supplier/products/'+id+'/availability','PATCH',{available});toast(r.message);await loadDashboard();await reloadCatalogue();break;}
 case 'approve-supplier':case 'decline-supplier':{const approved=action==='approve-supplier';if(!confirm(approved?'Have you verified this company and do you want to allow stock-only access?':'Decline this supplier application?'))break;const r=await api('/dashboard/supplier-applications/'+id,'PATCH',{status:approved?'approved':'declined'});toast(r.message);await loadDashboard();break;}
 case 'load-dashboard':await loadDashboard();toast('Dashboard refreshed');break;
 case 'new-product':newProductModal();break;
 case 'new-service':newServiceModal();break;
 case 'save-stock':{const body={stock:Number($('#stock-'+id).value)};if(state.user?.role==='admin'){body.price=Number($('#price-'+id).value);body.salePrice=Number($('#sale-'+id).value);body.subcategory=$('#subcategory-'+id).value;body.ownerId=$('#supplier-'+id).value;}await api('/dashboard/products/'+id,'PATCH',body);toast('Product updated');await loadDashboard();await reloadCatalogue();break;}
 case 'approve-product':{const p=state.dashboard.products.find(x=>x.id===id);await api('/dashboard/products/'+id,'PATCH',{approved:true});toast('Product approved');await loadDashboard();await reloadCatalogue();break;}
 case 'toggle-product':{const p=state.dashboard.products.find(x=>x.id===id);await api('/dashboard/products/'+id,'PATCH',{active:!p.active});toast('Product visibility updated');await loadDashboard();await reloadCatalogue();break;}
 case 'toggle-service':{const p=state.dashboard.services.find(x=>x.id===id);await api('/dashboard/services/'+id,'PATCH',{active:!p.active});toast('Service visibility updated');await loadDashboard();await reloadCatalogue();break;}
 case 'approve-service':await api('/dashboard/services/'+id,'PATCH',{approved:true});toast('Service approved');await loadDashboard();await reloadCatalogue();break;
 }
}
async function reloadCatalogue(){const [p,s]=await Promise.all([api('/products'),api('/services')]);state.products=p.products.filter(isLaunchProduct);state.services=s.services;}
async function handleSubmit(form){const fields=Object.fromEntries(new FormData(form));const submit=$('[type=submit]',form);if(submit){submit.disabled=true;submit.textContent='Please wait…';}try{let response;
 if(form.id==='delivery-calc-form'){
  const r=await api('/delivery/estimate','POST',{items:state.cart,distanceKm:Number(fields.distanceKm),deliverySlot:fields.deliverySlot});
  $('#delivery-calc-result').innerHTML=`<span class="eyebrow">YOUR ESTIMATED DELIVERY</span><div class="calc-number">${money(r.estimate.deliveryFee)}</div><p class="calc-line">${esc(r.estimate.vehicle.replaceAll('_',' '))} · ${esc(r.estimate.weightKg)} kg · ${esc(r.estimate.distanceKm)} km</p><p class="hint">${esc(r.estimate.note)}</p>`;
  if(submit){submit.disabled=false;submit.textContent='Recalculate ↗';}
  return;
 }
 if(form.classList.contains('confirm-order-form')){await api('/dashboard/orders/'+form.dataset.order,'PATCH',{status:'confirmed',deliveryFee:Number(fields.deliveryFee)});toast('Final amount confirmed. Customer may now transfer and upload a receipt.');await loadDashboard();return;}
 if(form.id==='payment-proof-form'){
  const file=form.elements.namedItem('proof')?.files?.[0];
  if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>2*1024*1024||file.size<100)throw Error('Choose a JPG, PNG or WebP screenshot (100 bytes to 2 MB).');
  const base64=await base64FromFile(file);
  const result=await api('/orders/'+form.dataset.order+'/payment-proof','POST',{contentType:file.type,base64});
  closeOverlay();toast(result.message);await loadAccount();return;
 }
 if(form.classList.contains('delivery-admin-form')){
  const r=await api('/dashboard/deliveries/'+form.dataset.order,'PATCH',{status:fields.status,rider:fields.rider});toast(r.message);await loadDashboard();return;
 }
 switch(form.classList.contains('site-content-form')?'site-content-form':form.id){case 'supplier-application-form':{response=await api('/supplier/application','POST',{companyName:fields.companyName,contactName:fields.contactName,phone:fields.phone,address:fields.address,productsSummary:fields.productsSummary});toast(response.message);await loadSupplierApplication();break;}
 case 'supplier-payout-form':{response=await api('/dashboard/supplier-payouts','POST',{orderId:fields.orderId.trim(),supplierId:fields.supplierId,amountEtb:Number(fields.amountEtb),transferReference:fields.transferReference,note:fields.note||''});toast(response.message);await loadDashboard();break;}
 case 'signup-form':{if(fields.password!==fields.confirmPassword)throw Error('Passwords do not match.');response=await api('/auth/register','POST',{name:fields.name,email:fields.email,password:fields.password});linkSentModal(response,fields.email,{registered:true});break;}
 case 'auth-form':{const route=state.authTab==='login'?'login':'register';response=await api('/auth/'+route,'POST',{...fields,portal:'customer'});if(route==='register'){linkSentModal(response,fields.email,{registered:true});break;}await finishLogin(response);break;}
 case 'request-reset-form':response=await api('/auth/request-reset','POST',{...fields,portal:state.route==='/signin/supplier'?'supplier':'customer'});linkSentModal(response,fields.email);break;
 case 'resend-verification-form':response=await api('/auth/resend-verification','POST',{...fields,portal:state.route==='/signin/supplier'?'supplier':'customer'});linkSentModal(response,fields.email);break;
 case 'reset-password-form':{const token=new URLSearchParams(location.search).get('token');if(!token)throw Error('Reset link is missing a token.');response=await api('/auth/reset-password','POST',{token,password:fields.password});history.replaceState(null,'',response.signInPath);syncRoute(response.signInPath);state.user=null;state.destination=null;await api('/csrf');toast(response.message);render();break;}
 case 'checkout-form':{
  const f=form.elements,file=f.proof?.files?.[0],needProof=state.config.paymentConfigured||!state.config.demoMode;
  if(needProof&&!file)throw Error('Attach your payment screenshot to place the order.');
  if(!form.dataset.quotedTotal)throw Error('Choose a delivery location to calculate your order total.');
  const body={phone:fields.phone,notes:fields.notes,deliverySlot:fields.deliverySlot,items:state.cart,expectedTotal:Number(form.dataset.quotedTotal)};
  if(file){if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>2*1024*1024||file.size<100)throw Error('Choose a JPG, PNG or WebP screenshot (100 bytes to 2 MB).');body.proof={contentType:file.type,base64:await base64FromFile(file)};}
  const savedAddr=fields.addressId&&fields.addressId!=='new'?state.addresses.find(a=>a.id===fields.addressId):null;
  if(savedAddr){body.addressId=savedAddr.id;}
  else{
   const loc=readNewAddress(fields);
   if(fields.saveAddress){const saved=await api('/addresses','POST',loc);body.addressId=saved.address.id;await loadAddresses();}
   else{Object.assign(body,{address:loc.address,deliveryZone:loc.area,addressLabel:loc.label},loc.lat!==undefined?{lat:loc.lat,lng:loc.lng}:{});}
  }
  response=await api('/orders','POST',body);state.cart=[];persist();closeOverlay();state.accountTab='orders';nav('/account');await loadAccount();
  modal('Order received ✓',`<p><strong>Order ${esc(response.order.id.slice(0,8))}</strong> was placed${body.proof?' with your payment screenshot':''}.</p><div class="notice">${state.config.demoMode?'Sample order received.':'We now check the transfer in our account. When the admin approves your payment, your order is processed.'}</div><p>Follow its status any time in <strong>My orders</strong>.</p><button type="button" class="button button-primary full-width" data-action="close-overlay">View my orders</button>`);break;}
 case 'address-form':{const loc=readNewAddress(fields);response=await api('/addresses','POST',loc);await loadAddresses();closeOverlay();toast(response.message);render();break;}
 case 'supplier-signup-form':{if(fields.password!==fields.confirmPassword)throw Error('Passwords do not match.');if(!new FormData(form).getAll('category').length)throw Error('Choose at least one type of product or service you supply.');response=await api('/auth/register-supplier','POST',{name:fields.name,email:fields.email,password:fields.password,companyName:fields.companyName,phone:fields.phone,address:fields.address,productsSummary:fields.productsSummary,categories:new FormData(form).getAll('category')});linkSentModal(response,fields.email,{registered:true,supplier:true});break;}
 case 'signin-form':{response=await api('/auth/login','POST',{email:fields.email,password:fields.password,otp:fields.otp,portal:form.dataset.role});await finishLogin(response);break;}
 case 'staff-login-form':{response=await api('/auth/login','POST',{email:fields.email,password:fields.password,otp:fields.otp,staff:true});state.user=response.user;toast('Welcome back');await loadDashboard();render();break;}
 case 'booking-form':response=await api('/bookings','POST',{serviceId:form.dataset.service,date:fields.date,phone:fields.phone,details:fields.details});closeOverlay();toast(response.message);state.accountTab='bookings';await loadAccount();nav('/account');break;
 case 'quote-form':response=await api('/quotes','POST',fields);closeOverlay();toast(response.message);state.accountTab='quotes';await loadAccount();nav('/account');break;
 case 'adoption-interest-form':response=await api('/adoption/interests','POST',{species:fields.species,notes:fields.notes});closeOverlay();toast(response.message);await loadAccount();render();break;
 case 'pet-form':await api('/pets','POST',fields);closeOverlay();toast('Your pet was registered.');state.accountTab='pets';await loadAccount();render();break;
 case 'password-form':response=await api('/auth/password','POST',fields);state.user=null;closeOverlay();toast(response.message);nav('/account');break;
 case 'mfa-start-form':{response=await api('/auth/mfa/setup','POST',fields);modal('Finish authenticator setup',`<div class="notice">Add this key manually to your authenticator app, then enter a six-digit code to activate. Do not share the key.</div><p class="hint">Your authenticator key:</p><p class="prewrap" style="font-size:18px;word-break:break-all"><strong>${esc(response.secret)}</strong></p><form id="mfa-finish-form"><label class="form-field">Six-digit code<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required placeholder="123456"></label><button class="button button-primary full-width">Enable authenticator</button></form>`);break;}
 case 'mfa-finish-form':response=await api('/auth/mfa/confirm','POST',fields);state.user.mfaEnabled=true;closeOverlay();toast(response.message);render();break;
 case 'edit-product-copy-form':{
  const update={title:fields.title,description:fields.description,publishSample:fields.publishSample==='on'};
  const file=form.elements.photo.files[0];
  if(file)update.imageUrl=(await api('/dashboard/product-image','POST',await prepareImage(file))).url;
  response=await api('/dashboard/products/'+form.dataset.product,'PATCH',update);
  await reloadCatalogue();await loadDashboard();closeOverlay();toast(response.message);break;
 }
 case 'site-content-form':{
  const key=form.dataset.key;
  const file=form.elements.photo?.files[0];
  const value=file?(await api('/dashboard/product-image','POST',await prepareImage(file,true))).url:fields.value;
  if(value===undefined)throw Error('Choose a photo to upload.');
  await saveSiteContent(key,value);break;
 }
 case 'product-form':{const {photo:_photo,...rest}=fields,pf=form.elements.photo?.files?.[0];if(pf){const up=await api('/dashboard/product-image','POST',await prepareImage(pf));rest.imageUrl=up.url;}response=await api('/dashboard/products','POST',{...rest,price:Number(fields.price),salePrice:Number(fields.salePrice||0),stock:Number(fields.stock),weightKg:Number(fields.weightKg)});closeOverlay();toast(response.approved?'Product added':'Product submitted for approval');await loadDashboard();await reloadCatalogue();break;}
 case 'service-form':response=await api('/dashboard/services','POST',fields);closeOverlay();toast(response.approved?'Service added':'Service submitted for approval');await loadDashboard();await reloadCatalogue();break;
 }
 }catch(error){toast(error.message,true);if(submit){submit.disabled=false;submit.textContent='Try again';}}
}
document.addEventListener('click',e=>{const navEl=e.target.closest('[data-nav]');if(navEl){e.preventDefault();if(navEl.dataset.filter){state.filter=navEl.dataset.filter;}if(navEl.dataset.species){state.species=navEl.dataset.species;}const target=navEl.getAttribute('href');nav(target);if(['/account','/my-pets'].includes(state.route)&&state.user)loadAccount().catch(err=>toast(err.message,true));if([staffPath,supplierPath].includes(state.route))loadDashboard().catch(err=>toast(err.message,true));if(state.route==='/suppliers'&&state.user)loadSupplierApplication().catch(err=>toast(err.message,true));$('#mobile-menu').hidden=true;return;}
 const el=e.target.closest('[data-action]');if(!el)return;
 // A modal/drawer backdrop should close only when the backdrop itself was clicked.
 // Without this guard, clicks on inputs or form buttons bubble up and close the sign-in dialog.
 if((el.classList.contains('modal-backdrop')||el.classList.contains('drawer-backdrop'))&&e.target!==el)return;
 e.preventDefault();handleAction(el).catch(err=>toast(err.message,true));});
document.addEventListener('submit',e=>{
 if(!e.target.matches('form'))return;
 e.preventDefault();
 if(e.target.id==='shop-search-form'){updateShopSearch(e.target.elements.q.value);return;}
 handleSubmit(e.target);
});
document.addEventListener('change',async e=>{const t=e.target;try{if(t.matches('[data-action="order-status"]')){await api('/dashboard/orders/'+t.dataset.order,'PATCH',{status:t.value});toast('Order status updated');await loadDashboard();}if(t.matches('[data-action="line-status"]')){await api('/dashboard/order-lines/'+t.dataset.line,'PATCH',{status:t.value});toast('Fulfilment updated');await loadDashboard();}if(t.matches('[data-action="adoption-status"]')){await api('/dashboard/adoption-interests/'+t.dataset.interest,'PATCH',{status:t.value});toast('Adoption interest updated');await loadDashboard();}if(t.matches('[data-action="quote-status"]')){await api('/dashboard/quotes/'+t.dataset.quote,'PATCH',{status:t.value});toast('House quotation updated');await loadDashboard();}if(t.matches('[data-action="booking-status"]')){await api('/dashboard/bookings/'+t.dataset.booking,'PATCH',{status:t.value});toast('Request status updated');await loadDashboard();}if(t.matches('[data-action="change-role"]')){if(!confirm(`Change this account to ${t.value}? Verify this person is an approved partner first.`)){await loadDashboard();return;}await api('/dashboard/users/'+t.dataset.user+'/role','PATCH',{role:t.value});toast('Role updated');await loadDashboard();}}catch(err){toast(err.message,true);await loadDashboard().catch(()=>{});}});
document.addEventListener('change',e=>{const t=e.target;if(t.closest&&t.closest('#checkout-form')){if(t.name==='addressId'){const isNew=t.value==='new',box=$('#new-address');if(box)box.hidden=!isNew;if(isNew)initPickMap(updateCheckoutTotal);updateCheckoutTotal();}else if(['deliverySlot','deliveryZone','distanceKm'].includes(t.name))updateCheckoutTotal();}});
document.addEventListener('change',e=>{if(e.target.matches('#payment-proof-form input[type=file], #checkout-form input[type=file]')){const f=e.target.files?.[0],where=$('#proof-preview-container');if(where)where.textContent=f?`Selected: ${f.name} (${Math.ceil(f.size/1024)} KB)`:'';}});
document.addEventListener('input',e=>{if(e.target.id==='shop-search')updateShopSearch(e.target.value);});
$('#cart-trigger').addEventListener('click',cartDrawer);
$('#account-trigger').addEventListener('click',()=>{nav('/account');if(state.user)loadAccount().catch(e=>toast(e.message,true));});
$('#search-trigger').addEventListener('click',()=>{if(state.route!=='/shop')nav('/shop');$('#shop-search')?.focus();});
$('#menu-trigger').addEventListener('click',()=>{$('#mobile-menu').hidden=!$('#mobile-menu').hidden;});
$('#copyright-year').textContent=new Date().getFullYear();
syncRoute(location.pathname+location.search);
refresh().then(()=>{if(['/account','/my-pets'].includes(state.route)&&state.user)loadAccount();if([staffPath,supplierPath].includes(state.route)&&state.user)loadDashboard();if(state.route==='/suppliers'&&state.user)loadSupplierApplication();}).catch(err=>{$('#app').innerHTML=`<div class="page-content wrap"><h2>We couldn't load the shop.</h2><p>${esc(err.message)}</p><button class="button button-primary" data-action="retry-load">Retry</button></div>`;});

// Network images are optional; keep the designed local artwork visible offline.
document.addEventListener('error',e=>{if(e.target?.tagName==='IMG'){e.target.style.display='none';}},true);
