# KRR GLOBAL — InfinityFree Hosting Deployment Guide

InfinityFree runs PHP 8.2+ and MySQL/MariaDB under shared `open_basedir` restrictions where uploads must reside inside `htdocs/` (no SSH or system CLI cron).

## Step 1: Generate the Self-Contained Bundle
Run locally:
```bash
npm run package:deployments
```
This builds `deploy_packages/infinityfree-htdocs/`, placing all core files cleanly inside `htdocs/krr_core/` and blocking all direct HTTP access via `.htaccess`.

## Step 2: Import MySQL Database in VistaPanel -> phpMyAdmin
Import these SQL files **in order** (non-destructive):
1. `php-core/database/schema_mysql.sql`
2. `php-core/database/migrations/002_expanded_academics_fees_branding_scanner_mysql.sql`
3. `php-core/database/migrations/003_operations_hr_portal_resources_mysql.sql`
4. `php-core/database/migrations/004_saas_subscriptions_onboarding_mysql.sql`
5. `php-core/database/migrations/005_teacher_management_assessments_mysql.sql`

## Step 3: Upload Files & Configure `.env`
1. Upload the entire contents of `deploy_packages/infinityfree-htdocs/` into your domain's `htdocs/` folder via File Manager or FTP (FileZilla).
2. Inside `htdocs/krr_core/`, copy `.env.example` to `.env` and fill in your InfinityFree MySQL host (e.g. `sqlXXX.infinityfree.com`), database name (`if0_XXXX_krr`), username, password, `APP_URL`, and a strong random `CRON_SECRET`.
3. Visit `https://your-domain/install.php` to verify live PHP 8.2+, PDO MySQL, `private_storage/` writability, and table readiness (`001–005`), then click **Lock Production Installer** (or delete `install.php`).
4. Verify `https://your-domain/api/health` returns `{"ok":true,...}`.

## Step 4: Configure Automated Reminders (External Cron)
Because InfinityFree restricts CLI cron:
1. Create a free cron job on [cron-job.org](https://cron-job.org) (every 15 minutes).
2. Target URL: `https://your-domain/api/cron/reminders` (HTTP `POST`).
3. Header: `Authorization: Bearer <YOUR_CRON_SECRET>`.
