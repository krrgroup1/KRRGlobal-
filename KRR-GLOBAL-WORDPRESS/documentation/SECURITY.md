# KRR GLOBAL WordPress Security Architecture

## Authentication & Authorization
1. **Strict Super Admin Allowlist:** Platform Super Admin controls verify both WordPress capabilities and exact lowercase membership in the authorized administrator email list.
2. **Server-Side Tenant Isolation:** Every school-scoped REST route, admin page, and download proxy calls `Security::resolve_school_scope($userId, $requestedSchoolId)` against `{$wpdb->prefix}krr_school_memberships`. Changing `?school_id=` in URLs cannot bypass tenant boundaries.
3. **CSRF & Input Hygiene:** All WP-Admin forms use `wp_nonce_field()` / `wp_verify_nonce()`. All REST state-changing endpoints enforce `X-WP-Nonce` and strict `permission_callback` callbacks. All SQL queries use `$wpdb->prepare()`. All outputs use `esc_html()`, `esc_attr()`, `esc_url()`, or `wp_kses_post()`.

## File Upload & Private Document Protection
- Uploaded payment proofs and admission documents are validated by MIME magic bytes (`finfo` -> `image/jpeg`, `image/png`, `application/pdf`) and size limit.
- Files are stored outside direct web browsing inside `wp-content/uploads/krr-private/` guarded by `.htaccess` (`Require all denied`), `web.config`, and `index.php`.
- Files are served exclusively through `admin-ajax.php?action=krr_download_private_file` after nonce verification, path-traversal normalization (`realpath`), and ownership/bursar authorization.

## Advertising & Privacy Boundary
`krr_theme_is_ad_allowed_context()` suppresses AdSense scripts and public ad widget zones on all logged-in screens, portal pages, admissions, payment verification pages, and `/school/*` tenant portals.
