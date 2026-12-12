# KRR GLOBAL WordPress Release & Production Verification Checklist

Execute these checks on your target WordPress 6.0+ / PHP 8.0+ hosting environment after uploading the ZIP archives:

- [ ] **Theme Installation:** WordPress Dashboard -> Appearance -> Themes -> Add New -> Upload `krr-global-theme.zip` -> Activate cleanly with zero PHP notices.
- [ ] **Core Plugin Installation:** Plugins -> Add New -> Upload `krr-global-school-management.zip` -> Activate cleanly; verify `wp_krr_schema_migrations` contains `001`–`007`.
- [ ] **Virtual Builder Installation & Publish Persistence:** Plugins -> Add New -> Upload `krr-global-virtual-builder.zip` -> Activate; open **Virtual Builder**, create/edit a page, upload image via Media Library, preview Desktop/Tablet/Mobile, Save Draft & Preview, Publish Live, reload editor and confirm saved blocks + revision history & Revert work cleanly.
- [ ] **Setup Wizard:** Review all 13 live diagnostics under **KRR GLOBAL -> Setup Wizard** and save configuration without editing any PHP files.
- [ ] **Private Storage Protection:** Confirm `wp-content/uploads/krr-private/.htaccess` returns `403 Forbidden` when accessed directly over HTTP/HTTPS (add Nginx deny rule on Nginx VPS hosts).
- [ ] **Super Admin Allowlist:** Verify unauthorized admin emails receive `403` on Super Admin Control, while `kreboy603@gmail.com`, `archinova360@gmail.com`, or `madeccco@gmail.com` succeeds.
- [ ] **Tenant Isolation:** Attempt switching `?school_id=` across two test schools as a School Admin or Bursar; verify cross-tenant requests are denied (`403`).
- [ ] **Manual Payment Integrity & Signatures:** Configure default administrator signature, submit a Mobile Money proof (`PENDING`) with multipart upload, confirm revenue & invoice balance stay unchanged until Bursar confirms, verify duplicate `transaction_ref` is rejected, and verify receipt code (`KRRV-...`) validates publicly and renders the authorized signature.
- [ ] **Theme Independence & Tenant Microsite:** Visit `/school/{slug}/` (`krr-virtual-school.php`), then switch temporarily to Twenty Twenty-Four; confirm `/school/{slug}/`, REST API `/wp-json/krr-global/v1/health`, shortcodes, and records remain fully operational.
- [ ] **Ad-Free Portal Check:** Enable AdSense Publisher ID on public pages and verify no AdSense script or ad slot renders on Portal Canvas, Admissions, Receipts, or `/school/*`.
