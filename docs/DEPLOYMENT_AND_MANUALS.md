# KRR GLOBAL — Documentation, Multi-Host Deployment, Backup & Rollback Manual

## 1. Mandatory Payment & Verification Policy
1. Schools configure their official **MTN Mobile Money** and/or **Orange Money** receiving accounts in **School Settings -> Mobile Money**.
2. Parents view only **Active** receiving accounts, independently transfer funds from their MoMo/OM wallet, and upload transaction proof (JPG/JPEG/PNG/PDF).
3. Every submission enters `PENDING_ADMINISTRATOR_VERIFICATION`. Balances and confirmed revenue never change from unverified submissions.
4. Only an authorized **Bursar, Accountant, Principal, School Owner, or Super Admin** can click **Confirm Payment**.
5. Confirmation executes atomically: duplicate transaction reference check, ledger credit, installment allocation, immediate A4 PDF receipt + QR code generation, and Email/WhatsApp dispatch.

## 2. Database Preservation & Non-Destructive Migrations
- **Node.js / SQLite runtime**: Uses `data/krr_global.db` (WAL mode, foreign keys enforced) with non-destructive `schema_migrations` version tracking (`001`–`005`) in `server/db.ts`. Never delete, truncate, or replace `data/krr_global.db` in production.
- **PHP 8.2+ PDO (MySQL/MariaDB & PostgreSQL)**:
  1. Initial install only: import `php-core/database/schema_mysql.sql` (MySQL 8+/MariaDB 10.6+) or `php-core/database/schema_postgres.sql` (PostgreSQL 15+).
  2. Apply migrations in `php-core/database/migrations/` in exact numeric order (`001_baseline_schema_marker.sql`, `002_...`, `003_...`, `004_...`, `005_teacher_management_assessments_...`). All migrations use `CREATE TABLE IF NOT EXISTS` and non-destructive schema extensions.

## 3. Pre-Migration Backup & Rollback Procedures
### Backup before any deployment or migration
- **Node.js / SQLite**: Run `npm run backup` (executes `scripts/backup_sqlite.mjs`). This creates a verified online SQLite snapshot (`PRAGMA integrity_check = ok`) plus a copy of `private_storage/` in `backups/krr-backup-<timestamp>/`.
- **MySQL / MariaDB**: `mysqldump --single-transaction --routines --triggers -u "$DB_USERNAME" -p "$DB_DATABASE" > backup_$(date +%F_%H%M).sql` and archive `private_storage/`.
- **PostgreSQL**: `pg_dump -Fc -U "$DB_USERNAME" "$DB_DATABASE" > backup_$(date +%F_%H%M).dump` and archive `private_storage/`.

### Rollback procedure
1. Stop incoming writes / enable maintenance mode if needed.
2. Check out the previous known-good Git tag/commit (`git checkout <previous-tag>`) and reinstall dependencies (`npm ci` / `composer install --no-dev`).
3. Restore the pre-migration snapshot from `backups/krr-backup-<timestamp>/krr_global.db` or `mysqldump`/`pg_restore` onto staging first, verify row counts, then promote.
4. Verify `/api/health` returns `{"ok":true,"database":"OPERATIONAL"}`.

## 4. Multi-Host Deployment Packaging (`npm run package:deployments`)
Run `npm run package:deployments` to build `dist/` and assemble clean, zero-secret upload folders inside `deploy_packages/`:
1. **GitHub**: `.gitignore` protects `.env*`, `data/*.db*`, `private_storage/*`, `backups/`, `php-core/vendor/`, and `deploy_packages/`. CI workflow `.github/workflows/ci.yml` runs TypeScript check, Vite build, acceptance tests (`Sections 1–41`), deployment bundler, and PHP 8.2 syntax lint.
2. **Netlify**: Root `netlify.toml` + `deploy/netlify/netlify.toml` configure GitHub auto-deploys (`npm run build` -> `dist/`), immutable asset caching, security headers, `/api/*` external backend proxy, and SPA routing (see `deploy/netlify/README.md`).
3. **InfinityFree**: `deploy_packages/infinityfree-htdocs/` puts `krr_core/` inside `htdocs/` with `deploy/infinityfree/.htaccess` (`open_basedir` safe, proxy-safe SSL, Bearer header passthrough), MySQL 001–005 import, `install.php` lock, and `POST /api/cron/reminders` via `cron-job.org`.
4. **All Registrar cPanels (GoDaddy, Namecheap, Bluehost, Hostinger, SiteGround, HostGator, A2, Ionos, OVH, DirectAdmin, Plesk)**: See `deploy/cpanel/README.md` for both Shared PHP/MySQL (`deploy_packages/cpanel-php-bundle/`) and Node.js App Selector / Passenger setup.
5. **Vercel**: `deploy_packages/vercel-static/` + `deploy/vercel/vercel.json` with SPA fallback and `/api/*` rewrite.
6. **Linux VPS**: `deploy_packages/vps-full/` + `deploy/vps/nginx.conf` (blocks `/private_storage`, `/src`, `/config`, `/database`, `/vendor` with 403).
7. **WordPress**: `deploy_packages/wordpress-plugin/krr-global-school/` (v1.2.0) provides `[krr_parent_portal]`, `[krr_admissions_apply]`, `[krr_school_portal]`, `[krr_receipt_verify]`, and `[krr_report_card_verify]` with inline WP REST verification.
