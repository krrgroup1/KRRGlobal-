# KRR GLOBAL WordPress Configuration Guide

## Choosing Your Architecture Mode (Single Source of Truth)
Configure the operating mode under **KRR GLOBAL -> Setup Wizard**:
1. **WordPress-Native Multi-Tenant Mode (`wordpress_native`)**:
   - Stores schools, memberships, academic structures, students, parents, invoices, MTN Mobile Money / Orange Money submissions, immutable ledger entries, official receipts, assessments, and report cards in WordPress's `{$wpdb->prefix}krr_*` tables.
   - Ideal for fresh WordPress + cPanel / VPS / Managed WordPress deployments.
2. **Connected Bridge Mode (`bridge`)**:
   - WordPress acts as the public website, CMS (Custom Post Types), and verification proxy while routing live portal/financial operations to your existing KRR GLOBAL Node.js/SQLite or PHP/MySQL backend (`https://portal.yourschool.com`).
   - Preserves existing production data without creating a second conflicting ledger.

## Theme Customization (Zero Hardcoded Details)
Navigate to **Appearance -> Customize -> KRR GLOBAL Identity & Hero** to configure:
- Hero Headline & Subheadline (English and French)
- Official Contact Email, Phone, and Address
- Payment Verification Guide Text
- Portal & Admissions Page URLs
- Optional Google AdSense Publisher ID (strictly restricted to public informational pages; automatically disabled on portals, admissions, virtual school routes, payment forms, and receipts)

## WordPress Content Management (EN/FR)
Use the custom post types in wp-admin:
- **Academic Programmes** (`krr_programme`)
- **Technical Trades** (`krr_trade`)
- **School News** (`krr_news`), **School Calendar & Events** (`krr_event`), **FAQs** (`krr_faq`), **Campus Gallery** (`krr_gallery`)
- Every item includes **French Title**, **French Content**, and **School Tenant ID** meta fields.

## KRR GLOBAL Virtual Builder (`wp-admin -> Virtual Builder`)
- Edit existing pages or create new pages directly from WordPress without touching code.
- Reorder sections via drag-and-drop or Up/Down controls, pick verified images from the WordPress Media Library, preview responsive Desktop/Tablet/Mobile viewports, save unpublished drafts with secure preview URLs, publish live changes to the database with automatic revision snapshots, and revert to any previous revision.
- Global brand colors (`--krr-navy`, `--krr-emerald`, `--krr-amber`), typography, header CTA button/URL, footer tagline, and **Set as Site Homepage** integrate automatically with `krr-global-theme`.

## Authorized Signatures, Installments & Notifications
- **Administrator Signatures:** Under **KRR GLOBAL -> School & Bursar**, upload your signature image into the WordPress Media Library and enter its Attachment ID + signer name/title. Official receipts (`KRRV-...`) bind this authorized signature automatically.
- **Email & WhatsApp Reminders:** WordPress `wp_mail` handles email alerts (pair with an SMTP plugin on shared hosts). For optional WhatsApp Cloud API alerts, save your Meta Cloud API token and Phone Number ID in **KRR GLOBAL -> Setup Wizard** (or define `KRR_WHATSAPP_TOKEN` and `KRR_WHATSAPP_PHONE_ID` in `wp-config.php`).
