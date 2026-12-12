=== KRR GLOBAL School Management ===
Contributors: krrglobal
Tags: school management, virtual school, multi-tenant, mobile money, receipts, report cards, admissions
Requires at least: 6.0
Tested up to: 6.7
Requires PHP: 8.0
Stable tag: 2.0.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Multi-tenant School Management SaaS core plugin for WordPress with Anglophone, Francophone & Technical Education, manual Mobile Money verification, receipts, and role portals.

== Description ==
KRR GLOBAL School Management converts your WordPress site into a multi-school platform with:
* Strict tenant isolation per school (`school_id`)
* WordPress-native custom relational tables (`{$wpdb->prefix}krr_*`) OR Bridge Mode syncing to an external KRR GLOBAL API
* Bilingual English & French support
* Public school onboarding, plan subscriptions, and manual MTN Mobile Money / Orange Money payment verification
* Immutable financial ledger and official receipt generation (`KRRV-...` verification QR/codes)
* Anglophone (Form 1–Upper Sixth), Francophone (6ème–Terminale), and Technical Education trades/streams
* Teacher marks entry, approval, publication, and printable report cards
* Multi-role portals for Platform Super Admin, School Admin, Bursar, Teacher, Student, and Parent

== Installation ==
1. Upload `krr-global-school-management.zip` via **Plugins -> Add New -> Upload Plugin**.
2. Activate the plugin. Versioned database migrations and private upload protection initialize automatically.
3. Follow the **KRR GLOBAL -> Setup Wizard** in wp-admin (no PHP file edits required).
