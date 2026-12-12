# KRR GLOBAL WordPress Installation Guide (v2.0.0)

## System Requirements
- WordPress **6.0 or higher**
- PHP **8.0 or higher** (PHP 8.2 recommended)
- Required PHP extensions: `json`, `mbstring`, `openssl`, `fileinfo`, `curl`
- MySQL 5.7+ / MariaDB 10.3+ (for WordPress-Native Mode), OR an active KRR GLOBAL backend URL (for Connected Bridge Mode)

## Step 1: Install the KRR GLOBAL Core Plugin
1. Sign in to your WordPress Dashboard (`/wp-admin/`).
2. Go to **Plugins -> Add New Plugin -> Upload Plugin**.
3. Upload `KRR-GLOBAL-WORDPRESS/plugins/krr-global-school-management.zip`.
4. Click **Install Now**, then **Activate Plugin**.
5. On activation, the plugin automatically:
   - Verifies PHP/WordPress dependencies
   - Runs non-destructive versioned database migrations (`001` through `007`, including installment schedules, administrator signatures, and reminder logs)
   - Creates tenant-safe WordPress roles, schedules hourly WP-Cron reminders, and creates protected private storage (`wp-content/uploads/krr-private/.htaccess`)

## Step 2: Install Optional Modules (If Needed)
Upload any optional module from `KRR-GLOBAL-WORDPRESS/plugins/optional-modules/` via **Plugins -> Add New Plugin -> Upload Plugin**:
- `krr-global-virtual-builder.zip` (Full visual page/site builder with drag-and-drop blocks, WP Media Library picker, responsive Desktop/Tablet/Mobile preview, draft/publish workflow, revision history & revert, reusable templates, global styles, and SEO metadata)
- `krr-global-virtual-campus-suite.zip` (Library books, Transport routes, Boarding dormitories)
- `krr-global-report-card-scanner.zip` (SHA-256 snapshot integrity lookup)

*Note: If using WordPress purely as a decoupled CMS connected to your existing Node.js/SQLite server without installing the full Core Plugin, install `plugins/integration-bridge/krr-global-bridge.zip` instead.*

## Step 3: Install the KRR GLOBAL WordPress Theme
1. Go to **Appearance -> Themes -> Add New Theme -> Upload Theme**.
2. Upload `KRR-GLOBAL-WORDPRESS/theme/krr-global-theme.zip`.
3. Click **Install Now**, then **Activate**.

## Step 4: Run the Guided Setup Wizard
1. Open **KRR GLOBAL -> Setup Wizard** in wp-admin and review the 13-point Environment, Database, Plugin, Storage, Cron, and SSL readiness checks.
2. Choose **WordPress-Native Mode** or **Connected Bridge Mode** (single source of truth).
3. Select default language (`English` or `Français`), optionally configure WhatsApp Business Cloud API tokens, create your first school, and check **Auto-Create Standard Portal Pages**.
4. Save settings—no manual PHP file editing is required.
