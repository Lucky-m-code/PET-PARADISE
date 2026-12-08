# Deploy Pet Paradise

You need: a small Linux server (VPS, Ubuntu 22.04/24.04, 1 GB RAM is enough) with a public IP, a domain name, and a Resend account.

## 1. Point your domain at the server
At your domain provider add an **A record**: `shop` (or `@`) → your server's IP address. Wait a few minutes.

## 2. Install Docker on the server
```
curl -fsSL https://get.docker.com | sh
```

## 3. Upload the project
Unzip it into a folder, for example `/opt/pet-paradise`, then:
```
cd /opt/pet-paradise
cp .env.production.example .env
nano .env            # fill in every line (see the comments inside)
mkdir -p data backups && sudo chown -R 1000:1000 data backups
```
Generate `APP_SECRET` with `openssl rand -hex 48`. Keep the same value across restarts and upgrades. Protect the environment file with `chmod 600 .env`.

**Email:** Verify a sending domain in Resend using the DNS records shown in your Resend dashboard. Set `RESEND_API_KEY` to a sending key for that domain and `FROM_EMAIL` to a sender on that domain, such as `"Pet Paradise <orders@yourdomain.com>"`. Verification and reset links use the public `APP_ORIGIN`. The server needs outbound HTTPS access to `api.resend.com`.

## 4. Check, then start
```
docker compose build app
docker compose run --rm --no-deps app node server/preflight.mjs
docker compose up -d --build
```
Preflight validates the local settings. Check the site over HTTPS once Caddy is running, then verify email delivery using the steps below. HTTPS is set up automatically by Caddy once the domain points at the server (ports 80 and 443 must be open in the firewall).

## 5. Create the admin (from the server, never from the website)
Create the administrator from the server. Replace the example email and enter a password of at least 12 characters when prompted.

```bash
read -rsp 'Admin password: ' pet_admin_password; echo
printf '%s\n' "$pet_admin_password" | docker compose exec -T -e ADMIN_EMAIL=you@yourdomain.com -e ADMIN_NAME='Your Name' app sh -c 'IFS= read -r ADMIN_PASSWORD; export ADMIN_PASSWORD; exec node server/bootstrap-admin.mjs'
unset pet_admin_password
```
It prints an **authenticator key**. Add it to an authenticator app (Enter a setup key) and **save the key somewhere safe**. Then open `https://your-domain/caninecontrollers` (the private staff address, not linked anywhere on the site) and enter your email, password and the 6-digit code. You will land in the admin dashboard. Admins cannot use the normal Sign in button.
Repeat the server command with a different email to create another administrator.

## 6. Add your products
Open **Dashboard → Products**. Use **New product** for a new listing or **Edit listing** to change an existing title, description or photo. Upload photos of the actual products. If upgrading a sample listing, confirm the stock and price, upload its photo and select **Convert to a live listing** after reviewing its details.

Open **Dashboard → Website content** to edit the storefront announcement, notes, headings and page photos. You can restore default content from the same panel. Uploaded images are stored with the SQLite database and are included in its backup.

## 7. Verify email, supplier access and checkout

1. Open the site over HTTPS. Register with an inbox you control and use the verification link. Confirm that the link opens your public domain. Request a password reset and verify that email in the same inbox.
2. Register a separate supplier account. Verify its email and sign in at `/signin/supplier`. The application page should show the review status. Approve the application in the staff dashboard and sign in again to confirm the stock page opens.
3. Confirm the bank or Telebirr account, delivery location and total in checkout. For a real test order, make a small transfer, upload the receipt, and verify the transfer against the receiving account in **Dashboard → Orders**.
4. If mail fails, review **Resend → Logs** and `docker compose logs app`. Check that the key is enabled for sending and the sender domain is verified.

## 8. Backups (do not skip)
```
crontab -e
0 2 * * * /opt/pet-paradise/deploy/backup.sh
```
Also copy `backups/` to another place regularly. Payment screenshots live inside the database.

## Everyday commands
- See logs: `docker compose logs -f app`
- Update after changing files: `docker compose up -d --build`
- Restart: `docker compose restart app`

## Without Docker
Install Node 22.13+, copy `.env`, run `npm run preflight` then `npm start` (or use `deploy/pet-paradise.service` with systemd), and put Caddy or nginx in front for HTTPS. Set `TRUSTED_PROXY_IPS=127.0.0.1` in that case.

## Forgot the admin password (or lost the authenticator)
Run from the server with the existing administrator’s email.

```bash
read -rsp 'New admin password: ' pet_admin_password; echo
printf '%s\n' "$pet_admin_password" | docker compose exec -T -e ADMIN_EMAIL=you@yourdomain.com app sh -c 'IFS= read -r ADMIN_PASSWORD; export ADMIN_PASSWORD; exec node server/reset-admin.mjs'
unset pet_admin_password
```
Without Docker: put `ADMIN_EMAIL` and a NEW `ADMIN_PASSWORD` in `.env`, run `npm run reset:admin`, then delete `ADMIN_PASSWORD` from `.env`.
It sets the new password, creates a **new authenticator key** (add it to your phone app and delete the old entry) and signs the admin out everywhere. Always keep the same `APP_SECRET` in `.env`: if it changes, stored authenticator keys can no longer be read and the admin must be reset again.
