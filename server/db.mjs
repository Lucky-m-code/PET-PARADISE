import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {id} from './security.mjs';
const dbPath=path.resolve(process.env.DB_FILE||'./data/canine-paradise.sqlite');
fs.mkdirSync(path.dirname(dbPath),{recursive:true});
export const db=new DatabaseSync(dbPath);
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;`);
const usersSchema=`(id TEXT PRIMARY KEY,full_name TEXT NOT NULL,email TEXT NOT NULL,password_hash TEXT NOT NULL,phone TEXT DEFAULT '',role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer','partner','admin')),otp_secret TEXT DEFAULT '',pending_otp TEXT DEFAULT '',disabled INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,email_verified INTEGER NOT NULL DEFAULT 1,account_type TEXT NOT NULL DEFAULT 'customer' CHECK(account_type IN ('customer','supplier','admin')),UNIQUE(email,account_type))`;
db.exec(`
CREATE TABLE IF NOT EXISTS users ${usersSchema};
CREATE TABLE IF NOT EXISTS site_content(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN ('Food','Accessories','Dog Houses','Care')),price INTEGER NOT NULL CHECK(price>=0),stock INTEGER NOT NULL CHECK(stock>=0),image_url TEXT DEFAULT '',owner_id TEXT REFERENCES users(id),approved INTEGER DEFAULT 0,active INTEGER DEFAULT 1,is_demo INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES users(id),subtotal INTEGER NOT NULL,delivery_fee INTEGER NOT NULL DEFAULT 0,address TEXT NOT NULL,phone TEXT NOT NULL,notes TEXT DEFAULT '',payment_method TEXT NOT NULL DEFAULT 'pay_on_delivery',status TEXT NOT NULL DEFAULT 'pending',is_demo INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS order_items(id TEXT PRIMARY KEY,order_id TEXT NOT NULL REFERENCES orders(id),product_id TEXT NOT NULL REFERENCES products(id),supplier_id TEXT REFERENCES users(id),title TEXT NOT NULL,quantity INTEGER NOT NULL,unit_price INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE TABLE IF NOT EXISTS house_quotes(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES users(id),dog_size TEXT NOT NULL,dimensions TEXT DEFAULT '',phone TEXT NOT NULL,details TEXT DEFAULT '',status TEXT NOT NULL DEFAULT 'requested',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS services(id TEXT PRIMARY KEY,title TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN ('Veterinary','Grooming','Training','Boarding','Walking','Pet Sitting','Pet Transport')),description TEXT NOT NULL,provider_id TEXT REFERENCES users(id),approved INTEGER DEFAULT 0,active INTEGER DEFAULT 1,is_demo INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES users(id),service_id TEXT NOT NULL REFERENCES services(id),preferred_date TEXT NOT NULL,details TEXT DEFAULT '',phone TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'requested',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS pets(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,breed TEXT NOT NULL,age TEXT DEFAULT '',created_at TEXT DEFAULT CURRENT_TIMESTAMP);
`);
// Account confirmation / password recovery tokens; only hashes are stored.
if(!db.prepare('PRAGMA table_info(users)').all().some(col=>col.name==='email_verified'))db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1;');
db.exec(`CREATE TABLE IF NOT EXISTS account_tokens(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset')),expires_at INTEGER NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_account_tokens_user ON account_tokens(user_id);
CREATE TABLE IF NOT EXISTS audit_events(id TEXT PRIMARY KEY,actor_id TEXT,action TEXT NOT NULL,target_id TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
if(!db.prepare('PRAGMA table_info(order_items)').all().some(col=>col.name==='fulfillment_status'))db.exec("ALTER TABLE order_items ADD COLUMN fulfillment_status TEXT NOT NULL DEFAULT 'new';");
// Forward-only additive migrations; keep existing customers, sessions and orders.
function addColumn(table, name, definition){
 if(!db.prepare(`PRAGMA table_info(${table})`).all().some(col=>col.name===name))db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
}
db.exec(`CREATE TABLE IF NOT EXISTS product_images(id TEXT PRIMARY KEY,content_type TEXT NOT NULL,bytes BLOB NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
addColumn('orders','address_label',"TEXT NOT NULL DEFAULT ''");
addColumn('orders','delivery_lat','REAL');
addColumn('orders','delivery_lng','REAL');
db.exec(`CREATE TABLE IF NOT EXISTS addresses(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,label TEXT NOT NULL,address TEXT NOT NULL,area TEXT NOT NULL,lat REAL,lng REAL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);`);
addColumn('products','species',"TEXT NOT NULL DEFAULT 'Dogs'");
addColumn('products','subcategory',"TEXT NOT NULL DEFAULT ''");
addColumn('products','sale_price',"INTEGER NOT NULL DEFAULT 0 CHECK(sale_price >= 0)");
addColumn('products','weight_kg','REAL NOT NULL DEFAULT 1');
addColumn('products','size_class',"TEXT NOT NULL DEFAULT 'small'");
addColumn('products','fulfillment_mode',"TEXT NOT NULL DEFAULT 'stocked'");
// A supplier may pause a listing, but cannot change its catalogue price or physical stock count.
addColumn('products','supplier_paused',"INTEGER NOT NULL DEFAULT 0 CHECK(supplier_paused IN (0,1))");
db.exec(`CREATE TABLE IF NOT EXISTS supplier_applications (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
 company_name TEXT NOT NULL, contact_name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
 products_summary TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_supplier_applications_status ON supplier_applications(status);
CREATE TABLE IF NOT EXISTS supplier_payouts (
 id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), supplier_id TEXT NOT NULL REFERENCES users(id),
 amount_etb INTEGER NOT NULL CHECK(amount_etb>0), transfer_reference TEXT NOT NULL,
 note TEXT NOT NULL DEFAULT '', recorded_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(order_id,supplier_id)
);`);
addColumn('pets','species',"TEXT NOT NULL DEFAULT 'Dogs'");
addColumn('pets','notes',"TEXT NOT NULL DEFAULT ''");
addColumn('pets','reminder_date',"TEXT NOT NULL DEFAULT ''");
addColumn('services','species',"TEXT NOT NULL DEFAULT 'Dogs'");
addColumn('services','area',"TEXT NOT NULL DEFAULT 'Addis Ababa'");
addColumn('orders','delivery_distance_km','REAL NOT NULL DEFAULT 0');
addColumn('orders','delivery_vehicle',"TEXT NOT NULL DEFAULT 'unassigned'");
addColumn('orders','delivery_slot',"TEXT NOT NULL DEFAULT 'scheduled'");
addColumn('orders','delivery_zone',"TEXT NOT NULL DEFAULT ''");
addColumn('orders','delivery_status',"TEXT NOT NULL DEFAULT 'awaiting_dispatch'");
addColumn('orders','assigned_rider',"TEXT NOT NULL DEFAULT ''");
addColumn('orders','payment_status',"TEXT NOT NULL DEFAULT 'not_required'");
db.exec(`CREATE TABLE IF NOT EXISTS payment_proofs(order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,content_type TEXT NOT NULL,image_bytes BLOB NOT NULL,uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
// Adoption interest is a private request only. There are no unverified adoption listings.
db.exec(`CREATE TABLE IF NOT EXISTS adoption_interests(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,species TEXT NOT NULL,notes TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'received',created_at TEXT DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_adoption_interests_user ON adoption_interests(user_id);`);
// Older projects had a four-category CHECK constraint. Rebuild this table
// without losing booked appointments or provider ownership.
const servicesSQL=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='services'").get()?.sql||'';
if(!servicesSQL.includes('Pet Transport')){
 db.exec(`PRAGMA foreign_keys=OFF;
 BEGIN IMMEDIATE;
 CREATE TABLE services_upgrade (id TEXT PRIMARY KEY,title TEXT NOT NULL,category TEXT NOT NULL CHECK(category IN ('Veterinary','Grooming','Training','Boarding','Walking','Pet Sitting','Pet Transport')),description TEXT NOT NULL,provider_id TEXT REFERENCES users(id),approved INTEGER DEFAULT 0,active INTEGER DEFAULT 1,is_demo INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP,species TEXT NOT NULL DEFAULT 'Dogs',area TEXT NOT NULL DEFAULT 'Addis Ababa');
 INSERT INTO services_upgrade SELECT id,title,category,description,provider_id,approved,active,is_demo,created_at,species,area FROM services;
 DROP TABLE services;
 ALTER TABLE services_upgrade RENAME TO services;
 COMMIT;
 PRAGMA foreign_keys=ON;`);
}
// Preserve user IDs so sessions, orders, supplier applications and other references survive the upgrade.
if(!db.prepare('PRAGMA table_info(users)').all().some(column=>column.name==='account_type')){
 db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;');
 try{
  if(!db.prepare('PRAGMA table_info(users)').all().some(column=>column.name==='account_type')){
   db.exec(`
    CREATE TABLE users_upgrade ${usersSchema};
    INSERT INTO users_upgrade(id,full_name,email,password_hash,phone,role,otp_secret,pending_otp,disabled,created_at,email_verified,account_type)
    SELECT id,full_name,email,password_hash,phone,role,otp_secret,pending_otp,disabled,created_at,email_verified,
     CASE WHEN role='admin' THEN 'admin'
          WHEN role='partner' OR EXISTS(SELECT 1 FROM supplier_applications WHERE user_id=users.id) THEN 'supplier'
          ELSE 'customer' END
    FROM users;
    DROP TABLE users;
    ALTER TABLE users_upgrade RENAME TO users;
   `);
   if(db.prepare('PRAGMA foreign_key_check').get())throw Error('Account migration failed the database reference check.');
  }
  db.exec('COMMIT;');
 }catch(error){db.exec('ROLLBACK;');throw error;}
 finally{db.exec('PRAGMA foreign_keys=ON;');}
}
const speciesChoices=['Dogs','Cats','Birds','Fish','Small Pets'];
export const validSpecies = v => speciesChoices.includes(v);
// Demonstration catalogue. Replace and unpublish sample items before a commercial launch.
const count=db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
if(count===0&&process.env.NODE_ENV!=='production'){
 const insert=db.prepare('INSERT INTO products(id,title,description,category,price,stock,image_url,approved,active,is_demo) VALUES(?,?,?,?,?,?,?,1,1,1)');
 const products=[
 ['Signature Wooden Dog House','Handcrafted timber house with raised base and ventilated design. Demo price only.','Dog Houses',12500,8,''],
 ['Classic Timber Kennel','A natural wooden shelter, built to order in your preferred size. Demo price only.','Dog Houses',9800,6,''],
 ['Premium Adult Dog Food','Sample dry-food product. Brand, ingredients and availability must be confirmed.','Food',2800,25,''],
 ['Everyday Dog Food','Sample food listing; no supplier or inventory has been verified.','Food',1700,25,''],
 ['Comfort Walking Harness','Sample adjustable walking harness listing.','Accessories',850,20,''],
 ['Ceramic Feeding Bowl','Sample easy-clean bowl listing.','Accessories',620,18,''],
 ['Soft Rope Toy','Sample enrichment toy listing.','Accessories',390,40,''],
 ['Cushioned Dog Bed','Sample padded indoor sleeping bed listing.','Accessories',2100,12,'']
 ];
 for(const item of products)insert.run(id(),...item);
}
if(process.env.NODE_ENV!=='production'&&db.prepare('SELECT COUNT(*) AS n FROM services').get().n===0){
 const insert=db.prepare('INSERT INTO services(id,title,category,description,approved,active,is_demo) VALUES(?,?,?,?,1,1,1)');
 for(const entry of [
 ['Veterinary appointment enquiry','Veterinary','Request an appointment with a verified clinic once a partner is onboarded.'],
 ['Grooming appointment enquiry','Grooming','Enquire about bathing, brushing and coat-care services.'],
 ['Positive-reinforcement dog training','Training','Request a consultation with an approved trainer.'],
 ['Pet boarding enquiry','Boarding','Request information about verified boarding availability.']
 ])insert.run(id(),...entry);
}
export function tx(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(err){db.exec('ROLLBACK');throw err;}}
export const one=(sql,...args)=>db.prepare(sql).get(...args);
export const all=(sql,...args)=>db.prepare(sql).all(...args);
export const run=(sql,...args)=>db.prepare(sql).run(...args);

// Rich sample catalogue helps demonstrate all-pet navigation without
// suggesting real availability. It is excluded from production.
db.exec('CREATE TABLE IF NOT EXISTS app_metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL)');
if(process.env.NODE_ENV!=='production'&&!one('SELECT 1 FROM app_metadata WHERE key=?','editable_demo_catalogue')){
 tx(()=>{
 if(one('SELECT 1 FROM app_metadata WHERE key=?','editable_demo_catalogue'))return;
 const starterImages={
  'Signature Wooden Dog House':['https://images.unsplash.com/photo-1552053831-71594a27632d?w=900&q=82',18,'made_to_order'],
  'Classic Timber Kennel':['https://images.unsplash.com/photo-1543466835-00a7907e9de1?w=900&q=82',20,'made_to_order'],
  'Premium Adult Dog Food':['https://images.unsplash.com/photo-1589924691995-400dc9ecc119?w=900&q=82',8,'partner'],
  'Everyday Dog Food':['https://images.unsplash.com/photo-1582798358481-d199fb7347bb?w=900&q=82',5,'partner'],
  'Comfort Walking Harness':['https://images.unsplash.com/photo-1600804340584-c7db2eacf0bf?w=900&q=82',0.3,'partner'],
  'Ceramic Feeding Bowl':['https://images.unsplash.com/photo-1601758228041-f3b2795255f1?w=900&q=82',0.8,'partner'],
  'Soft Rope Toy':['https://images.unsplash.com/photo-1535294435445-d7249524ef2e?w=900&q=82',0.2,'partner'],
  'Cushioned Dog Bed':['https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?w=900&q=82',3,'partner']};
 for(const [name,[image,weight,mode]] of Object.entries(starterImages))db.prepare("UPDATE products SET image_url=CASE WHEN image_url='' THEN ? ELSE image_url END, weight_kg=?,size_class=CASE WHEN category='Dog Houses' THEN 'oversized' WHEN title='Cushioned Dog Bed' THEN 'large' WHEN title LIKE '%Food%' THEN 'medium' ELSE 'small' END,fulfillment_mode=? WHERE title=? AND is_demo=1").run(image,weight,mode,name);
 const seeds=[
  ['Indoor Cat Food','Sample balanced dry cat food. Actual brand and ingredients to be confirmed.','Food','Cats',2350,24,3,'https://images.unsplash.com/photo-1573865526739-10659fec78a5?w=900&q=82'],
  ['Cat Scratching Lounge','Sample cat enrichment and scratching furniture.','Accessories','Cats',1450,12,4,'https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=900&q=82'],
  ['Feather Wand Cat Toy','Sample interactive toy for indoor cats.','Accessories','Cats',420,18,0.1,'https://images.unsplash.com/photo-1574158622682-e40e69881006?w=900&q=82'],
  ['Bird Seed Mix','Sample seed mix for companion birds.','Food','Birds',680,20,1,'https://images.unsplash.com/photo-1444464666168-49d633b86797?w=900&q=82'],
  ['Bird Perch Set','Sample natural wood enrichment perches.','Accessories','Birds',720,10,0.8,'https://images.unsplash.com/photo-1472396961693-142e6e269027?w=900&q=82'],
  ['Aquarium Food Flakes','Sample fish feed. Product specifications require verification.','Food','Fish',380,16,0.2,'https://images.unsplash.com/photo-1520639888713-7851133b1ed0?w=900&q=82'],
  ['Small Pet Hay','Sample fibre-rich hay for small pets.','Food','Small Pets',790,15,1.8,'https://images.unsplash.com/photo-1585110396000-c9ffd4e4b308?w=900&q=82']
 ];
 const add=db.prepare("INSERT INTO products(id,title,description,category,price,stock,image_url,approved,active,is_demo,species,weight_kg,size_class,fulfillment_mode) VALUES(?,?,?,?,?,?,?,1,1,1,?,?,'small','partner')");
 for(const [title,desc,cat,species,price,stock,kg,img] of seeds){if(!db.prepare('SELECT 1 FROM products WHERE title=? AND is_demo=1').get(title))add.run(id(),title,desc,cat,price,stock,img,species,kg);}
 // Classify legacy products into shortcut collections without touching their prices or ownership.
 db.prepare("UPDATE products SET subcategory='dog-houses' WHERE is_demo=1 AND category='Dog Houses' AND subcategory=''").run();
 db.prepare("UPDATE products SET subcategory='dog-food' WHERE is_demo=1 AND category='Food' AND species='Dogs' AND subcategory=''").run();
 db.prepare("UPDATE products SET subcategory='cat-food' WHERE is_demo=1 AND category='Food' AND species='Cats' AND subcategory=''").run();
 const quickSamples=[
  ['Reward Bites Dog Treats','Sample crunchy dog treats for training. Ingredients and supplier require verification.','Food','Dogs','dog-treats',420,28,0.4],
  ['Soft Chew Dog Treats','Sample reward snacks for dogs. Check ingredients and suitability before sale.','Food','Dogs','dog-treats',580,22,0.3],
  ['Flea & Tick Inspection Comb','Sample grooming comb for inspection, not a veterinary treatment.','Care','Dogs','dog-flea-tick',360,20,0.2],
  ['Flea & Tick Grooming Brush','Sample grooming brush. Not a pest treatment or substitute for veterinary advice.','Care','Dogs','dog-flea-tick',640,15,0.3]
 ];
 const addShortcut=db.prepare("INSERT INTO products(id,title,description,category,price,stock,image_url,approved,active,is_demo,species,weight_kg,size_class,fulfillment_mode,subcategory) VALUES(?,?,?,?,?,?,?,1,1,1,?,?,'small','partner',?)");
 for(const [title,desc,category,species,subcategory,price,stock,weight] of quickSamples){
  if(!db.prepare('SELECT 1 FROM products WHERE title=? AND is_demo=1').get(title))addShortcut.run(id(),title,desc,category,price,stock,'',species,weight,subcategory);
 }
  // Development-only preview for cat houses; never publish as verified stock.
  if(!db.prepare('SELECT 1 FROM products WHERE title=? AND is_demo=1').get('Cosy Wooden Cat House')){
   db.prepare("INSERT INTO products(id,title,description,category,price,stock,image_url,approved,active,is_demo,species,weight_kg,size_class,fulfillment_mode,subcategory) VALUES(?,?,?,?,?,?,?,1,1,1,?,?,'large','made_to_order',?)").run(id(),'Cosy Wooden Cat House','Sample wooden cat house design. Sizes, prices and availability must be confirmed.','Dog Houses',10500,5,'','Cats',8,'cat-houses');
  }
 // Seed illustrative launch offers once only. After that, admins can edit or remove them.
 if(!db.prepare('SELECT 1 FROM app_metadata WHERE key=?').get('demo_offers_v2_1')){
  const demos=[['Premium Adult Dog Food',2350],['Soft Rope Toy',315],['Ceramic Feeding Bowl',525],['Feather Wand Cat Toy',350],['Indoor Cat Food',2090],['Bird Seed Mix',590],['Aquarium Food Flakes',320]];
  for(const [title,discount] of demos){db.prepare('UPDATE products SET sale_price=? WHERE title=? AND is_demo=1 AND sale_price=0 AND price>?').run(discount,title,discount);}
  db.prepare('INSERT INTO app_metadata(key,value) VALUES(?,?)').run('demo_offers_v2_1','seeded');
 }
 const sampleServices=[
  ['Dog walking enquiry','Walking','Schedule a supervised walking session. Provider availability is not yet confirmed.','Dogs'],
  ['At-home pet sitting enquiry','Pet Sitting','Arrange a sitter for your pet while you are away. Provider verification is pending.','All Pets'],
  ['Pet transport enquiry','Pet Transport','Request suitable transport for a pet. Specialist carriers and safety checks are required.','All Pets'],
  ['Cat veterinary enquiry','Veterinary','Request a consultation for your cat with a licensed veterinary clinic.','Cats']
 ];
 const addService=db.prepare("INSERT INTO services(id,title,category,description,approved,active,is_demo,species) VALUES(?,?,?,?,1,1,1,?)");
 for(const [title,cat,desc,species] of sampleServices){if(!db.prepare('SELECT 1 FROM services WHERE title=? AND is_demo=1').get(title))addService.run(id(),title,cat,desc,species);}
 run('INSERT INTO app_metadata(key,value) VALUES(?,?)','editable_demo_catalogue','seeded');
 });
}
if(!one('SELECT 1 FROM app_metadata WHERE key=?','catalogue_copy_v1'))tx(()=>{
 if(one('SELECT 1 FROM app_metadata WHERE key=?','catalogue_copy_v1'))return;
 const revisions=[
  ['Handcrafted timber house with raised base and ventilated design. Demo price only.','A handcrafted timber dog house with a raised base and a ventilated design.'],
  ['A natural wooden shelter, built to order in your preferred size. Demo price only.','A natural timber kennel made to order. Contact Pet Paradise about sizing for your dog.'],
  ['Sample dry-food product. Brand, ingredients and availability must be confirmed.','Dry food for adult dogs. Ask us for the brand, pack size and ingredient details.'],
  ['Sample food listing; no supplier or inventory has been verified.','An everyday dog food option. Ask us for pack size and feeding information.'],
  ['Sample balanced dry cat food. Actual brand and ingredients to be confirmed.','Dry food for indoor cats. Ask us for the brand, pack size and ingredients.'],
  ['Sample wooden cat house design. Sizes, prices and availability must be confirmed.','A made-to-order wooden hideaway for cats. Contact us to discuss size and availability.']
 ];
 for(const [oldText,newText] of revisions)run('UPDATE products SET description=? WHERE is_demo=1 AND description=?',newText,oldText);
 run('INSERT INTO app_metadata(key,value) VALUES(?,?)','catalogue_copy_v1','updated');
});
