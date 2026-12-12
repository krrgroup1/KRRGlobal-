# KRR GLOBAL Backup & Restore Guide

## What Must Be Backed Up Together
1. **Database:**
   - WordPress-Native Mode: All `wp_*` tables including `{$wpdb->prefix}krr_*` custom tables (`mysqldump` via cPanel/WP-CLI).
   - Bridge / Node.js Mode: Run `npm run backup` on the KRR GLOBAL backend to snapshot `data/krr_global.db` + checksums.
2. **Private Storage:**
   - WordPress: `wp-content/uploads/krr-private/` (payment proofs, admission documents, receipts, exports).
   - Node.js/PHP Core: `private_storage/` directory.

## Restore & Rollback Procedure
1. Put WordPress into maintenance mode (`wp maintenance-mode activate`).
2. Restore the database SQL dump (`mysql -u USER -p DB < backup.sql`) or SQLite backup snapshot.
3. Restore `wp-content/uploads/krr-private/` preserving `.htaccess` and `index.php` (never serve publicly).
4. Verify `/wp-json/krr-global/v1/health` returns `200 OK`.
5. Deactivate maintenance mode.
