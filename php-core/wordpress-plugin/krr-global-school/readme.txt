=== KRR GLOBAL School Portal Integration ===
Contributors: krrglobal
Tags: school management, admissions, mobile money, receipt verification, report card verification
Requires at least: 6.0
Tested up to: 6.7
Requires PHP: 8.0
Stable tag: 1.2.0
License: GPLv2 or later

Connect your WordPress school website to KRR GLOBAL admissions, parent/student/teacher portals, Mobile Money verification, and anti-fraud document checks.

== Installation ==
1. Upload the `krr-global-school` folder (or install the zipped plugin from `deploy_packages/wordpress-plugin/`) to `/wp-content/plugins/` or via WordPress **Plugins -> Add New -> Upload Plugin**.
2. Activate **KRR GLOBAL School Portal Integration**.
3. Open **Settings -> KRR GLOBAL** in wp-admin and enter your KRR GLOBAL Portal URL, School Slug, and default language (`en` or `fr`).
4. Add any shortcode to a WordPress Page or Post:
   - `[krr_parent_portal]`
   - `[krr_admissions_apply]`
   - `[krr_school_portal height="820"]`
   - `[krr_receipt_verify]`
   - `[krr_report_card_verify]`
