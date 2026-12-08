import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {id,randomToken,sha256,safeEq,hashPassword,verifyPassword,passwordValid,normaliseEmail,makeCsrf,verifyCsrf,newOtpSecret,verifyTotp,encryptOtp,decryptOtp,publicUser} from './security.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(fs.existsSync(path.join(root,'.env')))process.loadEnvFile(path.join(root,'.env'));
if(!process.env.DB_FILE)process.env.DB_FILE=path.join(root,'data','canine-paradise.sqlite');
const production=process.env.NODE_ENV==='production';
const APP_ORIGIN=new URL(process.env.APP_ORIGIN||'http://localhost:4000').origin;
if(production&&(!process.env.APP_SECRET||process.env.APP_SECRET.length<32||!APP_ORIGIN.startsWith('https://')||process.env.APP_ORIGIN!==APP_ORIGIN)){throw Error('Production requires HTTPS APP_ORIGIN and a strong APP_SECRET (at least 32 characters).');}
const APP_SECRET=process.env.APP_SECRET||randomToken(48);
if(!process.env.APP_SECRET)console.warn('Development APP_SECRET is ephemeral. Set a persistent secret in .env before relying on sessions.');
const SESSION_NAME=production?'__Host-cp_session':'cp_session';
const CSRF_NAME=production?'__Host-cp_csrf':'cp_csrf';
const port=Number(process.env.PORT||4000);
const liveCod=production&&process.env.ENABLE_LIVE_COD==='true';
const paymentDetails={bankName:(process.env.PAYMENT_BANK_NAME||'').trim(),bankAccount:(process.env.PAYMENT_BANK_ACCOUNT||'').trim(),accountHolder:(process.env.PAYMENT_ACCOUNT_HOLDER||'').trim(),telebirrNumber:(process.env.PAYMENT_TELEBIRR_NUMBER||'').trim(),telebirrHolder:(process.env.PAYMENT_TELEBIRR_HOLDER||'').trim()};
const paymentConfigured=!!((paymentDetails.bankName&&paymentDetails.bankAccount&&paymentDetails.accountHolder)||(paymentDetails.telebirrNumber&&paymentDetails.telebirrHolder));
const {db,tx,one,all,run,validSpecies}=await import('./db.mjs');
const DAY=86400000;
const fail=(status,message)=>{const error=new Error(message);error.status=status;throw error;};
const requireText=(value,label,min=1,max=300)=>{const v=String(value||'').trim();if(v.length<min||v.length>max)fail(400,`${label} must be between ${min} and ${max} characters.`);return v;};
const validEmail=email=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254;
const validPhone=phone=>/^\+?[0-9][0-9\s()-]{7,19}$/.test(phone);
const proxyIps=(process.env.TRUSTED_PROXY_IPS||'').split(',').map(x=>x.trim()).filter(Boolean);
const clientIp=req=>{const ip=String(req.socket.remoteAddress||'unknown').replace(/^::ffff:/,'');if(proxyIps.includes(ip)){const forwarded=String(req.headers['x-forwarded-for']||'').split(',').at(-1).trim();if(net.isIP(forwarded))return forwarded;}return ip;};
const mailKey=process.env.RESEND_API_KEY?.trim();
const mailFrom=process.env.FROM_EMAIL?.trim();
const hasMail=()=>Boolean(mailKey&&mailFrom);
if(production&&!hasMail())throw Error('Set RESEND_API_KEY and FROM_EMAIL before starting the public shop.');
async function sendMail(to,subject,html,text){
 if(!hasMail())throw Error('Transactional email settings are missing.');
 const response=await fetch('https://api.resend.com/emails',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{Authorization:`Bearer ${mailKey}`,'Content-Type':'application/json'},
  body:JSON.stringify({from:mailFrom,to:[to],subject,html,text})
 });
 if(!response.ok){await response.body?.cancel();throw Error(`Email provider returned HTTP ${response.status}.`);}
 await response.body?.cancel();
}
function rateLimit(key,max=5,interval=15*60*1000){const hashed='rate:'+sha256(key).slice(0,48),now=Date.now();const row=one('SELECT count,expires_at FROM attempts WHERE key=?',hashed);if(row&&row.expires_at>now&&row.count>=max)fail(429,'Too many requests. Try again later.');if(!row||row.expires_at<=now)run('INSERT INTO attempts(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=1,expires_at=excluded.expires_at',hashed,now+interval);else run('UPDATE attempts SET count=count+1 WHERE key=?',hashed);}
function createAccountToken(userId,purpose){const token=randomToken(32),hash=sha256(token);run('DELETE FROM account_tokens WHERE user_id=? AND purpose=? AND expires_at<=?',userId,purpose,Date.now());run('INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,?,?,?)',hash,userId,purpose,Date.now()+(purpose==='verify'?24:1)*3600000);return token;}
const portalType=portal=>['customer','supplier'].includes(portal)?portal:null;
function accountByEmail(email,accountType){
 if(accountType)return one('SELECT * FROM users WHERE email=? AND account_type=?',email,accountType);
 const matches=all('SELECT * FROM users WHERE email=? LIMIT 2',email);
 return matches.length===1?matches[0]:null;
}
const accountDestination=user=>user.role==='admin'?'/caninecontrollers':user.role==='partner'?'/supplier':user.account_type==='supplier'?'/suppliers':'/shop';
const accountSignIn=user=>user.role==='admin'?'/caninecontrollers':user.account_type==='supplier'?'/signin/supplier':'/signin';
async function emailAccountLink(email,token,purpose,accountType){
 const verify=purpose==='verify';
 const link=new URL(verify?'/verify':'/reset',APP_ORIGIN);
 link.searchParams.set('token',token);
 const title=verify?'Confirm your Pet Paradise email':'Reset your Pet Paradise password';
 const account=accountType==='supplier'?'Supplier account':'Customer account';
 const expiry=verify?'24 hours':'1 hour';
 const footer=`This link expires in ${expiry}. If you did not request it, you can ignore this email.`;
 await sendMail(email,`${title} – ${account}`,`<p>${title} · ${account}</p><p><a href="${link.href}">${title}</a></p><p>${footer}</p>`,`${title}\n\n${link.href}\n\n${footer}`);
}
async function tryAccountEmail(email,token,purpose,accountType){
 try{await emailAccountLink(email,token,purpose,accountType);return true;}
 catch(error){run('DELETE FROM account_tokens WHERE token_hash=?',sha256(token));console.error(`Account email (${purpose}) failed: ${error.message}`);return false;}
}
const safeImage=url=>typeof url==='string'&&(/^(https:\/\/images\.unsplash\.com\/[a-zA-Z0-9_/?=&.%-]+|\/media\/[a-f0-9-]{36}|\/images\/[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp))$/.test(url))?url:'';
const siteTextKeys=new Set(["announcement", "headerTagline", "footerIntro", "footerNote", "homeHeading", "homeSubtitle", "petHeading", "petIntro", "catalogueNote", "comingNote", "aboutHeading", "aboutStory", "aboutProducts", "aboutService", "aboutDelivery", "faqDelivery", "faqQuotes", "faqProviders", "faqPayment", "deliveryIntro", "careIntro", "careNote", "petsNote", "comingHeading", "homeCatalogueHeading", "offersHeading", "trustDelivery", "trustPayment", "trustVerification", "trustProducts"]);
const siteImageKeys=new Set(["petsImage", "petsGuestImage", "aboutImage", "servicesImage", "vetImage", "groomingImage", "accessoriesImage", "dogImage", "catImage", "rabbitImage", "fishImage", "birdImage", "dogOfferImage", "catOfferImage", "foodOfferImage", "brandImage"]);
const siteContent=()=>Object.fromEntries(all('SELECT key,value FROM site_content').map(({key,value})=>[key,value]));
const cookie=(name,value,maxAge,httpOnly)=>`${name}=${encodeURIComponent(value)}; Path=/; SameSite=Lax; Max-Age=${maxAge}; ${httpOnly?'HttpOnly; ':''}${production?'Secure; ':''}Priority=High`;
const clearCookie=name=>`${name}=; Path=/; SameSite=Lax; Max-Age=0; ${production?'Secure; ':''}HttpOnly`;
const setCookie=(res,v)=>{const x=res.getHeader('Set-Cookie');res.setHeader('Set-Cookie',[...(Array.isArray(x)?x:x?[x]:[]),v]);};
const parseCookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(v=>v.trim()).filter(Boolean).map(x=>{const idx=x.indexOf('=');try{return [x.slice(0,idx),decodeURIComponent(x.slice(idx+1))]}catch{return [x.slice(0,idx),'']}}));
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function bodyJSON(req,maxBytes=256*1024){if(!String(req.headers['content-type']||'').startsWith('application/json'))fail(415,'JSON content type required');let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>maxBytes)fail(413,'Request too large');parts.push(chunk);}let payload;try{payload=JSON.parse(Buffer.concat(parts).toString()||'{}');}catch{fail(400,'Invalid JSON');}if(!payload||typeof payload!=='object'||Array.isArray(payload))fail(400,'Expected a JSON object.');return payload;}
function securityHeaders(res){
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(self)');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; img-src 'self' https://images.unsplash.com https://tile.openstreetmap.org data:; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests".replace(production?'':'; upgrade-insecure-requests',''));
 if(production)res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
}
function getAuth(req,cookies){
 const raw=cookies[SESSION_NAME];if(!raw||raw.length>200)return null;
 const tokenHash=sha256(raw);const record=one('SELECT u.*,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?',tokenHash);
 if(!record||record.expires_at<Date.now()||record.disabled)return null;
 return {user:record,sessionHash:tokenHash};
}
function mustAuth(auth){if(!auth)fail(401,'Please sign in to continue.');return auth.user;}
function roles(auth,...wanted){const user=mustAuth(auth);if(!wanted.includes(user.role))fail(403,'You do not have permission to do this.');return user;}
function issueCsrf(res,context,seconds=86400){const token=makeCsrf(APP_SECRET,context);setCookie(res,cookie(CSRF_NAME,token,seconds,false));return token;}
function guardCsrf(req,res,auth,cookies){
 const origin=req.headers.origin;
 if(origin&&origin!==APP_ORIGIN)fail(403,'Invalid request origin.');
 if(req.headers['sec-fetch-site']==='cross-site')fail(403,'Cross-site request blocked.');
 const header=req.headers['x-csrf-token'];const stored=cookies[CSRF_NAME];
 if(!safeEq(header,stored)||!verifyCsrf(stored,APP_SECRET,auth?.sessionHash||'anon'))fail(403,'Security token expired. Refresh the page and try again.');
}
function loginThrottle(ip,email){
 const now=Date.now();for(const key of [`ip:${sha256(ip).slice(0,24)}`,`email:${sha256(email).slice(0,24)}`]){
 const a=one('SELECT count,expires_at FROM attempts WHERE key=?',key);
 if(a&&a.expires_at>now&&a.count>=10)fail(429,'Too many attempts. Try again later.');
 }
}
function failedLogin(ip,email){const expires=Date.now()+15*60*1000;for(const key of [`ip:${sha256(ip).slice(0,24)}`,`email:${sha256(email).slice(0,24)}`]){const x=one('SELECT count,expires_at FROM attempts WHERE key=?',key);if(!x||x.expires_at<Date.now())run('INSERT INTO attempts(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=1,expires_at=excluded.expires_at',key,expires);else run('UPDATE attempts SET count=count+1 WHERE key=?',key);}}
function authenticatedSession(res,user){const raw=randomToken();const hash=sha256(raw);run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',hash,user.id,Date.now()+7*DAY);setCookie(res,cookie(SESSION_NAME,raw,7*86400,true));return issueCsrf(res,hash,7*86400)}
const audit=(actor,action,target)=>run('INSERT INTO audit_events(id,actor_id,action,target_id) VALUES(?,?,?,?)',id(),actor?.id||null,action,target);
// Launch scope: houses and food for dogs and cats. All other inventory remains internal.
const isLaunchProduct=p=>['Dogs','Cats'].includes(p.species||'Dogs') && (p.category==='Dog Houses'||(p.category==='Food'&&p.subcategory!=='dog-treats'));
const sellingPrice=p=>p.sale_price>0&&p.sale_price<p.price?p.sale_price:p.price;
function productPublic(p){return {id:p.id,title:p.title,description:p.description,category:p.category,subcategory:p.subcategory||'',species:p.species||'Dogs',weightKg:p.weight_kg||0,sizeClass:p.size_class||'small',fulfillmentMode:p.fulfillment_mode||'stocked',price:sellingPrice(p),regularPrice:p.price,salePrice:p.sale_price||0,mostShoppedCount:p.sales_count||0,stock:p.supplier_paused?0:p.stock,supplierPaused:!!p.supplier_paused,imageUrl:p.image_url,ownerId:p.owner_id||null,approved:!!p.approved,active:!!p.active,isDemo:!!p.is_demo,createdAt:p.created_at};}
const orderDetails=(row,forPartner=null)=>({...row,is_demo:!!row.is_demo,items:all(forPartner?'SELECT id,product_id,title,quantity,unit_price,supplier_id,fulfillment_status FROM order_items WHERE order_id=? AND supplier_id=?':'SELECT id,product_id,title,quantity,unit_price,supplier_id,fulfillment_status FROM order_items WHERE order_id=?',...(forPartner?[row.id,forPartner]:[row.id]))});
const deliveryVehicle=(items)=>items.some(({product})=>product.category==='Dog Houses'||['large','oversized'].includes(product.size_class)||product.fulfillment_mode==='made_to_order')||items.reduce((total,{product,qty})=>total+Math.max(0,product.weight_kg||0)*qty,0)>12?'car':'electric_motorbike';
function estimateDelivery(items,distanceKm,slot='scheduled'){
 if(typeof distanceKm!=='number'||!Number.isFinite(distanceKm)||distanceKm<0.5||distanceKm>30)fail(400,'Estimated road distance must be between 0.5 and 30 km.');
 if(!['scheduled','priority'].includes(slot))fail(400,'Choose a valid delivery option.');
 const vehicle=deliveryVehicle(items),weightKg=Math.round(items.reduce((total,{product,qty})=>total+Math.max(0,product.weight_kg||0)*qty,0)*10)/10;
 const sizeSurcharge=items.some(({product})=>product.size_class==='oversized')?120:items.some(({product})=>product.size_class==='large')?50:0;
 const fee=Math.ceil((vehicle==='car'?200+distanceKm*28+Math.max(0,weightKg-12)*5:90+distanceKm*15)+sizeSurcharge+(slot==='priority'?(vehicle==='car'?140:90):0));
 return {vehicle,weightKg,distanceKm,deliverySlot:slot,deliveryFee:fee,provisional:true,note:'Provisional quote using customer-estimated road distance. Pet Paradise must confirm the final delivery fee, stock and service area before fulfilment.'};
}

const SHOP={lat:Number(process.env.SHOP_LAT)||9.0108,lng:Number(process.env.SHOP_LNG)||38.7613};
const validCoords=(lat,lng)=>Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=3&&lat<=15.5&&lng>=32&&lng<=48.5;
const AREAS=[['Arat Kilo',9.0371,38.7627],['Sidist Kilo',9.0402,38.7625],['6 Kilo',9.0455,38.7610],['Piassa',9.0350,38.7520],['Merkato',9.0356,38.7385],['Kazanchis',9.0165,38.7681],['Meskel Square',9.0108,38.7613],['Bole',8.9990,38.7850],['Bole Airport',8.9779,38.7993],['Wollo Sefer',9.0000,38.7800],['Gurd Shola',9.0120,38.7950],['Megenagna',9.0206,38.8017],['Gerji',9.0003,38.8186],['CMC',9.0140,38.8420],['Summit',8.9980,38.8420],['Ayat',9.0300,38.8700],['Lideta',9.0105,38.7343],['Mexico',9.0111,38.7437],['Sarbet',8.9923,38.7411],['Gotera',8.9890,38.7520],['Saris',8.9690,38.7510],['Lafto',8.9780,38.7280],['Kality',8.9366,38.7609],['Jemo',8.9570,38.7020],['Lebu',8.9573,38.7123],['Kolfe',9.0397,38.7070],['Gulele',9.0600,38.7200],['Shiromeda',9.0583,38.7634]];
const OTHER_AREA='Other area';
function areaDistance(name){
 const n=String(name||'').trim().toLowerCase();if(!n)return undefined;
 const a=AREAS.find(x=>x[0].toLowerCase()===n);
 return a?distanceFromShop(a[1],a[2]):12;
}
function distanceFromShop(lat,lng){
 if(!validCoords(lat,lng))fail(400,'The map pin must be inside Ethiopia.');
 const rad=x=>x*Math.PI/180,dLat=rad(lat-SHOP.lat),dLng=rad(lng-SHOP.lng);
 const a=Math.sin(dLat/2)**2+Math.cos(rad(SHOP.lat))*Math.cos(rad(lat))*Math.sin(dLng/2)**2;
 const straight=6371*2*Math.asin(Math.sqrt(a)),road=Math.max(0.5,Math.ceil(straight*1.3*2)/2);
 if(road>30)fail(400,'That pin is outside our 30 km delivery area.');return road;
}
const hasPin=lat=>lat!==undefined&&lat!==null&&lat!=='';
const deliveryAddress=(value,pin,label,area)=>requireText(value,label,pin?0:10,300)||(pin&&area?.startsWith('Near ')?area:'Map pin');
function parseReceipt(type,base64){
 if(!['image/jpeg','image/png','image/webp'].includes(type)||typeof base64!=='string'||base64.length>2_800_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))fail(400,'Use a JPG, PNG or WebP screenshot up to 2 MB.');
 const bytes=Buffer.from(base64,'base64');
 if(bytes.length<100||bytes.length>2*1024*1024)fail(400,'Invalid receipt image size.');
 const valid=type==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.includes(Buffer.from('IEND')):type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes.at(-2)===255&&bytes.at(-1)===217:bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 if(!valid)fail(400,'Invalid image data. Upload an original screenshot.');
 return {type,bytes};
}
function cartProducts(cart){
 if(!Array.isArray(cart)||cart.length<1||cart.length>30)fail(400,'Cart must contain 1–30 products.');
 const quantities=new Map();for(const item of cart){if(typeof item.id!=='string'||!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>20)fail(400,'Invalid cart quantities.');quantities.set(item.id,(quantities.get(item.id)||0)+item.quantity);}
 if(quantities.size>25||[...quantities.values()].some(q=>q>20))fail(400,'Too many items.');
 return [...quantities].map(([productId,qty])=>{const product=one('SELECT * FROM products WHERE id=? AND approved=1 AND active=1',productId);if(!product||!isLaunchProduct(product)||(product.supplier_paused||product.stock<qty)||(production&&product.is_demo))fail(409,'One or more products are unavailable in that quantity.');return {product,qty};});
}
async function api(req,res,url,auth,cookies){
 const m=req.method,p=url.pathname;
 if(m==='GET'&&p==='/api/config')return json(res,200,{demoMode:!production,liveCommerce:liveCod&&paymentConfigured,paymentConfigured,paymentDetails:paymentConfigured?paymentDetails:null,siteContent:siteContent(),shop:SHOP,areaLocations:AREAS,areas:[...AREAS.map(a=>a[0]),OTHER_AREA]});
 if(m==='GET'&&p==='/api/health')return json(res,200,{ok:true,database:'sqlite',timestamp:new Date().toISOString()});
 if(m==='GET'&&p==='/api/csrf')return json(res,200,{csrf:issueCsrf(res,auth?.sessionHash||'anon')});
 if(m==='GET'&&p==='/api/auth/me')return json(res,200,{user:publicUser(auth?.user),destination:auth?accountDestination(auth.user):null});
 if(m==='POST'&&p==='/api/auth/register'){
  const b=await bodyJSON(req),email=normaliseEmail(b.email),name=requireText(b.name,'Name',2,90),password=b.password;
  if(!validEmail(email)||!passwordValid(password))fail(400,'Enter a valid email and a password of 12–128 characters.');
  rateLimit('register:'+clientIp(req),6,3600000);if(!hasMail())fail(503,'Email service is temporarily unavailable. Please try again later.');
  if(accountByEmail(email,'customer'))fail(409,'Unable to create this account. Please check the details or sign in.');
  const hashed=await hashPassword(password),uid=id();
  if(accountByEmail(email,'customer'))fail(409,'Unable to create this account. Please check the details or sign in.');
  run('INSERT INTO users(id,full_name,email,password_hash,email_verified,account_type) VALUES(?,?,?,?,0,?)',uid,name,email,hashed,'customer');
  const token=createAccountToken(uid,'verify');
  if(!await tryAccountEmail(email,token,'verify','customer')){run('DELETE FROM users WHERE id=? AND email_verified=0',uid);fail(503,'Could not send verification email. Please try again.');}
  return json(res,201,{message:'Check your email to verify your account before signing in.'});
 }

 if(m==='GET'&&p==='/api/addresses'){const u=mustAuth(auth);return json(res,200,{addresses:all('SELECT id,label,address,area,lat,lng FROM addresses WHERE user_id=? ORDER BY created_at DESC LIMIT 20',u.id)});}
 if(m==='POST'&&p==='/api/addresses'){
  const u=mustAuth(auth);rateLimit('address:'+u.id,40,3600000);const b=await bodyJSON(req);
  const label=requireText(b.label,'Address name',2,40);
  let lat=null,lng=null;if(hasPin(b.lat)){lat=Number(b.lat);lng=Number(b.lng);if(!validCoords(lat,lng))fail(400,'The map pin must be inside Ethiopia.');lat=Math.round(lat*1e6)/1e6;lng=Math.round(lng*1e6)/1e6;}
  const area=requireText(b.area||(lat!==null?'Pinned location':''),'Area',3,80);
  const address=deliveryAddress(b.address,lat!==null,'Address',area);
  const existing=one('SELECT id FROM addresses WHERE user_id=? AND lower(label)=lower(?)',u.id,label);let aid;
  if(existing){aid=existing.id;run('UPDATE addresses SET label=?,address=?,area=?,lat=?,lng=? WHERE id=?',label,address,area,lat,lng,aid);}
  else{if(one('SELECT COUNT(*) AS n FROM addresses WHERE user_id=?',u.id).n>=10)fail(409,'You can save up to 10 addresses. Delete one first.');aid=id();run('INSERT INTO addresses(id,user_id,label,address,area,lat,lng) VALUES(?,?,?,?,?,?,?)',aid,u.id,label,address,area,lat,lng);}
  return json(res,existing?200:201,{address:{id:aid,label,address,area,lat,lng},message:'Address saved as “'+label+'”.'});
 }
 const addressDelete=p.match(/^\/api\/addresses\/([a-f0-9-]{36})$/);
 if(m==='DELETE'&&addressDelete){const u=mustAuth(auth);const r=run('DELETE FROM addresses WHERE id=? AND user_id=?',addressDelete[1],u.id);if(!r.changes)fail(404,'Address not found.');return json(res,200,{message:'Address removed.'});}
 if(m==='POST'&&p==='/api/auth/register-supplier'){
  const b=await bodyJSON(req),email=normaliseEmail(b.email),contact=requireText(b.name,'Contact name',2,90),password=b.password;
  const company=requireText(b.companyName,'Company name',3,120),phone=requireText(b.phone,'Phone',8,24),address=requireText(b.address,'Business address',6,240);
  const allowedTypes=['Pet houses','Accessories','Grooming','Veterinary','Food'],types=Array.isArray(b.categories)?[...new Set(b.categories.map(String))].filter(x=>allowedTypes.includes(x)):[];
  if(!types.length)fail(400,'Choose at least one type of product or service you supply.');
  const details=String(b.productsSummary||'').trim().slice(0,400),summary='Supplies: '+types.join(', ')+(details?'. '+details:'');
  if(!validEmail(email)||!passwordValid(password))fail(400,'Enter a valid email and a password of 12–128 characters.');
  if(!validPhone(phone))fail(400,'Enter a valid telephone number.');
  rateLimit('register:'+clientIp(req),6,3600000);if(!hasMail())fail(503,'Email service is temporarily unavailable. Please try again later.');
  if(accountByEmail(email,'supplier'))fail(409,'Unable to create this account. Please check the details or sign in.');
  const hashed=await hashPassword(password),uid=id(),aid=id();
  const token=tx(()=>{
   if(accountByEmail(email,'supplier'))fail(409,'Unable to create this account. Please check the details or sign in.');
   run('INSERT INTO users(id,full_name,email,password_hash,email_verified,account_type) VALUES(?,?,?,?,0,?)',uid,contact,email,hashed,'supplier');
   run('INSERT INTO supplier_applications(id,user_id,company_name,contact_name,phone,address,products_summary) VALUES(?,?,?,?,?,?,?)',aid,uid,company,contact,phone,address,summary);
   return createAccountToken(uid,'verify');
  });
  if(!await tryAccountEmail(email,token,'verify','supplier')){run('DELETE FROM users WHERE id=? AND email_verified=0',uid);fail(503,'Could not send verification email. Please try again.');}
  audit({id:uid},'supplier.application',aid);
  return json(res,201,{message:'Check your email to verify your account. Your supplier application is awaiting review.'});
 }
 if(m==='POST'&&p==='/api/auth/verify-email'){
  const b=await bodyJSON(req);if(typeof b.token!=='string'||b.token.length<32||b.token.length>200)fail(400,'Invalid verification link.');
  const token=one('SELECT * FROM account_tokens WHERE token_hash=? AND purpose=?',sha256(b.token),'verify');
  if(!token||token.expires_at<Date.now())fail(400,'Verification link is invalid or expired.');
  tx(()=>{run('UPDATE users SET email_verified=1 WHERE id=?',token.user_id);run('DELETE FROM account_tokens WHERE user_id=? AND purpose=?',token.user_id,'verify');});
  return json(res,200,{message:'Email verified. You can now sign in.',signInPath:accountSignIn(one('SELECT id,role,account_type FROM users WHERE id=?',token.user_id))});
 }
 if(m==='POST'&&p==='/api/auth/resend-verification'){
  rateLimit('resend:'+clientIp(req),5,3600000);const b=await bodyJSON(req),email=normaliseEmail(b.email);
  if(!validEmail(email))fail(400,'Enter a valid email address.');
  if(!hasMail())fail(503,'Email service is temporarily unavailable. Please try again later.');
  const user=accountByEmail(email,portalType(b.portal));
  if(user&&user.role!=='admin'&&!user.email_verified)await tryAccountEmail(email,createAccountToken(user.id,'verify'),'verify',user.account_type);
  return json(res,200,{message:'If this email needs verification, look for a verification link in your inbox.'});
 }
 if(m==='POST'&&p==='/api/auth/request-reset'){
  rateLimit('reset:'+clientIp(req),5,3600000);const b=await bodyJSON(req),email=normaliseEmail(b.email);
  if(!validEmail(email))fail(400,'Enter a valid email address.');
  if(!hasMail())fail(503,'Email service is temporarily unavailable. Please try again later.');
  const user=accountByEmail(email,portalType(b.portal));
  if(user&&user.role!=='admin')await tryAccountEmail(email,createAccountToken(user.id,'reset'),'reset',user.account_type);
  return json(res,200,{message:'If an account exists, look for a password reset link in your inbox.'});
 }
 if(m==='POST'&&p==='/api/auth/reset-password'){
  rateLimit('reset-attempt:'+clientIp(req),10,3600000);const b=await bodyJSON(req);
  if(typeof b.token!=='string'||b.token.length<32||b.token.length>200||!passwordValid(b.password))fail(400,'Invalid link or password. Use 12–128 characters.');
  const token=one('SELECT * FROM account_tokens WHERE token_hash=? AND purpose=?',sha256(b.token),'reset');
  if(!token||token.expires_at<Date.now())fail(400,'Reset link is invalid or expired.');
  const hashed=await hashPassword(b.password);tx(()=>{if(!run('DELETE FROM account_tokens WHERE token_hash=? AND expires_at>?',sha256(b.token),Date.now()).changes)fail(400,'Reset link is invalid or expired.');run('UPDATE users SET password_hash=? WHERE id=?',hashed,token.user_id);run('DELETE FROM sessions WHERE user_id=?',token.user_id);run('DELETE FROM account_tokens WHERE user_id=?',token.user_id);});
  return json(res,200,{message:'Password updated. Sign in with your new password.',signInPath:accountSignIn(one('SELECT id,role,account_type FROM users WHERE id=?',token.user_id))});
 }
 if(m==='POST'&&p==='/api/auth/login'){
  const b=await bodyJSON(req),email=normaliseEmail(b.email),pass=String(b.password||'');
  if(!validEmail(email)||pass.length>256)fail(401,'Invalid credentials or verification code.');
  const ip=clientIp(req);loginThrottle(ip,email);
  const user=accountByEmail(email,b.staff===true?'admin':portalType(b.portal));
  const dummy='scrypt$32768$8$1$abcdefghijklmnopqrstuv$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const correct=await verifyPassword(pass,user?.password_hash||dummy);
  let codeCorrect=true;
  if(user?.otp_secret){try{codeCorrect=verifyTotp(decryptOtp(user.otp_secret,APP_SECRET),b.otp);}catch{codeCorrect=false;}}
  if(!user||user.disabled||!correct||!codeCorrect){failedLogin(ip,email);fail(401,'Invalid credentials or verification code.');}
  if(b.staff&&user.role!=='admin'){failedLogin(ip,email);fail(401,'Invalid credentials or verification code.');}
  if(!user.email_verified)fail(403,'Please verify your email before signing in.');
  if(user.role==='admin'&&!b.staff)fail(403,'Administrators sign in at the staff address.');
  for(const key of [`ip:${sha256(ip).slice(0,24)}`,`email:${sha256(email).slice(0,24)}`])run('DELETE FROM attempts WHERE key=?',key);
  if(auth)run('DELETE FROM sessions WHERE token_hash=?',auth.sessionHash);
  const csrf=authenticatedSession(res,user);return json(res,200,{user:publicUser(user),csrf,destination:accountDestination(user)});
 }
 if(m==='POST'&&p==='/api/auth/logout'){
  if(auth)run('DELETE FROM sessions WHERE token_hash=?',auth.sessionHash);
  setCookie(res,clearCookie(SESSION_NAME));return json(res,200,{csrf:issueCsrf(res,'anon'),user:null});
 }
 if(m==='POST'&&p==='/api/auth/password'){
  const u=mustAuth(auth),b=await bodyJSON(req);
  if(!passwordValid(b.newPassword))fail(400,'New password must contain 12–128 characters.');
  if(!await verifyPassword(String(b.oldPassword||''),u.password_hash))fail(400,'Current password is incorrect.');
  const hashed=await hashPassword(b.newPassword);
  tx(()=>{run('UPDATE users SET password_hash=? WHERE id=?',hashed,u.id);run('DELETE FROM sessions WHERE user_id=?',u.id)});
  setCookie(res,clearCookie(SESSION_NAME));return json(res,200,{message:'Password changed. Please sign in again.',csrf:issueCsrf(res,'anon')});
 }
 if(m==='POST'&&p==='/api/auth/mfa/setup'){
  const u=mustAuth(auth),b=await bodyJSON(req);
  if(u.otp_secret)fail(409,'Authenticator verification is already enabled.');
  if(!await verifyPassword(String(b.password||''),u.password_hash))fail(403,'Incorrect password.');
  const secret=newOtpSecret();run('UPDATE users SET pending_otp=? WHERE id=?',encryptOtp(secret,APP_SECRET),u.id);
  return json(res,200,{secret,uri:`otpauth://totp/Canine%20Paradise:${encodeURIComponent(u.email)}?secret=${secret}&issuer=Canine%20Paradise`});
 }
 if(m==='POST'&&p==='/api/auth/mfa/confirm'){
  const u=mustAuth(auth),b=await bodyJSON(req);
  const fresh=one('SELECT pending_otp FROM users WHERE id=?',u.id);if(!fresh.pending_otp)fail(400,'Start authenticator setup first.');
  if(!verifyTotp(decryptOtp(fresh.pending_otp,APP_SECRET),b.code))fail(400,'Incorrect authenticator code.');
  run('UPDATE users SET otp_secret=pending_otp,pending_otp=? WHERE id=?','',u.id);return json(res,200,{message:'Authenticator enabled. You will need a code at each login.'});
 }
 if(m==='POST'&&p==='/api/delivery/estimate'){
  const b=await bodyJSON(req);rateLimit('estimate:'+clientIp(req),120,3600000);
  const items=cartProducts(b.items);
  const km=hasPin(b.lat)?distanceFromShop(Number(b.lat),Number(b.lng)):(b.distanceKm!==undefined?Number(b.distanceKm):areaDistance(b.area));
  if(km===undefined||!Number.isFinite(km))fail(400,'Choose your delivery area or drop a pin on the map.');
  return json(res,200,{subtotal:items.reduce((sum,{product,qty})=>sum+sellingPrice(product)*qty,0),estimate:estimateDelivery(items,km,b.deliverySlot||'scheduled')});
 }
 if(m==='GET'&&p==='/api/products'){
  const list=all(`SELECT p.*,COALESCE(s.sales_count,0) AS sales_count FROM products p LEFT JOIN (SELECT oi.product_id,SUM(oi.quantity) AS sales_count FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.status='completed' AND o.is_demo=0 GROUP BY oi.product_id) s ON s.product_id=p.id WHERE p.approved=1 AND p.active=1 AND p.species IN ('Dogs','Cats') AND (p.category='Dog Houses' OR (p.category='Food' AND COALESCE(p.subcategory,'') != 'dog-treats')) ${production?'AND p.is_demo=0':''} ORDER BY CASE WHEN p.category='Dog Houses' AND p.species='Dogs' THEN 0 WHEN p.category='Dog Houses' AND p.species='Cats' THEN 1 WHEN p.category='Food' THEN 2 ELSE 3 END,p.created_at DESC`);return json(res,200,{products:list.map(productPublic)});
 }
 if(m==='GET'&&p==='/api/services'){
  const list=all(`SELECT id,title,category,description,provider_id,is_demo,species,area FROM services WHERE approved=1 AND active=1 ${production?'AND is_demo=0':''} ORDER BY category`);return json(res,200,{services:list.map(x=>({...x,is_demo:!!x.is_demo}))});
 }
 if(m==='POST'&&p==='/api/orders'){
  if(production&&(!liveCod||!paymentConfigured))fail(503,'Orders require approved fulfilment and configured manual payment details.');
  const u=mustAuth(auth),b=await bodyJSON(req,3*1024*1024);
  let saved=null;if(b.addressId){saved=one('SELECT * FROM addresses WHERE id=? AND user_id=?',String(b.addressId),u.id);if(!saved)fail(404,'Saved address not found.');}
  const phone=requireText(b.phone,'Phone',8,30),notes=String(b.notes||'').trim().slice(0,500);
  if(!validPhone(phone))fail(400,'Enter a valid phone number.');
  const zoneRaw=saved?saved.area:b.deliveryZone,zone=zoneRaw?requireText(zoneRaw,'Delivery area',3,80):'';
  const label=saved?saved.label:String(b.addressLabel||'').trim().slice(0,40);
  const pin=saved?(saved.lat!=null?{lat:saved.lat,lng:saved.lng}:null):(hasPin(b.lat)?{lat:Number(b.lat),lng:Number(b.lng)}:null);
  const address=deliveryAddress(saved?saved.address:b.address,Boolean(pin),'Delivery address',zone);
  const distanceKm=pin?distanceFromShop(pin.lat,pin.lng):(b.distanceKm!==undefined?Number(b.distanceKm):areaDistance(zone));
  const slot=b.deliverySlot||'scheduled';
  const receipt=b.proof&&typeof b.proof==='object'?parseReceipt(b.proof.contentType,b.proof.base64):null;
  if(!receipt&&(production||paymentConfigured))fail(400,'Attach your payment screenshot to place the order.');
  if(receipt)rateLimit('proof:'+u.id,12,3600000);
  const result=tx(()=>{
   let subtotal=0,demo=0;const items=cartProducts(b.items);
   for(const {product,qty} of items){subtotal+=sellingPrice(product)*qty;if(subtotal>20_000_000)fail(400,'Order amount exceeds the limit.');demo=Math.max(demo,product.is_demo);}
   // Old API clients can omit distance and keep delivery as confirmation-only.
   // New clients receive a SERVER computed, explicitly provisional fee.
   const estimate=distanceKm===undefined?null:estimateDelivery(items,distanceKm,slot);
   if(b.expectedTotal!==undefined&&b.expectedTotal!==subtotal+(estimate?.deliveryFee||0))fail(409,'Your order total changed. Review the current amount and contact Pet Paradise if you already paid.');
   const oid=id();run('INSERT INTO orders(id,customer_id,subtotal,delivery_fee,address,phone,notes,is_demo,delivery_distance_km,delivery_vehicle,delivery_slot,delivery_zone,payment_method,payment_status,address_label,delivery_lat,delivery_lng) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',oid,u.id,subtotal,estimate?.deliveryFee||0,address,phone,notes,demo,estimate?.distanceKm||0,estimate?.vehicle||'unassigned',estimate?.deliverySlot||'scheduled',zone,'manual_transfer',receipt?'submitted':'awaiting_confirmation',label,pin?pin.lat:null,pin?pin.lng:null);
   if(receipt)run('INSERT INTO payment_proofs(order_id,content_type,image_bytes,uploaded_at) VALUES(?,?,?,CURRENT_TIMESTAMP)',oid,receipt.type,receipt.bytes);
   for(const {product,qty} of items){const updated=run('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?',qty,product.id,qty);if(updated.changes!==1)fail(409,'Stock changed. Please retry.');run('INSERT INTO order_items(id,order_id,product_id,supplier_id,title,quantity,unit_price) VALUES(?,?,?,?,?,?,?)',id(),oid,product.id,product.owner_id,product.title,qty,sellingPrice(product));}
   return {id:oid,subtotal,deliveryFee:estimate?.deliveryFee||0,estimate,isDemo:!!demo,status:'pending',paymentStatus:receipt?'submitted':'awaiting_confirmation'};
  });return json(res,201,{order:result,message:result.isDemo?'Test order recorded. No real purchase or delivery will take place.':receipt?'Order received with your payment screenshot. We will verify the transfer and then process your order.':'Order request received. Wait for final amount confirmation before transferring payment.'});
 }
 if(m==='GET'&&p==='/api/orders'){
  const u=mustAuth(auth);return json(res,200,{orders:all('SELECT id,subtotal,delivery_fee,address_label,delivery_distance_km,delivery_vehicle,delivery_slot,delivery_zone,delivery_status,status,payment_method,payment_status,is_demo,created_at FROM orders WHERE customer_id=? ORDER BY created_at DESC LIMIT 100',u.id).map(o=>orderDetails(o))});
 }
 // Receipt upload: signed-in order owner only; private SQLite BLOB, never in public/.
 const customerProof=p.match(/^\/api\/orders\/([a-f0-9-]{36})\/payment-proof$/);
 if(m==='POST'&&customerProof){
  const u=mustAuth(auth);rateLimit('proof:'+u.id,12,3600000);
  const order=one('SELECT id,customer_id,status,payment_method,payment_status,is_demo FROM orders WHERE id=?',customerProof[1]);
  if(!order||order.customer_id!==u.id)fail(404,'Order not found.');
  if(order.status==='cancelled'||order.status==='completed')fail(409,'This order is closed.');
  if(!['pending','confirmed'].includes(order.status)||!['awaiting_proof','rejected'].includes(order.payment_status))fail(409,'A receipt can be submitted only while payment is awaited or after a rejected receipt.');
  if(!paymentConfigured&&!order.is_demo)fail(503,'Manual transfer instructions are not configured.');
  const b=await bodyJSON(req,3*1024*1024),{type,bytes}=parseReceipt(b.contentType,b.base64);
  tx(()=>{run('INSERT INTO payment_proofs(order_id,content_type,image_bytes,uploaded_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(order_id) DO UPDATE SET content_type=excluded.content_type,image_bytes=excluded.image_bytes,uploaded_at=CURRENT_TIMESTAMP',order.id,type,bytes);run("UPDATE orders SET payment_status='submitted' WHERE id=?",order.id);});
  return json(res,200,{message:'Receipt uploaded. An administrator must verify the transfer before your order can be prepared.',paymentStatus:'submitted'});
 }
 const proofView=p.match(/^\/api\/orders\/([a-f0-9-]{36})\/payment-proof$/);
 if(m==='GET'&&proofView){
  const u=mustAuth(auth),order=one('SELECT customer_id FROM orders WHERE id=?',proofView[1]);
  if(!order||(u.role!=='admin'&&u.id!==order.customer_id))fail(404,'Receipt not found.');
  const proof=one('SELECT content_type,image_bytes FROM payment_proofs WHERE order_id=?',proofView[1]);if(!proof)fail(404,'Receipt not found.');
  const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[proof.content_type];
  res.writeHead(200,{'Content-Type':proof.content_type,'Content-Disposition':`attachment; filename="payment-proof-${proofView[1].slice(0,8)}.${ext}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(proof.image_bytes);return;
 }
 const reviewProof=p.match(/^\/api\/dashboard\/orders\/([a-f0-9-]{36})\/payment$/);
 if(m==='PATCH'&&reviewProof){
  const u=roles(auth,'admin'),b=await bodyJSON(req);if(!['verified','rejected'].includes(b.status))fail(400,'Invalid review status.');
  const order=one('SELECT id,status,payment_status FROM orders WHERE id=?',reviewProof[1]);
  if(!order||order.status==='cancelled'||order.status==='completed')fail(409,'Order is not open.');
  if(order.payment_status!=='submitted'||!one('SELECT 1 FROM payment_proofs WHERE order_id=?',order.id))fail(409,'No payment screenshot is awaiting review.');
  tx(()=>{run('UPDATE orders SET payment_status=? WHERE id=?',b.status,order.id);if(b.status==='verified'&&order.status==='pending')run("UPDATE orders SET status='confirmed' WHERE id=?",order.id);audit(u,'payment.'+b.status,order.id);});
  return json(res,200,{message:b.status==='verified'?'Payment verified. The order is now confirmed and can be prepared.':'Receipt rejected. Customer may resubmit.'});
 }
 if(m==='POST'&&p==='/api/adoption/interests'){fail(503,'Pet adoption is coming soon. Interest requests are not open yet.');
  const u=mustAuth(auth),b=await bodyJSON(req),species=b.species;
  if(!validSpecies(species))fail(400,'Choose a pet category.');
  const notes=String(b.notes||'').trim();if(notes.length>500)fail(400,'Notes must be 500 characters or fewer.');
  rateLimit('adoption:'+u.id,5,24*3600000);
  const iid=id();run('INSERT INTO adoption_interests(id,user_id,species,notes) VALUES(?,?,?,?)',iid,u.id,species,notes);
  audit(u,'adoption.interest_created',iid);
  return json(res,201,{message:'Your interest has been recorded. This is not an adoption application or a pet reservation.',interest:{id:iid,status:'received'}});
 }
 if(m==='GET'&&p==='/api/adoption/interests'){
  const u=mustAuth(auth);return json(res,200,{interests:all('SELECT id,species,status,created_at FROM adoption_interests WHERE user_id=? ORDER BY created_at DESC LIMIT 50',u.id)});
 }
 if(m==='POST'&&p==='/api/quotes'){
  const u=mustAuth(auth),b=await bodyJSON(req),dogSize=requireText(b.dogSize,'Dog size',3,15),phone=requireText(b.phone,'Phone number',8,30);
  if(!['Small','Medium','Large','Custom'].includes(dogSize)||!validPhone(phone))fail(400,'Choose a size and enter a valid phone number.');
  const dimensions=String(b.dimensions||'').trim().slice(0,100),details=String(b.details||'').trim().slice(0,700),quoteId=id();
  rateLimit('quote:'+u.id,10,3600000);run('INSERT INTO house_quotes(id,customer_id,dog_size,dimensions,phone,details) VALUES(?,?,?,?,?,?)',quoteId,u.id,dogSize,dimensions,phone,details);
  return json(res,201,{quote:{id:quoteId,status:'requested'},message:'Your custom house enquiry was received. Our team will need to confirm dimensions and pricing.'});
 }
 if(m==='GET'&&p==='/api/quotes'){const u=mustAuth(auth);return json(res,200,{quotes:all('SELECT id,dog_size,dimensions,status,created_at FROM house_quotes WHERE customer_id=? ORDER BY created_at DESC',u.id)});}
 if(m==='GET'&&p==='/api/pets'){const u=mustAuth(auth);return json(res,200,{pets:all('SELECT id,name,breed,age,species,notes,reminder_date,created_at FROM pets WHERE user_id=? ORDER BY created_at DESC',u.id)});}
 if(m==='POST'&&p==='/api/pets'){
  const u=mustAuth(auth),b=await bodyJSON(req),name=requireText(b.name,'Pet name',1,70),breed=requireText(b.breed,'Breed',2,90),age=String(b.age||'').trim().slice(0,40),species=b.species||'Dogs';
  if(!validSpecies(species))fail(400,'Invalid pet category.');
  const notes=String(b.notes||'').trim().slice(0,400),reminder=String(b.reminderDate||'').trim();
  if(reminder&&!/^\d{4}-\d{2}-\d{2}$/.test(reminder))fail(400,'Invalid reminder date.');
  if(one('SELECT COUNT(*) AS n FROM pets WHERE user_id=?',u.id).n>=20)fail(400,'Maximum 20 pet profiles.');const pid=id();run('INSERT INTO pets(id,user_id,name,breed,age,species,notes,reminder_date) VALUES(?,?,?,?,?,?,?,?)',pid,u.id,name,breed,age,species,notes,reminder);return json(res,201,{pet:{id:pid,name,breed,age,species,notes,reminderDate:reminder}});
 }
 const petDelete=p.match(/^\/api\/pets\/([a-f0-9-]{36})$/);
 if(m==='DELETE'&&petDelete){const u=mustAuth(auth);const deleted=run('DELETE FROM pets WHERE id=? AND user_id=?',petDelete[1],u.id);if(!deleted.changes)fail(404,'Pet not found.');return json(res,200,{message:'Pet profile deleted.'});}
 if(m==='POST'&&p==='/api/bookings'){fail(503,'Pet care services are coming soon. Bookings are not open yet.');
  const u=mustAuth(auth),b=await bodyJSON(req),service=one('SELECT * FROM services WHERE id=? AND approved=1 AND active=1',String(b.serviceId||''));if(!service||(production&&service.is_demo))fail(404,'Service not found.');
  const preferred=requireText(b.date,'Preferred date',10,10),phone=requireText(b.phone,'Phone',8,30),details=String(b.details||'').trim().slice(0,700);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(preferred)||Number.isNaN(Date.parse(preferred))||preferred<new Date().toISOString().slice(0,10))fail(400,'Choose a valid future date.');
  if(!validPhone(phone))fail(400,'Enter a valid phone number.');const bid=id();run('INSERT INTO bookings(id,customer_id,service_id,preferred_date,details,phone) VALUES(?,?,?,?,?,?)',bid,u.id,service.id,preferred,details,phone);return json(res,201,{booking:{id:bid,status:'requested',isDemo:!!service.is_demo},message:'Enquiry received. This is not a confirmed appointment.'});
 }
 if(m==='GET'&&p==='/api/bookings'){
  const u=mustAuth(auth);return json(res,200,{bookings:all('SELECT b.id,b.preferred_date,b.status,b.created_at,s.title,s.category,s.is_demo FROM bookings b JOIN services s ON s.id=b.service_id WHERE b.customer_id=? ORDER BY b.created_at DESC',u.id)});
 }
 if(m==='GET'&&p==='/api/supplier/application'){
  const u=mustAuth(auth);const application=one('SELECT id,company_name,contact_name,phone,address,products_summary,status,created_at FROM supplier_applications WHERE user_id=?',u.id);
  return json(res,200,{application:application||null});
 }
 if(m==='POST'&&p==='/api/supplier/application'){
  const u=mustAuth(auth);if(u.role!=='customer')fail(403,'Only customer accounts may apply as a supplier.');
  if(!u.email_verified)fail(403,'Verify your email before applying.');
  if(one('SELECT id FROM supplier_applications WHERE user_id=?',u.id))fail(409,'An application is already on file.');
  rateLimit('supplier-apply:'+u.id,3,24*3600000);const b=await bodyJSON(req);
  const company=requireText(b.companyName,'Company name',3,120),contact=requireText(b.contactName,'Contact name',2,90);
  const phone=requireText(b.phone,'Phone',8,24),address=requireText(b.address,'Business address',6,240);
  const summary=requireText(b.productsSummary,'Products supplied',10,500);if(!validPhone(phone))fail(400,'Enter a valid telephone number.');
  const aid=id();
  tx(()=>{
   const existing=accountByEmail(u.email,'supplier');
   if(existing&&existing.id!==u.id)fail(409,'A separate supplier account already uses this email. Sign in through the supplier page.');
   run("UPDATE users SET account_type='supplier' WHERE id=?",u.id);
   run('INSERT INTO supplier_applications(id,user_id,company_name,contact_name,phone,address,products_summary) VALUES(?,?,?,?,?,?,?)',aid,u.id,company,contact,phone,address,summary);
   audit(u,'supplier.application',aid);
  });
  return json(res,201,{message:'Application received. We will contact you after review.',id:aid});
 }
 if(m==='PATCH'&&/^\/api\/supplier\/products\/[a-f0-9-]{36}\/availability$/.test(p)){
  const u=roles(auth,'partner');const pid=p.split('/')[4],b=await bodyJSON(req);
  if(typeof b.available!=='boolean'||Object.keys(b).length!==1)fail(400,'Only an in-stock/out-of-stock change is allowed.');
  const product=one('SELECT id,stock,owner_id,approved,active FROM products WHERE id=?',pid);
  if(!product||product.owner_id!==u.id)fail(404,'Assigned product not found.');
  if(b.available&&(!product.stock||!product.approved||!product.active))fail(409,'The product must be approved, published and in stock before it can be made available.');
  run('UPDATE products SET supplier_paused=? WHERE id=?',Number(!b.available),pid);audit(u,'supplier.availability:'+String(b.available),pid);
  return json(res,200,{message:b.available?'Product is available again.':'Product is marked out of stock.',available:b.available&&!!product.stock});
 }
 const applicationId=p.match(/^\/api\/dashboard\/supplier-applications\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&applicationId){
  const u=roles(auth,'admin'),b=await bodyJSON(req);if(!['approved','declined'].includes(b.status)||Object.keys(b).length!==1)fail(400,'Select approve or decline.');
  const application=one('SELECT a.*,u.email_verified,u.role FROM supplier_applications a JOIN users u ON u.id=a.user_id WHERE a.id=?',applicationId[1]);
  if(!application)fail(404,'Application not found.');if(application.status!=='pending')fail(409,'Application has already been reviewed.');
  if(b.status==='approved'&&(!application.email_verified||application.role!=='customer'))fail(409,'Supplier account is not eligible for approval.');
  tx(()=>{run('UPDATE supplier_applications SET status=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?',b.status,application.id);
   if(b.status==='approved'){run("UPDATE users SET role='partner' WHERE id=?",application.user_id);run('DELETE FROM sessions WHERE user_id=?',application.user_id);}audit(u,'supplier.application.'+b.status,application.id);});
  return json(res,200,{message:'Application '+b.status+'.'});
 }
 if(m==='POST'&&p==='/api/dashboard/supplier-payouts'){
  const u=roles(auth,'admin'),b=await bodyJSON(req),orderId=String(b.orderId||''),supplierId=String(b.supplierId||'');
  const amount=b.amountEtb,reference=requireText(b.transferReference,'Transfer reference',4,120),note=String(b.note||'').trim();
  if(!Number.isSafeInteger(amount)||amount<1||amount>2000000||note.length>300)fail(400,'Enter a valid payout amount and note.');
  const order=one('SELECT id,status,payment_status,is_demo FROM orders WHERE id=?',orderId);
  if(!order||order.is_demo||order.status!=='completed'||order.payment_status!=='verified')fail(409,'Only completed, paid, non-demo orders may be recorded as supplier payouts.');
  const supplier=one("SELECT id FROM users WHERE id=? AND role='partner'",supplierId);
  const sum=one('SELECT COALESCE(SUM(unit_price*quantity),0) AS total FROM order_items WHERE order_id=? AND supplier_id=?',orderId,supplierId)?.total||0;
  if(!supplier||sum<1)fail(404,'This supplier has no products in that order.');
  if(amount>sum)fail(400,'Payout cannot exceed that supplier’s item sales total.');
  if(one('SELECT id FROM supplier_payouts WHERE order_id=? AND supplier_id=?',orderId,supplierId))fail(409,'A payout has already been recorded for this supplier and order.');
  const payoutId=id();run('INSERT INTO supplier_payouts(id,order_id,supplier_id,amount_etb,transfer_reference,note,recorded_by) VALUES(?,?,?,?,?,?,?)',payoutId,orderId,supplierId,amount,reference,note,u.id);
  audit(u,'supplier.payout.recorded',payoutId);return json(res,201,{message:'Supplier payment recorded.',id:payoutId});
 }
 if(m==='GET'&&p==='/api/dashboard'){
  const u=roles(auth,'admin','partner');const admin=u.role==='admin';
  if(!admin){
   const products=all('SELECT id,title,stock,supplier_paused,approved,active FROM products WHERE owner_id=? ORDER BY created_at DESC LIMIT 150',u.id)
    .map(p=>({id:p.id,title:p.title,available:!!p.stock&&!p.supplier_paused&&!!p.approved&&!!p.active,canEnable:!!p.stock&&!!p.approved&&!!p.active,approved:!!p.approved,active:!!p.active}));
   return json(res,200,{products,orders:[],bookings:[],services:[],users:[],quotes:[],adoptionInterests:[],supplierApplications:[],supplierPayouts:[],stats:{products:products.length}});
  }
  const orders=admin?all('SELECT o.*,u.full_name AS customer_name FROM orders o JOIN users u ON u.id=o.customer_id ORDER BY o.created_at DESC LIMIT 100'):
   all('SELECT DISTINCT o.id,o.subtotal,o.status,o.created_at,o.is_demo,o.delivery_status,u.full_name AS customer_name FROM orders o JOIN order_items i ON i.order_id=o.id JOIN users u ON u.id=o.customer_id WHERE i.supplier_id=? ORDER BY o.created_at DESC LIMIT 100',u.id);
  const bookings=admin?all('SELECT b.*,u.full_name AS customer_name,s.title AS service_title,s.category FROM bookings b JOIN users u ON u.id=b.customer_id JOIN services s ON s.id=b.service_id ORDER BY b.created_at DESC LIMIT 100'):
   all('SELECT b.*,u.full_name AS customer_name,s.title AS service_title,s.category FROM bookings b JOIN users u ON u.id=b.customer_id JOIN services s ON s.id=b.service_id WHERE s.provider_id=? ORDER BY b.created_at DESC LIMIT 100',u.id);
  const products=admin?all('SELECT * FROM products ORDER BY created_at DESC LIMIT 150'):all('SELECT * FROM products WHERE owner_id=? ORDER BY created_at DESC LIMIT 150',u.id);
  const services=admin?all('SELECT * FROM services ORDER BY created_at DESC LIMIT 100'):all('SELECT * FROM services WHERE provider_id=? ORDER BY created_at DESC LIMIT 100',u.id);
  const users=admin?all("SELECT id,full_name,email,role,disabled,created_at FROM users ORDER BY created_at DESC LIMIT 150"):[];
  const quotes=admin?all('SELECT q.*,u.full_name AS customer_name FROM house_quotes q JOIN users u ON u.id=q.customer_id ORDER BY q.created_at DESC LIMIT 100'):[];
  const adoptionInterests=admin?all('SELECT ai.id,ai.species,ai.notes,ai.status,ai.created_at,u.full_name AS customer_name,u.email FROM adoption_interests ai JOIN users u ON u.id=ai.user_id ORDER BY ai.created_at DESC LIMIT 100'):[];
  const supplierApplications=all('SELECT a.*,u.email FROM supplier_applications a JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 150');
  const supplierPayouts=all('SELECT p.*,u.full_name AS supplier_name FROM supplier_payouts p JOIN users u ON u.id=p.supplier_id ORDER BY p.created_at DESC LIMIT 150');
  return json(res,200,{orders:orders.map(o=>orderDetails(o,admin?null:u.id)),bookings,products:products.map(p=>({...productPublic(p),stock:p.stock})),services,users,quotes,adoptionInterests,supplierApplications,supplierPayouts,stats:{orders:orders.length,bookings:bookings.length,products:products.length,pendingProducts:products.filter(p=>!p.approved).length}});
 }
 if(m==='PATCH'&&p==='/api/dashboard/site-content'){
  const admin=roles(auth,'admin'),{key,value}=await bodyJSON(req);
  const image=siteImageKeys.has(key);
  if(!image&&!siteTextKeys.has(key))fail(400,'Unknown website content field.');
  if(value!==null&&(typeof value!=='string'||value.length>1200))fail(400,'Invalid website content.');
  if(image&&value!==null&&(!/^\/media\/[a-f0-9-]{36}$/.test(value)||!one('SELECT id FROM product_images WHERE id=?',value.slice(7))))fail(400,'Choose an uploaded photo.');
  tx(()=>{
   if(value===null)run('DELETE FROM site_content WHERE key=?',key);
   else run('INSERT INTO site_content(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,value.trim());
   audit(admin,'site.content_updated',key);
  });
  return json(res,200,{content:siteContent(),message:value===null?'Default restored.':'Website content updated.'});
 }
 if(m==='POST'&&p==='/api/dashboard/products'){
  const u=roles(auth,'admin'),b=await bodyJSON(req),title=requireText(b.title,'Product title',3,120),description=requireText(b.description,'Description',8,600);
  if(!['Food','Accessories','Dog Houses','Care'].includes(b.category)||!Number.isInteger(b.price)||b.price<0||b.price>2_000_000||!Number.isInteger(b.stock)||b.stock<0||b.stock>1_000_000)fail(400,'Invalid category, price or stock. Prices are in whole ETB.');
  const species=b.species||'Dogs';if(!validSpecies(species))fail(400,'Invalid pet category.');
  const subcategory=b.subcategory||'';
  const shortcutRules={'dog-food':['Dogs','Food'],'dog-treats':['Dogs','Food'],'cat-food':['Cats','Food'],'dog-flea-tick':['Dogs','Care'],'dog-houses':['Dogs','Dog Houses'],'cat-houses':['Cats','Dog Houses']};
  if(subcategory&&(!shortcutRules[subcategory]||shortcutRules[subcategory][0]!==species||shortcutRules[subcategory][1]!==b.category))fail(400,'Popular category must match product category and pet type.');
  const salePrice=b.salePrice===undefined||b.salePrice===''?0:Number(b.salePrice);if(!Number.isInteger(salePrice)||salePrice<0||salePrice>=b.price&&salePrice!==0)fail(400,'Sale price must be zero (no offer) or less than regular price.');
  const weightKg=b.weightKg===undefined?1:Number(b.weightKg);if(!Number.isFinite(weightKg)||weightKg<0||weightKg>200)fail(400,'Invalid product weight.');
  const fulfillmentMode=b.fulfillmentMode||'partner';if(!['stocked','partner','made_to_order'].includes(fulfillmentMode))fail(400,'Invalid fulfilment mode.');
  const sizeClass=b.sizeClass||'small';if(!['small','medium','large','oversized'].includes(sizeClass))fail(400,'Invalid package size.');
  const pid=id(),approved=u.role==='admin'?1:0,ownerId=u.role==='admin'?(b.ownerId||null):u.id;
  if(ownerId&&!(one("SELECT id FROM users WHERE id=? AND role='partner'",ownerId)))fail(400,'Supplier must be an existing partner.');
  run('INSERT INTO products(id,title,description,category,price,stock,image_url,owner_id,approved,active,is_demo,species,weight_kg,size_class,fulfillment_mode,subcategory) VALUES(?,?,?,?,?,?,?,?,?,1,0,?,?,?,?,?)',pid,title,description,b.category,b.price,b.stock,safeImage(b.imageUrl),ownerId,approved,species,weightKg,sizeClass,fulfillmentMode,subcategory);
  if(u.role==='admin'&&salePrice)run('UPDATE products SET sale_price=? WHERE id=?',salePrice,pid);
  return json(res,201,{id:pid,approved:!!approved});
 }
 if(m==='POST'&&p==='/api/dashboard/product-image'){
  const u=roles(auth,'admin');rateLimit('photo:'+u.id,80,3600000);const b=await bodyJSON(req,3*1024*1024),{type,bytes}=parseReceipt(b.contentType,b.base64);
  const pid=id();run('INSERT INTO product_images(id,content_type,bytes) VALUES(?,?,?)',pid,type,bytes);audit(u,'product.photo_uploaded',pid);
  return json(res,201,{url:'/media/'+pid});
 }
 const productId=p.match(/^\/api\/dashboard\/products\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&productId){
  const u=roles(auth,'admin'),product=one('SELECT * FROM products WHERE id=?',productId[1]);if(!product)fail(404,'Product not found.');
  if(u.role!=='admin'&&product.owner_id!==u.id)fail(403,'You do not own this listing.');const b=await bodyJSON(req);
  const title=b.title===undefined?product.title:requireText(b.title,'Product title',3,120);
  const description=b.description===undefined?product.description:requireText(b.description,'Description',8,600);
  const image=b.imageUrl===undefined?product.image_url:safeImage(b.imageUrl);
  if(b.imageUrl!==undefined&&b.imageUrl!==''&&!image)fail(400,'Use an uploaded photo, an Unsplash link or a file in /images.');
  if(b.publishSample!==undefined&&typeof b.publishSample!=='boolean')fail(400,'Invalid publish selection.');
  if(b.publishSample&&product.is_demo&&(!image.startsWith('/media/')||!one('SELECT id FROM product_images WHERE id=?',image.slice(7))||/\b(?:sample|demo|demonstration)\b|to be confirmed/i.test(description)))fail(400,'Upload a real product photo and replace the sample description before publishing.');
  const stock=b.stock===undefined?product.stock:b.stock;
  if(!Number.isInteger(stock)||stock<0||stock>1_000_000)fail(400,'Invalid stock.');
  if(u.role==='admin'){
   if(b.approved!==undefined&&typeof b.approved!=='boolean')fail(400,'Approval must be boolean.');
   if(b.active!==undefined&&typeof b.active!=='boolean')fail(400,'Visibility must be boolean.');
   if(b.price!==undefined&&(!Number.isInteger(b.price)||b.price<0||b.price>2_000_000))fail(400,'Invalid price.');
   const newPrice=b.price??product.price;const newSale=b.salePrice===undefined?product.sale_price:Number(b.salePrice);
   if(!Number.isInteger(newSale)||newSale<0||(newSale!==0&&newSale>=newPrice))fail(400,'Sale price must be zero or lower than the regular price.');
   const subcategory=b.subcategory===undefined?product.subcategory:b.subcategory;
   const shortcutRules={'dog-food':['Dogs','Food'],'dog-treats':['Dogs','Food'],'cat-food':['Cats','Food'],'dog-flea-tick':['Dogs','Care'],'dog-houses':['Dogs','Dog Houses'],'cat-houses':['Cats','Dog Houses']};
   if(typeof subcategory!=='string'||subcategory&&(!shortcutRules[subcategory]||shortcutRules[subcategory][0]!==product.species||shortcutRules[subcategory][1]!==product.category))fail(400,'Popular category must match product category and pet type.');
   const ownerId=b.ownerId===undefined?product.owner_id:(b.ownerId||null);
   if(ownerId&&!one("SELECT id FROM users WHERE id=? AND role='partner'",ownerId))fail(400,'Assign only an approved supplier.');
   run('UPDATE products SET stock=?,price=?,sale_price=?,subcategory=?,approved=?,active=?,owner_id=?,supplier_paused=CASE WHEN ? IS NOT ? THEN 0 ELSE supplier_paused END,title=?,description=?,image_url=?,is_demo=? WHERE id=?',stock,newPrice,newSale,subcategory,b.approved===undefined?product.approved:Number(b.approved),b.active===undefined?product.active:Number(b.active),ownerId,ownerId,product.owner_id,title,description,image,b.publishSample?0:product.is_demo,product.id);
   audit(u,'product.updated',product.id);
  }

  return json(res,200,{message:'Product updated.'});
 }
 const deliveryId=p.match(/^\/api\/dashboard\/deliveries\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&deliveryId){
  const u=roles(auth,'admin'),b=await bodyJSON(req),order=one('SELECT * FROM orders WHERE id=?',deliveryId[1]);
  if(!order)fail(404,'Order not found.');if(order.status==='cancelled')fail(409,'Cancelled orders cannot be dispatched.');if(order.payment_method==='manual_transfer'&&order.payment_status!=='verified'&&b.status!=='awaiting_dispatch')fail(409,'Payment must be verified before dispatch.');
  const status=b.status||order.delivery_status;
  const next={awaiting_dispatch:['assigned'],assigned:['picked_up','awaiting_dispatch'],picked_up:['out_for_delivery'],out_for_delivery:['delivered','failed'],failed:['assigned'],delivered:[]};
  if(!Object.hasOwn(next,status))fail(400,'Invalid delivery status.');
  if(status!==order.delivery_status&&!next[order.delivery_status]?.includes(status))fail(409,'Delivery transition not permitted.');
  const rider=b.rider===undefined?order.assigned_rider:requireText(b.rider,'Rider / driver',2,80);
  if(status==='assigned'&&!rider)fail(400,'Assign a delivery operator first.');
  run('UPDATE orders SET delivery_status=?,assigned_rider=? WHERE id=?',status,rider,order.id);audit(u,'delivery.status:'+status,order.id);
  return json(res,200,{message:'Delivery updated.'});
 }
 const orderId=p.match(/^\/api\/dashboard\/orders\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&orderId){
  const u=roles(auth,'admin'),b=await bodyJSON(req);
  if(!['pending','confirmed','preparing','dispatched','completed','cancelled'].includes(b.status))fail(400,'Invalid order status.');
  const order=one('SELECT * FROM orders WHERE id=?',orderId[1]);if(!order)fail(404,'Order not found.');
  if(u.role==='partner'&&!one('SELECT 1 FROM order_items WHERE order_id=? AND supplier_id=?',order.id,u.id))fail(403,'Not your order.');
  if(u.role==='partner')fail(403,'Partners can only update the fulfilment status of their own order items.');
  const allowed={pending:['confirmed','cancelled'],confirmed:['preparing','cancelled'],preparing:['dispatched','cancelled'],dispatched:['completed'],completed:[],cancelled:[]};
  if(order.status!==b.status&&!(allowed[order.status]||[]).includes(b.status))fail(409,'Order status transition not permitted.');
  if(['preparing','dispatched','completed'].includes(b.status)&&order.payment_method==='manual_transfer'&&order.payment_status!=='verified')fail(409,'Verify payment before preparation or dispatch.');
  if(b.status==='confirmed'&&order.status!=='confirmed'&&order.payment_method==='manual_transfer'&&production&&!paymentConfigured)fail(503,'Manual payment accounts must be configured.');
  const confirmedFee=b.status==='confirmed'&&b.deliveryFee!==undefined?Number(b.deliveryFee):order.delivery_fee;
  if(!Number.isSafeInteger(confirmedFee)||confirmedFee<0||confirmedFee>100000)fail(400,'Enter a valid final delivery fee in ETB.');
  if(!order.is_demo&&confirmedFee!==order.delivery_fee&&['submitted','verified'].includes(order.payment_status))fail(409,'The delivery fee is fixed while payment is submitted or verified.');
  tx(()=>{
   if(b.status==='cancelled'&&order.status!=='cancelled'){for(const item of all('SELECT product_id,quantity FROM order_items WHERE order_id=?',order.id))run('UPDATE products SET stock=stock+? WHERE id=?',item.quantity,item.product_id);}
   run("UPDATE orders SET status=?,delivery_fee=?,payment_status=CASE WHEN ?='confirmed' AND payment_method='manual_transfer' AND payment_status='awaiting_confirmation' THEN 'awaiting_proof' ELSE payment_status END WHERE id=?",b.status,confirmedFee,(order.status==='pending'&&b.status==='confirmed')?'confirmed':null,order.id);audit(u,'order.status:'+b.status,order.id);
  });return json(res,200,{message:'Order status updated.'});
 }
 const lineId=p.match(/^\/api\/dashboard\/order-lines\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&lineId){
  const u=roles(auth,'admin'),b=await bodyJSON(req),line=one('SELECT i.*,o.status AS order_status FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.id=?',lineId[1]);
  if(!line)fail(404,'Order item not found.');if(u.role==='partner'&&line.supplier_id!==u.id)fail(403,'Not your product.');
  if(['cancelled','completed'].includes(line.order_status))fail(409,'Order is closed.');if(!['new','accepted'].includes(b.status)&&one('SELECT payment_method,payment_status FROM orders WHERE id=?',line.order_id)?.payment_method==='manual_transfer'&&one('SELECT payment_status FROM orders WHERE id=?',line.order_id)?.payment_status!=='verified')fail(409,'Payment must be verified before packing.');
  const allowed={new:['accepted'],accepted:['packing'],packing:['ready'],ready:['handed_over'],handed_over:[]};
  if(!Object.hasOwn(allowed,b.status))fail(400,'Invalid fulfilment status.');
  if(line.fulfillment_status!==b.status&&!(allowed[line.fulfillment_status]||[]).includes(b.status))fail(409,'Fulfilment status transition not permitted.');
  run('UPDATE order_items SET fulfillment_status=? WHERE id=?',b.status,line.id);audit(u,'item.fulfillment:'+b.status,line.id);return json(res,200,{message:'Item fulfilment updated.'});
 }
 const bookingId=p.match(/^\/api\/dashboard\/bookings\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&bookingId){
  const u=roles(auth,'admin'),b=await bodyJSON(req);
  if(!['requested','confirmed','completed','cancelled'].includes(b.status))fail(400,'Invalid booking status.');
  const booking=one('SELECT b.*,s.provider_id FROM bookings b JOIN services s ON s.id=b.service_id WHERE b.id=?',bookingId[1]);if(!booking)fail(404,'Request not found.');
  if(u.role!=='admin'&&booking.provider_id!==u.id)fail(403,'Not your booking.');
  run('UPDATE bookings SET status=? WHERE id=?',b.status,booking.id);audit(u,'booking.status:'+b.status,booking.id);return json(res,200,{message:'Booking updated.'});
 }
 if(m==='POST'&&p==='/api/dashboard/services'){
  const u=roles(auth,'admin'),b=await bodyJSON(req),title=requireText(b.title,'Service title',3,120),description=requireText(b.description,'Description',8,700);
  if(!['Veterinary','Grooming','Training','Boarding','Walking','Pet Sitting','Pet Transport'].includes(b.category))fail(400,'Invalid service category.');
  const sid=id(),approved=u.role==='admin'?1:0,providerId=u.role==='admin'?(b.providerId||null):u.id;
  if(providerId&&!(one("SELECT id FROM users WHERE id=? AND role='partner'",providerId)))fail(400,'Provider must be a partner.');
  const species=b.species||'Dogs';if(!(validSpecies(species)||species==='All Pets'))fail(400,'Invalid pet category.');
  const area=String(b.area||'Addis Ababa').trim().slice(0,80);
  run('INSERT INTO services(id,title,category,description,provider_id,approved,active,is_demo,species,area) VALUES(?,?,?,?,?,?,1,0,?,?)',sid,title,b.category,description,providerId,approved,species,area);return json(res,201,{id:sid,approved:!!approved});
 }
 const serviceId=p.match(/^\/api\/dashboard\/services\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&serviceId){
  const u=roles(auth,'admin'),b=await bodyJSON(req);
  if(b.approved!==undefined&&typeof b.approved!=='boolean')fail(400,'Approval must be boolean.');
  if(b.active!==undefined&&typeof b.active!=='boolean')fail(400,'Visibility must be boolean.');
  if(b.approved===undefined&&b.active===undefined)fail(400,'No changes provided.');
  const updated=run('UPDATE services SET approved=COALESCE(?,approved),active=COALESCE(?,active) WHERE id=?',b.approved===undefined?null:Number(b.approved),b.active===undefined?null:Number(b.active),serviceId[1]);if(!updated.changes)fail(404,'Service not found.');audit(u,'service.updated',serviceId[1]);return json(res,200,{message:'Service updated.'});
 }
 const adoptionId=p.match(/^\/api\/dashboard\/adoption-interests\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&adoptionId){
  const u=roles(auth,'admin'),b=await bodyJSON(req);
  if(!['received','reviewing','contacted','closed'].includes(b.status))fail(400,'Invalid interest status.');
  const changed=run('UPDATE adoption_interests SET status=? WHERE id=?',b.status,adoptionId[1]);
  if(!changed.changes)fail(404,'Interest not found.');
  audit(u,'adoption.interest:'+b.status,adoptionId[1]);
  return json(res,200,{message:'Adoption interest updated.'});
 }
 const quoteId=p.match(/^\/api\/dashboard\/quotes\/([a-f0-9-]{36})$/);
 if(m==='PATCH'&&quoteId){const u=roles(auth,'admin'),b=await bodyJSON(req);
  if(!['requested','contacted','quoted','accepted','closed'].includes(b.status))fail(400,'Invalid quote status.');
  const updated=run('UPDATE house_quotes SET status=? WHERE id=?',b.status,quoteId[1]);if(!updated.changes)fail(404,'Quotation not found.');audit(u,'quote.status:'+b.status,quoteId[1]);return json(res,200,{message:'Quotation updated.'});}
 const promote=p.match(/^\/api\/dashboard\/users\/([a-f0-9-]{36})\/role$/);
 if(m==='PATCH'&&promote){const u=roles(auth,'admin'),b=await bodyJSON(req);if(!['customer','partner'].includes(b.role))fail(400,'Only customer or partner roles can be assigned in the dashboard.');if(promote[1]===u.id)fail(403,'Cannot change own role.');
  const target=one('SELECT id,email,role,account_type FROM users WHERE id=?',promote[1]);
  if(!target||target.role==='admin')fail(404,'Eligible user not found.');
  const type=b.role==='partner'||one('SELECT id FROM supplier_applications WHERE user_id=?',target.id)?'supplier':'customer';
  tx(()=>{
   const existing=accountByEmail(target.email,type);
   if(existing&&existing.id!==target.id)fail(409,'This email already has a separate account of the requested type.');
   run('UPDATE users SET role=?,account_type=? WHERE id=?',b.role,type,target.id);
   audit(u,'user.role:'+b.role,target.id);
   run('DELETE FROM sessions WHERE user_id=?',target.id);
  });
  return json(res,200,{message:'Role updated. User must sign in again.'});
 }

 fail(404,'API route not found.');
}
const staticDir=path.join(root,'public');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon'};
function serveStatic(req,res,url){if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'Method not allowed'});
 const route=['/','/shop','/houses','/cat-houses','/signup','/signup/supplier','/signin','/signin/supplier','/care','/suppliers','/coming-soon','/my-pets','/services','/about','/account','/supplier','/caninecontrollers','/delivery','/adoption','/verify','/reset'].includes(url.pathname)?'/index.html':url.pathname;
 const file=path.resolve(staticDir,'.'+route);
 if(!file.startsWith(staticDir+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return json(res,404,{error:'Not found'});
 res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':['/index.html','/app.js','/styles.css'].includes(route)?'no-cache':'public, max-age=3600',...(url.pathname==='/caninecontrollers'?{'X-Robots-Tag':'noindex, nofollow'}:{})});
 if(req.method==='HEAD')return res.end();fs.createReadStream(file).pipe(res);
}
export const server=http.createServer(async(req,res)=>{
 securityHeaders(res);
 try{
  const url=new URL(req.url,'http://localhost');const cookies=parseCookies(req);const auth=getAuth(req,cookies);
  if(url.pathname.startsWith('/api/')){
   if(req.method==='OPTIONS'){res.writeHead(405);return res.end();}
   if(!['GET','HEAD'].includes(req.method))guardCsrf(req,res,auth,cookies);
   return await api(req,res,url,auth,cookies);
  }
  const media=url.pathname.match(/^\/media\/([a-f0-9-]{36})$/);
  if(media&&(req.method==='GET'||req.method==='HEAD')){const r=one('SELECT content_type,bytes FROM product_images WHERE id=?',media[1]);if(!r){res.writeHead(404);return res.end();}
   res.writeHead(200,{'Content-Type':r.content_type,'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"});return res.end(req.method==='HEAD'?undefined:r.bytes);}
  return serveStatic(req,res,url);
 }catch(error){const status=error.status||500;if(status>=500)console.error('Request error',error);if(!res.headersSent)return json(res,status,{error:error.status?error.message:'Unexpected server error.'});res.end();}
});
if(process.env.NODE_ENV!=='test')server.listen(port,()=>console.log(`Pet Paradise running at ${APP_ORIGIN} (port ${port})`));
export {db};
