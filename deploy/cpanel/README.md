# KRR GLOBAL — Universal cPanel & Registrar Hosting Deployment Guide

Works across **Namecheap, GoDaddy, Bluehost, Hostinger, SiteGround, HostGator, A2 Hosting, InMotion, DreamHost, Ionos, OVH, DirectAdmin, and Plesk** hosting accounts.

Generate ready-to-upload bundles first:
```bash
npm run package:deployments
```

---

## Mode A: Shared cPanel / Any Registrar (PHP 8.2+ & MySQL/MariaDB) — Recommended for Standard Plans

### 1. Create MySQL Database & User
1. Open cPanel -> **MySQL Database Wizard** (or **Manage My Databases**).
2. Create a database (e.g. `cpaneluser_krrglobal`) and user, then assign **ALL PRIVILEGES**.
3. Open **phpMyAdmin**, select the new database, and import these files **in exact order**:
   1. `php-core/database/schema_mysql.sql`
   2. `php-core/database/migrations/002_expanded_academics_fees_branding_scanner_mysql.sql`
   3. `php-core/database/migrations/003_operations_hr_portal_resources_mysql.sql`
   4. `php-core/database/migrations/004_saas_subscriptions_onboarding_mysql.sql`
   5. `php-core/database/migrations/005_teacher_management_assessments_mysql.sql`

### 2. Upload Files
From `deploy_packages/cpanel-php-bundle/`:
- **Standard cPanel layout (when parent folder `/home/<user>/` is accessible):**
  - Upload `krr_core/` to `/home/<user>/krr_core/` (outside `public_html/`).
  - Upload the contents of `public_html/` into `/home/<user>/public_html/` (ensure hidden file `.htaccess` is visible & uploaded).
- **Restricted registrar layout (`open_basedir` locked to `public_html/`):**
  - Upload `krr_core/` directly inside `public_html/krr_core/` (`index.php` auto-detects both locations, and `.htaccess` denies HTTP access to `krr_core/`).

### 3. Enable PHP 8.2+ Extensions & `.env`
1. In cPanel -> **Select PHP Version** (or **MultiPHP Manager**), select **PHP 8.2 or 8.3** and ensure `pdo`, `pdo_mysql`, `mbstring`, `openssl`, `fileinfo`, and `json` are checked.
2. Copy `.env.example` to `.env` inside `krr_core/` and set `DB_CONNECTION=mysql`, `DB_HOST=localhost` (or registrar DB host), `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `APP_URL`, and `CORS_ALLOWED_ORIGINS` (if connecting Netlify/Vercel/WordPress).
3. Ensure AutoSSL / Let's Encrypt SSL is active for your domain or subdomain.

### 4. Verify & Lock Installer
1. Visit `https://yourdomain.com/install.php` and verify PHP extensions, `private_storage/` permissions, and database table readiness (`001–005`).
2. Click **Lock Production Installer** (or delete `install.php`).
3. Confirm `https://yourdomain.com/api/health` returns `{"ok":true,...}`.

### 5. Configure cPanel Cron Job (Payment Reminders)
In cPanel -> **Cron Jobs**, add every 5 minutes:
```bash
*/5 * * * * php /home/<cpanel_user>/public_html/cron_reminders.php >/dev/null 2>&1
```

---

## Mode B: Registrar cPanel with Node.js Selector / Phusion Passenger
Supported by **Namecheap (Stellar Plus/Business), Hostinger Business/Cloud, A2 Hosting, SiteGround, and cPanel with CloudLinux Node.js Selector**:
1. Upload the Node.js application source (`server.ts`, `server/`, `src/`, `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `metadata.json`, `.env.example`) into `/home/<user>/krr-global-app/`.
2. In cPanel -> **Setup Node.js App**:
   - **Node.js version:** `22.x`
   - **Application mode:** `Production`
   - **Application root:** `krr-global-app`
   - **Application startup file:** `node_modules/.bin/tsx` (with argument `server.ts`, or run `npm start`)
3. Run `npm ci && npm run build` via cPanel **Run NPM Install** / Terminal.
4. Set environment variables (`NODE_ENV=production`, `APP_URL`, `GEMINI_API_KEY`, `SMTP_*`, `CORS_ALLOWED_ORIGINS`) in the Node.js App UI or `.env`.
5. Schedule a daily SQLite backup cron:
   ```bash
   0 2 * * * cd /home/<user>/krr-global-app && npm run backup >/dev/null 2>&1
   ```
