# KRR GLOBAL WordPress REST & Bridge API Documentation

## WordPress Plugin Namespace: `/wp-json/krr-global/v1`

### Public Endpoints (`permission_callback: __return_true`)
- `GET /health` — Checks runtime mode (`wordpress_native` or `bridge`), applied DB migrations, active schools, and private storage writability.
- `GET /public/schools` — Lists active schools (public fields only; never exposes private student/financial records).
- `GET /public/schools/{slug}` — Public microsite payload (school info, active classes, public announcements, configured MoMo receiving account labels).
- `GET /public/verify/{code}` — Verifies Official Receipts (`KRRV-...`, `RCP-...`) or Report Cards (`KRR-RC-...`).
- `POST /public/school-applications` — Submits a SaaS school registration application + MoMo transaction reference (`PENDING_REVIEW`).
- `POST /public/admissions` — Submits an online student admission application with duplicate validation.

### Authenticated & Tenant-Scoped Endpoints
Requires logged-in WordPress session + `X-WP-Nonce` + membership in `{$wpdb->prefix}krr_school_memberships`:
- `GET /portal/summary` — Resolves authenticated user's school tenant scope and school role.
- `POST /bursar/submit-proof` — Submits Mobile Money payment proof (supports JSON or multipart `proof` upload; creates `PENDING_ADMINISTRATOR_VERIFICATION` only).
- `POST /bursar/verify` — Requires `krr_verify_payments` + school finance role. Confirms/rejects inside SQL transaction with duplicate `transaction_ref` guard and issues receipt with bound administrator signature.
- `POST /teacher/marks` — Requires `krr_enter_marks` + school teacher/admin role. Saves draft or submitted assessment scores.
- `POST /teacher/attendance` — Records daily student attendance (`PRESENT`, `ABSENT`, `LATE`, `EXCUSED`).
- `POST /school/publish-report-card` — Requires `krr_manage_school`. Calculates weighted averages, hashes snapshot (`SHA-256`), and issues `KRR-RC-...` report card.
- `POST /school/installments` — Creates installment plans and per-tranche student schedules.
- `POST /school/signatures` — Saves authorized administrator signature name/title and WP Media attachment ID.
- `POST /notifications/send-reminders` — Queues and dispatches unpaid fee reminders via `wp_mail` or WhatsApp Cloud API.
- `POST /super-admin/applications/{id}/approve` — Strictly restricted to `Security::is_authorized_super_admin()` allowlisted emails.

## Virtual Builder Namespace: `/wp-json/krr-global-vb/v1`
Requires `edit_pages` / `krr_manage_school` / `manage_options` + `X-WP-Nonce`:
- `GET /workspace` — Lists pages, global styles, menus, templates, and components.
- `POST /pages`, `GET /pages/{id}` — Create or inspect page blocks, SEO metadata, draft preview URL, and revisions.
- `POST /pages/{id}/draft` — Saves draft layout and SEO fields in post meta without overwriting live page.
- `POST /pages/{id}/publish` — Persists live blocks, updates `post_content` + `wp_update_post`, optionally assigns homepage, and records revision snapshot in `{$wpdb->prefix}krr_builder_revisions`.
- `POST /pages/{id}/revert/{revId}` — Restores a saved revision snapshot.
- `POST /global-styles`, `POST /templates` — Updates global design tokens and reusable block templates/components.

## External KRR GLOBAL Bridge Endpoints (`/api/wp-bridge/*`)
When Bridge Mode is enabled against the Node.js/SQLite server:
- `GET /api/wp-bridge/manifest` — Returns supported WordPress endpoints and capabilities.
- `POST /api/wp-bridge/verify-connection` — Authenticated `platform_super_admin` bridge handshake audit check.
- `GET /api/wp-bridge/export-snapshot` — Authenticated `platform_super_admin` read-only SHA-256 checksummed snapshot export.
