# KRR GLOBAL — Existing System Audit, Architecture Decision & Verification Report

## Phase 1: Existing System Audit (Grounded in Inspected Source Code)

### Existing Components Inspected
1. **Node.js + Express + SQLite Application (`server.ts`, `server/`, `src/`, `data/krr_global.db`):**
   - **Frontend (`src/`):** React 19 SPA with TypeScript, bilingual EN/FR (`src/i18n.ts`), role portals (`PublicPortal.tsx`, `SaasPlatformPanel.tsx`, `SchoolOperationsPanel.tsx`, `TeacherPortalPanel.tsx`, `DeveloperApiPortal.tsx`, `PdfDocumentModal.tsx`).
   - **Backend (`server/`):** 10 Express routers + SQLite (`server/db.ts`, 77+ tables across Migrations `001`–`006`), `scrypt` authentication, Bearer sessions, strict 3-email Super Admin allowlist (`kreboy603@gmail.com`, `archinova360@gmail.com`, `madeccco@gmail.com`), magic-byte upload checks, PDFKit A4 receipts & report cards, protected `private_storage/`.
   - **Verification Baseline:** `tests/acceptance.ts` (Sections 1–42 + Developer API Marketplace) passes against the live Express/SQLite stack.
2. **Existing PHP & WordPress Assets (`php-core/`):**
   - `php-core/database/schema_mysql.sql`, `schema_postgres.sql`, and `migrations/002`–`006` already provide full DDL schema parity.
   - `php-core/public/index.php` exposes `/api/health`, `/api/public/verify-receipt/:code`, `/api/public/verify-report-card/:code`, and `/api/cron/reminders`.
   - `php-core/wordpress-plugin/krr-global-school/krr-global-school.php` (v1.2.0) was previously only a thin 5-shortcode iframe/verify wrapper without a theme, `$wpdb` schema, native portals, or CPT CMS.

### Feature Classification Matrix
| Domain | Existing Status | WordPress Conversion Outcome |
| :--- | :--- | :--- |
| Multi-tenant Schools & Super Admin Allowlist | 1. Fully functional (Node/SQLite) | 2. Migrated & enforced in WP Core Plugin (`Installer`, `Security`) + Bridge API |
| Public Website, Bilingual EN/FR, SEO & CPT CMS | 2. Functional in React SPA; missing WP CMS | Upgraded to native WP Theme (`krr-global-theme`) + 6 CPTs, `krr-virtual-school.php`, & EN/FR meta |
| Visual Website & Page Builder (`Virtual Builder`) | Requested WP enhancement | Delivered as `krr-global-virtual-builder.zip` integrated with `krr-global-theme` |
| Manual MTN MoMo & Orange Money Verification | 1. Fully functional (Node/SQLite + `MobileMoneyVerificationService.php`) | Operational in WP Core Plugin (`FinanceService`) with multipart proof upload, SQL transactions, & duplicate ref lock |
| Immutable Ledger, Installments, Refunds & Official Receipts | 1. Fully functional | Operational in WP Core Plugin (`FinanceService`, Migration `007`) with printable A4 receipts, bound admin signatures, & `KRRV-` verify codes |
| Online Admissions & Student Enrollment | 1. Fully functional | Operational in WP Core Plugin (`AcademicsService`) with duplicate guard & auto invoice creation |
| Anglophone / Francophone / Technical Curriculum, Marks, Attendance & Report Cards | 1. Fully functional | Operational in WP Core Plugin (`AcademicsService`) + Teacher marks/attendance & Report Card publisher |
| Notifications (`wp_mail`, WhatsApp Cloud API, WP-Cron Reminders) | 1. Functional with host credentials | Operational in WP Core Plugin (`NotificationsService`, Migration `007`, `krr_global_hourly_reminders`) |
| Guided Setup Wizard Diagnostics | Requested WP enhancement | Operational in `Admin::render_setup_wizard()` (13 live checks across WP/PHP/DB/storage/plugins/bridge/cron/SSL) |
| Report Card Integrity & Optional Campus Modules | 1. Fully functional (Node/SQLite) | Packaged as modular optional WP add-on plugins (`optional-modules/`) |
| Document OCR (Client PDF/Image Pre-Extract) | 8. Dependent on optional browser/external workflow | Preserved in Connected Bridge Mode (`krr-global-bridge.zip` / `bridge` mode) |
| Developer API Commercial Marketplace | 1. Fully functional (Node/SQLite) | Preserved in Node/SQLite backend & documented in Bridge Mode |

---

## Module-by-Module Comparison Table

| Module | Original Application | WordPress Version | Test Result |
| :--- | :--- | :--- | :--- |
| Authentication & Super Admin Allowlist | Express Bearer + `scrypt` + 3-email allowlist (`kreboy603@gmail.com`, `archinova360@gmail.com`, `madeccco@gmail.com`) | WP auth + legacy `scrypt` fallback (`Security`) + identical 3-email allowlist | Original API tests PASS; PHP static/security audit PASS; Live WP login requires target WP host |
| Multi-Tenant SaaS Onboarding & School Isolation | `schools` table + middleware tenant scoping + plan limits | `krr_schools`, `krr_saas_plans`, `krr_saas_applications`, `krr_school_memberships` + `resolve_school_scope()` | Original API tests PASS; PHP static/security audit PASS; Live WP tenant switch requires target WP host |
| Public Website, Bilingual EN/FR & Virtual School Profile | React SPA public site + `/s/:slug` microsites | `krr-global-theme.zip` (`front-page.php`, `krr-virtual-school.php`, EN/FR toggle, Customizer, SEO, public-only ads) | Original API/UI build PASS; Theme static audit PASS; Live WP theme switch requires target WP host |
| Visual Page & Site Builder (`Virtual Builder`) | Static React layout controls | `krr-global-virtual-builder.zip` (drag/drop blocks, WP Media Library, Desktop/Tablet/Mobile preview, Draft/Publish, Revisions/Revert, Templates, Global Styles) | PHP/JS static & REST audit PASS; ZIP integrity PASS; Live wp-admin editor test requires target WP host |
| Admissions & Enrollment | Duplicate check + private docs + auto-invoice generation | `AcademicsService::submit_admission` & `approve_admission` + `[krr_admissions_apply]` | Original API tests PASS; PHP static/security audit PASS; Live WP form test requires target WP host |
| Fees, Installment Plans & Mobile Money Verification | Fee structures, tranche schedules, MTN MoMo / OM manual proof verification + duplicate ref lock | `FinanceService` (`004` + `007` installments) + `[krr_portal_login]` multipart proof form + School Ops queue | Original API tests PASS; PHP static/security audit PASS; Live WP transaction test requires target WP host |
| Immutable Ledger, Refunds, Signatures & Official Receipts | Ledger credits/debits, reversals, digital admin signature binding, PDF/A4 receipt & `KRRV-` verification | `krr_financial_ledger`, `krr_administrator_signatures`, `FinanceService::render_printable_receipt_html` + `[krr_receipt_verify]` | Original API tests PASS; PHP static/security audit PASS; Live WP print/verify requires target WP host |
| Academics, Marks, Attendance & Report Cards | Anglophone/Francophone/Technical systems, CA/Practical/Exam marks, attendance, SHA-256 report cards | `AcademicsService` (`002`, `005`), `/teacher/marks`, `/teacher/attendance`, `/school/publish-report-card`, `[krr_report_card_verify]` | Original API tests PASS; PHP static/security audit PASS; Live WP marks/publish requires target WP host |
| Email, WhatsApp & Scheduled Reminders | Nodemailer/SMTP + Meta WhatsApp Cloud API + scheduled reminder runner | `NotificationsService` (`wp_mail`, `krr_global_whatsapp_*`, `krr_global_hourly_reminders` WP-Cron, `krr_notification_logs`) | Static audit PASS; Delivery depends on target WP host SMTP & WhatsApp credentials |
| Guided Installation Wizard & Non-Destructive Migrator | SQLite migrations `001`–`006` + `scripts/export_to_wp_migration.mjs` | `Admin::render_setup_wizard()` (13 readiness checks), `Installer` migrations `001`–`007`, dry-run/live snapshot importer | Snapshot export + backup PASS; PHP static audit PASS; Live WP wizard check requires target WP host |
| Optional Campus Suite & Report Card Scanner | Student books/transport/dormitory routes + SHA-256 scanner | `krr-global-virtual-campus-suite.zip` + `krr-global-report-card-scanner.zip` | Original API tests PASS; ZIP & PHP static audit PASS; Live WP activation requires target WP host |
| External Bridge & Developer API Marketplace | `/api/wp-bridge/*` + `/api/v1/*` commercial developer API | Core `BridgeClient` (`bridge` mode) + `krr-global-bridge.zip` | Original live Express `/api/health` & `/api/wp-bridge/manifest` PASS; Bridge handshake verified in Node |

---

## Phase 2: Architecture Selection (Option B + Option C Dual-Mode)
- **Selected Architecture:** **Dual-Mode Hybrid + Bridge (`wordpress_native` OR `bridge` single-source-of-truth switch)** inside `krr-global-school-management.zip`, paired with an independent `krr-global-theme.zip` and modular `krr-global-virtual-builder.zip`.
- **Why Single-Install Multi-Tenancy Over WordPress Multisite:** WordPress Multisite requires wildcard subdomains/subdirectory network rewrites unsupported by many shared hosts (InfinityFree/entry cPanel), complicates cross-school Super Admin reporting across `wp_N_*` prefixed tables, and breaks portable backups. Single-installation multi-tenancy using indexed `school_id` columns + server-side `Security::resolve_school_scope()` works on every standard WordPress host.
- **Zero Second Source of Truth:** Setup Wizard enforces choosing either **WordPress-Native Mode** (`$wpdb` custom tables) or **Connected Bridge Mode** (external KRR GLOBAL server), preventing split financial ledgers.

---

## Verification & Honest Test Report

### Tests Executed & Verified in This Environment
1. **ZIP Archive Integrity & WordPress Folder Structure:** Verified with `python3` zipfile packaging and `unzip -t` across all 6 ZIP archives (`krr-global-theme.zip`, `krr-global-school-management.zip`, `krr-global-virtual-builder.zip`, `krr-global-virtual-campus-suite.zip`, `krr-global-report-card-scanner.zip`, `krr-global-bridge.zip`).
2. **PHP Static Syntax & Security Audit (Node/Python Static Verifier):** Verified balanced PHP tags/braces, `ABSPATH` direct-access guards, WordPress theme/plugin headers, `wp_verify_nonce`/`check_admin_referer`, `$wpdb->prepare`, output escaping, zero unsafe `window.prompt`/`window.alert` calls, and ad-exclusion guards across every `.php` and `.js` file under `KRR-GLOBAL-WORDPRESS/source-code/`.
3. **Existing Backend & WordPress Bridge API Verification:** Ran `npm run backup`, `npx tsx tests/acceptance.ts` (Sections 1–43 + Developer API Marketplace), `npm run lint` (`tsc --noEmit`), `npm run build` (`vite build`), `npm run package:deployments`, and live HTTP checks against `GET /api/wp-bridge/manifest` and `GET /api/health`.

### Tests NOT Executed in This Container (Requires Target WordPress Host)
- `php -l` native Zend lint and live **WordPress Dashboard (`wp-admin`) plugin activation, Virtual Builder preview/publish clicks, and theme installation** were **not** executed in this container because PHP, MySQL, and WordPress Core binaries are not installed in this Node.js container.
- Follow `KRR-GLOBAL-WORDPRESS/release/release-checklist.md` on your target WordPress 6.0+ / PHP 8.0+ server to complete live installation, Virtual Builder publish, Theme-switch, and functional portal testing.
