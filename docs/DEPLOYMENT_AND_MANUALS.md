# KRR GLOBAL — Documentation, Multi-Host Deployment, Backup & Rollback Manual

## 1. Mandatory Payment & Verification Policy
1. Schools configure their official **MTN Mobile Money** and/or **Orange Money** receiving accounts in **School Settings -> Mobile Money**.
2. Parents view only **Active** receiving accounts, independently transfer funds from their MoMo/OM wallet, and upload transaction proof (JPG/JPEG/PNG/PDF).
3. Every submission enters `PENDING_ADMINISTRATOR_VERIFICATION`. Balances and confirmed revenue never change from unverified submissions.
4. Only an authorized **Bursar, Accountant, Principal, School Owner, or Super Admin** can click **Confirm Payment**.
5. Confirmation executes atomically: duplicate transaction reference check, ledger credit, installment allocation, immediate A4 PDF receipt + QR code generation, and Email/WhatsApp dispatch.

## 2. Database Preservation & Non-Destructive Migrations
- **Node.js / SQLite runtime**: Uses `data/krr_global.db` (WAL mode, foreign keys enforced) with non-destructive `schema_migrations` version tracking in `server/db.ts`. Never delete, truncate, or replace `data/krr_global.db` in production.
- **PHP 8.2+ PDO (MySQL/MariaDB & PostgreSQL)**:
  1. Initial install only: import `php-core/database/schema_mysql.sql` (MySQL 8+/MariaDB 10.6+) or `php-core/database/schema_postgres.sql` (PostgreSQL 15+).
  2. Existing installations: apply migrations in `php-core/database/migrations/` in numeric order (`001_baseline_schema_marker.sql`, then `002_expanded_academics_fees_branding_scanner_mysql.sql` or `_postgres.sql`). All migrations use `CREATE TABLE IF NOT EXISTS` and non-destructive inserts.

## 3. Pre-Migration Backup & Rollback Procedures
### Backup before any deployment or migration
- **Node.js / SQLite**: Run `npm run backup` (executes `scripts/backup_sqlite.mjs`). This creates a verified online SQLite snapshot (`PRAGMA integrity_check = ok`) plus a copy of `private_storage/` in `backups/krr-backup-<timestamp>/`.
- **MySQL / MariaDB**: `mysqldump --single-transaction --routines --triggers -u "$DB_USERNAME" -p "$DB_DATABASE" > backup_$(date +%F_%H%M).sql` and archive `private_storage/`.
- **PostgreSQL**: `pg_dump -Fc -U "$DB_USERNAME" "$DB_DATABASE" > backup_$(date +%F_%H%M).dump` and archive `private_storage/`.

### Rollback procedure
1. Stop incoming writes / put maintenance page up if needed.
2. Check out the previous known-good Git tag/commit (`git checkout <previous-tag>`) and reinstall dependencies (`npm ci` / `composer install --no-dev`).
3. Only if a schema change caused an issue, restore the pre-migration snapshot from `backups/krr-backup-<timestamp>/krr_global.db` (Node/SQLite) or restore the `mysqldump` / `pg_restore` archive onto staging first, verify row counts, then swap into production. Never drop live tables blindly.
4. Verify `/api/health` returns `{"ok":true,"database":"OPERATIONAL"}`.

## 4. Multi-Host Deployment Targets (All 7 Platforms)
1. **InfinityFree (Shared PHP/MySQL)**:
   - Upload `php-core/public/*` into `htdocs/`, and place `src/`, `database/`, `private_storage/`, and `.env` outside public webroot or protected by `.htaccess` deny rules (`deploy/cpanel/.htaccess`).
   - Run `php-core/database/schema_mysql.sql` + `migrations/002_..._mysql.sql` via phpMyAdmin.
   - Visit `/install.php` to verify live PHP 8.2+, PDO MySQL, and `private_storage` permissions, then delete or password-protect `install.php` in production.
   - Configure an external scheduler (e.g. cron-job.org) to `POST /api/cron/reminders` with `Authorization: Bearer <CRON_SECRET>`.
2. **cPanel Shared Hosting**:
   - Configure `.env` with `DB_CONNECTION=mysql` and credentials (never commit `.env`), deploy `deploy/cpanel/.htaccess`, run `composer install --no-dev --optimize-autoloader` inside `php-core/`, and schedule cPanel Cron (`*/5 * * * * php /home/<user>/php-core/public/cron_reminders.php`).
3. **Generic PHP 8.2+ Hosting**:
   - Supports Composer PSR-4 (`php-core/composer.json`) and fallback autoloader in `php-core/public/index.php` with PDO MySQL/MariaDB or PostgreSQL.
4. **Linux VPS (Nginx + PHP-FPM or Node.js)**:
   - Use `deploy/vps/nginx.conf` (blocks `/private_storage`, `/src`, `/config`, `/database`, `/vendor` with 403, enforces HTTPS, routes clean URLs to `index.php` or proxies to Node on port 3000) and systemd/cron for `cron_reminders.php`.
5. **GitHub Source Management**:
   - `.gitignore` excludes `.env*` (except `.env.example`), `data/*.db*`, `private_storage/*`, `backups/`, and `php-core/vendor/`. CI workflow `.github/workflows/ci.yml` runs TypeScript lint, Vite build, and PHP 8.2 syntax lint.
6. **Netlify Static Frontend + External PHP API**:
   - Ordinary Netlify static hosting does **not** execute PHP natively. Deploy built `dist/` (`npm run build`) to Netlify using `deploy/netlify/netlify.toml` (update `YOUR_EXTERNAL_PHP_BACKEND_DOMAIN` or set `VITE_API_BASE_URL` at build time and add your Netlify origin to `CORS_ALLOWED_ORIGINS` on the PHP/Node API).
7. **Vercel Frontend + External PHP API**:
   - Ordinary Vercel static deployments do **not** run conventional stateful PHP backends natively. Deploy `dist/` using `deploy/vercel/vercel.json` pointing `/api/*` to your external PHP host (or set `VITE_API_BASE_URL` + `CORS_ALLOWED_ORIGINS`).
8. **WordPress Integration**:
   - Install `php-core/wordpress-plugin/krr-global-school/krr-global-school.php`, configure backend URL and school slug, and embed `[krr_parent_portal]` / `[krr_receipt_verify]`.
