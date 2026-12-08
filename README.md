# Pet Paradise v2.7 — easier shopping, separate sign-ups, pay-at-checkout

> **Going live?** Read `deploy/DEPLOY.md` (about 30 minutes). Copy `.env.production.example` to `.env`, run `npm run preflight` until it says *Ready to host*, then `docker compose up -d --build`.


## What changed in v2.7
- **Basket pop-up:** pressing *Add to basket* opens the basket panel straight away, so customers never have to hunt for the basket icon.
- **Sign-up first:** a visitor who is not signed in and presses *Add to basket* goes immediately to the sign-up page. The basket is kept and pops up again after they sign in.
- **Two separate sign-up pages:** `/signup` (customer) and `/signup/supplier` (company + application, needs admin approval). There is no admin sign-up page: the admin is created once from the server command line (`npm run bootstrap:admin`) and signs in at the staff address with a 6-digit authenticator code.
- **Staff addresses:** admins sign in at `/caninecontrollers` (private, not linked on the site, needs password + authenticator code). Suppliers sign in at `/signin/supplier`. Approved suppliers go to `/supplier`. Applicants awaiting review go to `/suppliers`. The old `/dashboard` page address no longer exists.
- **Pay and send the screenshot while ordering:** checkout shows your bank / Telebirr details and the amount to transfer; the customer attaches the screenshot and places the order. The admin checks the transfer in the real account and presses **Verify payment** in *Dashboard → Orders*; that approves the order for preparation. A rejected receipt can be resubmitted from *My orders*.
- **Delivery address with a map and names:** customers drop a pin on an OpenStreetMap map (or use their current location), name the address (Home, Office…) and tick *Save for next time*. Saved addresses appear as one-tap choices at checkout and can be managed in *My account → My addresses*. The server converts the pin into a road-distance estimate from the shop (`SHOP_LAT` / `SHOP_LNG`, delivery limit 30 km). Admins see an *Open pin* link on each order.

## New settings
`SHOP_LAT`, `SHOP_LNG`. See `.env.example`.

## Things to know
- The map uses Leaflet from cdnjs and OpenStreetMap tiles, so customers' browsers need internet. OpenStreetMap's public tile server is meant for light use; at higher traffic switch to a tile provider. If the map cannot load, customers can still type the address and an approximate distance.
- The delivery fee is now an estimate that the customer pays up front; the admin verifies the transferred amount against the order total shown in the dashboard.
- Existing databases upgrade automatically (new `addresses` table and three order columns).


- **Forgot the admin password?** Run `npm run reset:admin` on the server (see `deploy/DEPLOY.md`).

---


## What changed
- Compact, brighter homepage with real dog/cat photos and a combined dog-house-first catalogue. Main navigation unchanged.
- Coming soon cards with photos for pet accessories, grooming and veterinary services. These are informational only.
- Smaller Nunito Sans font, responsive layouts and products closer to the first screen. Photos are remotely loaded from Unsplash and require an internet connection.
- **Supplier applications:** verified customer accounts can apply at `/suppliers` (linked from the footer). Admins review and approve/decline applications in the **Suppliers** dashboard tab. Verify the business independently before approval.
- **Supplier access is stock-only:** approved suppliers can mark only their assigned products in/out of stock. They cannot create products, change prices or stock counts, see customer orders/addresses/payment information, review receipts or access financial administration. The server enforces these limits.
- **Supplier payouts are manual:** Pet Paradise receives customer payments; admins pay suppliers externally under separately agreed terms. Admins can record an external payout (with transfer reference) for completed, verified, non-demo orders. The website does not execute supplier transfers. There is no automatic commission or supplier-cost calculation.

## Supplier workflow
1. Company registers as a customer, verifies email, then applies at `/suppliers`.
2. Admin validates the company and reviews **Dashboard > Suppliers**. Approval grants a restricted supplier account; the company signs in again.
3. Admin creates or edits product listings, sets prices and inventory, assigns the approved supplier in **Dashboard > Products**, and publishes the item.
4. Supplier signs in and opens **Dashboard > Your products**; they may pause/unpause only their assigned products. Paused products cannot be purchased, and zero physical inventory can be unpaused only after admin replenishes it.
5. Pet Paradise confirms orders, verifies customer payments and arranges fulfilment; it pays suppliers separately, then optionally records a payout in **Dashboard > Supplier payouts**. Supplier price/cost arrangements are agreed offline.

## Run locally
Install Node.js 22.13+ (24 LTS recommended), extract into a new directory, and run `START-WINDOWS.bat` or `node server/index.mjs`. Run `npm.cmd test` on Windows.

## Important
Preserve and back up your existing `.env` and `data/` folder before switching from earlier versions. New SQLite tables and the `supplier_paused` field are added automatically. **Do not rename or overwrite your live SQLite database.** The downloaded archive contains no production customer data or secrets. Change the APP_SECRET that was exposed in chat before public deployment, but understand that rotating it will invalidate existing sessions and encrypted MFA credentials. Configure HTTPS, verified email, bank/Telebirr details, backups and business compliance before launch. Demo products are not real stock.

## Existing customer-facing features (retained from v2.5)


## What customers see

- **Unified homepage:** One **All products** grid with dog houses first, followed by cat houses and pet food. No separate product sections or horizontal carousels on the homepage. Simple shopping instructions help first-time customers, with no extra product sections or decorative illustrations. The top category navigation is unchanged.
- **Available product types:** dog houses, cat houses, dog food, and cat food. Other retail categories, adoption, and pet-care services are shown as **Coming soon**. Future product types are blocked in the backend order and delivery-estimate APIs, not just hidden visually.
- **Better shopping cards:** the first click changes **Add to basket** to a visible **✓ 1 in basket** badge **on the product photo** and quantity minus/plus controls underneath. The quantity updates without scrolling or opening the basket and is retained in local storage. The basket icon still shows the overall quantity.
- **Dedicated `/signup` page:** name, email, password, password confirmation, and existing email-verification flow. A separate login option remains.
- **Manual transfer workflow:** customers submit an order first. After an administrator confirms availability **and the final delivery fee**, the customer sees configured bank and/or Telebirr account details in **My Account → My Orders**, transfers money themselves, and uploads a PNG/JPEG/WebP screenshot up to **2 MB**. A staff member must verify the transfer directly in the receiving account. A screenshot is not automatically considered payment.

## Run it locally (Windows)

1. Install Node.js 22.13+ (24 LTS recommended).
2. Extract the project into a normal directory and double-click `START-WINDOWS.bat`. It creates a local `.env` with a newly generated random `APP_SECRET` if one doesn't exist.
3. Browse `http://localhost:4000`, `http://localhost:4000/signup`, and the product pages.
4. To run tests, open a terminal in the project folder and use `npm.cmd test` and `npm.cmd run check`.

No npm installation step is needed; the application uses only built-in Node.js modules. On macOS/Linux, copy `.env.example` to `.env`, generate and set a strong `APP_SECRET`, set the Resend credentials to exercise registration, then run `node server/index.mjs`.

## Configure bank and Telebirr receiving accounts

Open your **private** `.env` file (not `.env.example`) and enter the real receiving details, for example:

```env
PAYMENT_BANK_NAME=Your bank name
PAYMENT_BANK_ACCOUNT=Your receiving account number
PAYMENT_ACCOUNT_HOLDER=Account holder as registered at bank
PAYMENT_TELEBIRR_NUMBER=Your verified Telebirr receiving number
PAYMENT_TELEBIRR_HOLDER=Telebirr account holder name
```

You can configure the full bank trio, the full Telebirr pair, or both. Empty, incomplete payment details are **not** displayed; the payment action remains unavailable. The code contains **no real account numbers**. Check that names and account details belong to the intended business before sharing publicly.

**Customer payment sequence**

1. Checkout shows the current product total and delivery fee after the customer selects a delivery location.
2. The customer transfers the displayed total to the configured bank or Telebirr account and places the order with a payment screenshot.
3. In **Dashboard → Orders**, check the transfer in the receiving account and verify or reject the receipt. Customers can upload a replacement receipt for a rejected payment.

Payment screenshots are stored privately **inside the SQLite database** and served only to the relevant customer or an admin, using authenticated download endpoints and no-store headers. The database and backups contain personal and financial records and must be securely protected and retained only as needed.

### Before going live

- Production requires a public **HTTPS** `APP_ORIGIN`, Node-capable hosting with **persistent disk**, a strong `APP_SECRET`, verified transactional email (`RESEND_API_KEY`, `FROM_EMAIL`), receiving payment-account details and a secure backup strategy.
- Do **not** upload your existing `.env`, actual SQLite data, screenshots, admin credentials, authentication codes or secrets to public hosting or repositories. This archive contains none of them.
- Replace demo products/prices/photos with verified real products. Verify the delivery-charge formula and service zones, data-protection and consumer-law obligations, cancellations/refunds, customer service procedures and account ownership.
- **Never assume a screenshot proves payment.** Check funds on the actual payment system before verifying a receipt. Handle refunds and payment discrepancies outside the application, with a recorded human process.
- Perform production penetration testing, reliability and accessibility checks before real orders.

## Upgrade an older installation without losing orders

1. Stop the previous server.
2. Make a safe, consistent backup of your existing `.env` and **entire `data/` directory**. Use `node server/backup.mjs` where appropriate or a reliable SQLite online backup. Include payment proofs and associated WAL/SHM files as necessary.
3. Extract this release into a **new folder**.
4. Copy your existing `.env` and `data/` to the new folder **while both servers are stopped**. Add the new `PAYMENT_*` variables to your existing `.env`, but do not replace your existing `APP_SECRET` or database path if you want to retain existing logins/MFA.
5. Run the tests and start the new server. Schema changes are additive; **test database migration on a copy first**.

`DB_FILE` still defaults to `./data/canine-paradise.sqlite` for compatibility with older installations. It is an internal filename; the public brand is now **Pet Paradise**.

## Project layout

- `public/index.html`, `public/styles.css`, `public/app.js` — pages, product cards, basket, signup and payment UI
- `server/index.mjs` — API, access controls, checkout, manual-payment upload/review
- `server/db.mjs` — persistent SQLite schema, migrations and demo catalogue
- `server/security.mjs` — password, session and MFA helpers
- `server/bootstrap-admin.mjs` — initial admin account and authenticator setup
- `tests/*.test.mjs` — integration and client rendering tests
- `.env.example` — settings template without live credentials

**Note:** No native Android/iOS application is included. This is a mobile-responsive web application; consider a PWA or native app after the initial pilot has validated demand.

## Pet category cutouts

The five default pet cutouts are original, AI-generated photographic-style assets packaged with the site. To use your own photos, upload transparent PNG or WebP cutouts from **Dashboard → Website content → Images and logo**. The uploader preserves transparency so the pet can extend above the tile.
#   P E T - P A R A D I S E  
 