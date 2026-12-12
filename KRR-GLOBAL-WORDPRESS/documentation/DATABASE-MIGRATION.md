# KRR GLOBAL Database Migration & Data Preservation Guide

## Versioned Non-Destructive Schema Migrations
The Core Plugin tracks applied migrations in `{$wpdb->prefix}krr_schema_migrations`:
- `001_core_tenants_users`: `krr_schools`, `krr_school_memberships` (including `legacy_password_hash` compatibility)
- `002_academics_systems_trades`: `krr_academic_years`, `krr_classes`, `krr_subjects`
- `003_admissions_students_parents`: `krr_parents`, `krr_admissions`, `krr_students`
- `004_fees_momo_ledger_receipts`: `krr_school_payment_accounts`, `krr_fee_structures`, `krr_student_invoices`, `krr_payment_submissions`, `krr_payment_transactions`, `krr_financial_ledger`, `krr_official_receipts`, `krr_refund_records`
- `005_exams_marks_report_cards`: `krr_assessments`, `krr_report_cards`, `krr_attendance`
- `006_saas_modules_audit_logs`: `krr_saas_plans`, `krr_saas_applications`, `krr_announcements`, `krr_audit_logs`

Migrations never drop tables, truncate rows, or overwrite existing production data.

## Migrating From Existing SQLite (`data/krr_global.db`) to WordPress
1. **Option 1 (Zero-Migration Bridge):** Choose **Connected Bridge Mode** in Setup Wizard and point WordPress to your running KRR GLOBAL API URL.
2. **Option 2 (Non-Destructive Snapshot Export & Import):**
   - Back up first: `npm run backup`
   - Export read-only SHA-256 checksummed snapshot: `npm run export:wp` (or call `GET /api/wp-bridge/export-snapshot` as authenticated Super Admin).
   - In WP Admin, go to **KRR GLOBAL -> Data Migration**, upload the snapshot JSON, run **Dry-Run Validation**, then execute the import.
   - Existing `scrypt` password hashes are supported natively via `Security::verify_legacy_scrypt_compat()` so users keep their passwords.
