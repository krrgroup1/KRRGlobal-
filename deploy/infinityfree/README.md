# KRR GLOBAL — InfinityFree Hosting Deployment Guide

InfinityFree provides PHP 8.2+ and MySQL/MariaDB with specific shared-hosting limits:
- No SSH / CLI cron access on free tiers (`php-core/public/index.php` includes a fallback PSR-4 autoloader so Composer CLI is not required on InfinityFree).
- Upload `php-core/public/*` into `htdocs/` (including `index.php` and `.htaccess` rules from `deploy/cpanel/.htaccess`) and keep `private_storage/`, `src/`, `database/`, and `.env` protected outside public access.
- For initial setup, import `php-core/database/schema_mysql.sql` via phpMyAdmin. For existing installations, apply `php-core/database/migrations/002_expanded_academics_fees_branding_scanner_mysql.sql` (non-destructive).
- Visit `https://your-domain/install.php` to verify live PHP extensions and database connectivity, and inspect `https://your-domain/api/health`. Remove or restrict `install.php` after verification.
- Because InfinityFree restricts background workers and system cron, set `CRON_SECRET` in `.env` and configure an authorized external cron scheduler (e.g. cron-job.org) to send `POST https://your-domain/api/cron/reminders` with `Authorization: Bearer <CRON_SECRET>` every 15 minutes.
