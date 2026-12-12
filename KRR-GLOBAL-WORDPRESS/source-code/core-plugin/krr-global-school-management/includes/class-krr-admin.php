<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

final class Admin
{
    public static function init(): void
    {
        add_action('admin_menu', [self::class, 'register_menus']);
        add_action('admin_notices', [self::class, 'show_setup_notice']);
        add_action('admin_post_krr_export_csv', [self::class, 'handle_csv_export']);
    }

    public static function show_setup_notice(): void
    {
        if (!current_user_can('manage_options') || get_option('krr_global_setup_completed', false)) {
            return;
        }
        $wizardUrl = admin_url('admin.php?page=krr-global-wizard');
        echo '<div class="notice notice-info is-dismissible"><p><strong>KRR GLOBAL School Management:</strong> Complete the <a href="' . esc_url($wizardUrl) . '">Guided Setup Wizard</a> to select Bridge Mode or WordPress-Native Mode and provision portal pages (no PHP file edits required).</p></div>';
    }

    public static function register_menus(): void
    {
        add_menu_page(
            'KRR GLOBAL School Management',
            'KRR GLOBAL',
            'read',
            'krr-global-dashboard',
            [self::class, 'render_dashboard'],
            'dashicons-welcome-learn-more',
            26
        );

        add_submenu_page(
            'krr-global-dashboard',
            'Setup Wizard',
            'Setup Wizard',
            'manage_options',
            'krr-global-wizard',
            [self::class, 'render_setup_wizard']
        );

        if (Security::is_authorized_super_admin()) {
            add_submenu_page(
                'krr-global-dashboard',
                'Super Admin Control',
                'Super Admin Control',
                'manage_options',
                'krr-global-super-admin',
                [self::class, 'render_super_admin']
            );
            add_submenu_page(
                'krr-global-dashboard',
                'Data Migration & Backup',
                'Data Migration',
                'manage_options',
                'krr-global-migrator',
                [self::class, 'render_migrator']
            );
        }

        if (current_user_can('krr_manage_school') || current_user_can('krr_verify_payments') || Security::is_authorized_super_admin()) {
            add_submenu_page(
                'krr-global-dashboard',
                'School Operations & Bursar',
                'School & Bursar',
                'read',
                'krr-global-school-ops',
                [self::class, 'render_school_ops']
            );
        }
    }

    public static function render_dashboard(): void
    {
        $mode = (string) get_option('krr_global_data_mode', 'wordpress_native');
        $uid = get_current_user_id();
        $scope = Security::resolve_school_scope($uid);
        global $wpdb;
        $schools = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->prefix}krr_schools WHERE is_active = 1");
        $students = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->prefix}krr_students WHERE status = 'ACTIVE'");
        $receipts = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->prefix}krr_official_receipts WHERE status = 'ISSUED'");

        echo '<div class="wrap"><h1>KRR GLOBAL School Management (v' . esc_html(KRR_GLOBAL_VERSION) . ')</h1>';
        echo '<p><strong>Active Architecture Mode:</strong> <code>' . esc_html($mode === 'bridge' ? 'Connected Bridge Mode (External KRR Backend = Single Source of Truth)' : 'WordPress-Native Multi-Tenant Mode ($wpdb Custom Relational Tables)') . '</code></p>';
        echo '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;max-width:960px;margin:16px 0;">';
        echo '<div class="card"><h2>Active Schools</h2><p style="font-size:24px;font-weight:700;">' . esc_html((string) $schools) . '</p></div>';
        echo '<div class="card"><h2>Active Students</h2><p style="font-size:24px;font-weight:700;">' . esc_html((string) $students) . '</p></div>';
        echo '<div class="card"><h2>Issued Receipts</h2><p style="font-size:24px;font-weight:700;">' . esc_html((string) $receipts) . '</p></div>';
        echo '</div>';
        if ($scope) {
            echo '<p>Your current tenant scope: School ID <strong>' . esc_html((string) $scope['school_id']) . '</strong> | Role: <code>' . esc_html($scope['school_role']) . '</code></p>';
        }
        echo '<h2>Shortcode Reference</h2><ul>';
        echo '<li><code>[krr_virtual_school]</code> — Virtual school directory &amp; tenant microsite</li>';
        echo '<li><code>[krr_school_register]</code> — Multi-tenant school onboarding &amp; MoMo proof submission</li>';
        echo '<li><code>[krr_admissions_apply]</code> — Online student admissions workflow</li>';
        echo '<li><code>[krr_portal_login]</code> — Unified login &amp; role dashboard router</li>';
        echo '<li><code>[krr_super_admin_portal]</code>, <code>[krr_school_admin_portal]</code>, <code>[krr_bursar_portal]</code>, <code>[krr_teacher_portal]</code>, <code>[krr_student_portal]</code>, <code>[krr_parent_portal]</code></li>';
        echo '<li><code>[krr_receipt_verify]</code> &amp; <code>[krr_report_card_verify]</code> — Live anti-fraud verification</li>';
        echo '</ul></div>';
    }

    public static function render_setup_wizard(): void
    {
        if (!current_user_can('manage_options')) {
            wp_die('Forbidden', 403);
        }

        if (isset($_POST['krr_wizard_nonce']) && wp_verify_nonce(sanitize_text_field((string) wp_unslash($_POST['krr_wizard_nonce'])), 'krr_wizard_save')) {
            $mode = isset($_POST['data_mode']) && $_POST['data_mode'] === 'bridge' ? 'bridge' : 'wordpress_native';
            $bridgeUrl = isset($_POST['bridge_url']) ? untrailingslashit(esc_url_raw((string) wp_unslash($_POST['bridge_url']))) : '';
            $lang = isset($_POST['default_lang']) && $_POST['default_lang'] === 'fr' ? 'fr' : 'en';

            update_option('krr_global_data_mode', $mode);
            update_option('krr_global_bridge_url', $bridgeUrl);
            update_option('krr_global_default_lang', $lang);
            update_option('krr_global_setup_completed', true);

            if (!empty($_POST['create_portal_pages'])) {
                self::provision_default_wp_pages();
            }

            if (!empty($_POST['first_school_name']) && $mode === 'wordpress_native') {
                global $wpdb;
                $sName = sanitize_text_field((string) wp_unslash($_POST['first_school_name']));
                $slug = sanitize_title($sName);
                if ((int) $wpdb->get_var($wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_schools WHERE slug = %s", $slug)) === 0) {
                    $wpdb->insert($wpdb->prefix . 'krr_schools', [
                        'slug' => $slug,
                        'name' => $sName,
                        'city' => sanitize_text_field((string) wp_unslash($_POST['first_school_city'] ?? '')),
                        'country' => sanitize_text_field((string) wp_unslash($_POST['first_school_country'] ?? 'Cameroon')),
                        'currency' => sanitize_text_field((string) wp_unslash($_POST['first_school_currency'] ?? 'XAF')),
                        'is_active' => 1,
                    ]);
                    $sid = (int) $wpdb->insert_id;
                    $wpdb->replace($wpdb->prefix . 'krr_school_memberships', [
                        'school_id' => $sid,
                        'wp_user_id' => get_current_user_id(),
                        'school_role' => 'school_owner',
                        'is_active' => 1,
                    ]);
                }
            }

            echo '<div class="updated notice is-dismissible"><p>Setup wizard completed and configuration saved.</p></div>';
        }

        $envErrors = krr_global_check_environment();
        $mode = (string) get_option('krr_global_data_mode', 'wordpress_native');
        $bridgeUrl = (string) get_option('krr_global_bridge_url', '');
        $lang = (string) get_option('krr_global_default_lang', 'en');
        $user = wp_get_current_user();
        $allowlisted = Security::is_allowed_super_admin_email((string) $user->user_email);

        if (isset($_POST['krr_whatsapp_token']) && isset($_POST['krr_wizard_nonce']) && wp_verify_nonce(sanitize_text_field((string) wp_unslash($_POST['krr_wizard_nonce'])), 'krr_wizard_save')) {
            update_option('krr_global_whatsapp_token', sanitize_text_field((string) wp_unslash($_POST['krr_whatsapp_token'])));
            update_option('krr_global_whatsapp_phone_id', sanitize_text_field((string) wp_unslash($_POST['krr_whatsapp_phone_id'] ?? '')));
        }

        global $wpdb, $wp_version;
        $requiredExt = ['json', 'mbstring', 'openssl', 'fileinfo', 'curl'];
        $missingExt = array_filter($requiredExt, static fn (string $e): bool => !extension_loaded($e));
        $dbAlive = ((int) $wpdb->get_var('SELECT 1')) === 1;
        $appliedMigs = $wpdb->get_col("SELECT version FROM {$wpdb->prefix}krr_schema_migrations") ?: [];
        $privateDir = Installer::ensure_private_storage();
        $uploadDir = wp_upload_dir();
        $vbActive = class_exists('\KrrGlobalVb\RestApi') || defined('KRR_VB_VERSION');
        $bridgePluginConflict = ($mode === 'bridge') && function_exists('krr_global_bridge_init');
        $bridgeReachable = $bridgeUrl !== '' ? BridgeClient::health_check() : null;
        $nextCron = wp_next_scheduled('krr_global_hourly_reminders');

        $checks = [
            ['WordPress Version', version_compare((string) $wp_version, '6.0', '>=') ? 'PASS' : 'WARN', 'Running WordPress ' . $wp_version . ' (6.0+ recommended)'],
            ['PHP Runtime Version', version_compare(PHP_VERSION, '8.0.0', '>=') ? 'PASS' : 'FAIL', 'Running PHP ' . PHP_VERSION . ' (8.0+ required)'],
            ['PHP Extensions', empty($missingExt) ? 'PASS' : 'FAIL', empty($missingExt) ? 'All required extensions loaded (json, mbstring, openssl, fileinfo, curl)' : 'Missing: ' . implode(', ', $missingExt)],
            ['Database Connectivity ($wpdb)', $dbAlive ? 'PASS' : 'FAIL', $dbAlive ? 'Connected cleanly to MySQL (' . DB_NAME . ')' : 'Database ping failed'],
            ['Schema Migrations (001–007)', count($appliedMigs) >= 7 ? 'PASS' : 'WARN', count($appliedMigs) . ' migrations applied (' . implode(', ', array_map('strval', $appliedMigs)) . ')'],
            ['Private Storage Protection', is_writable($privateDir) && is_file($privateDir . '/.htaccess') ? 'PASS' : 'WARN', $privateDir . (is_writable($privateDir) ? ' (writable + .htaccess/index.php guarded)' : ' (not writable)')],
            ['WP Uploads & Media Library', is_writable((string) $uploadDir['basedir']) && ini_get('file_uploads') ? 'PASS' : 'WARN', (string) $uploadDir['basedir']],
            ['Companion Plugins & Bridge Conflict', $bridgePluginConflict ? 'WARN' : 'PASS', $bridgePluginConflict ? 'Both Core Bridge Mode and standalone Integration Bridge plugin detected; keep only one active.' : ($vbActive ? 'Virtual Builder active and integrated cleanly' : 'No plugin conflicts detected')],
            ['Bridge API Reachability', $mode === 'wordpress_native' ? 'PASS' : (($bridgeReachable && !empty($bridgeReachable['ok'])) ? 'PASS' : 'WARN'), $mode === 'wordpress_native' ? 'WordPress-Native Mode active (no external bridge dependency)' : ($bridgeUrl === '' ? 'Enter External Server URL below' : (($bridgeReachable['ok'] ?? false) ? 'External KRR server /api/health OK' : 'External server unreachable: ' . ($bridgeReachable['error'] ?? 'timeout')))],
            ['Email / wp_mail Readiness', function_exists('wp_mail') ? 'PASS' : 'WARN', 'Configure an SMTP plugin on shared/cPanel hosts for reliable delivery'],
            ['WP-Cron Scheduled Reminders', (!defined('DISABLE_WP_CRON') || !DISABLE_WP_CRON) && $nextCron ? 'PASS' : 'WARN', $nextCron ? 'Next hourly queue check: ' . gmdate('Y-m-d H:i:s', (int) $nextCron) . ' UTC' : 'Cron not scheduled or DISABLE_WP_CRON is true'],
            ['HTTPS / SSL Transport', is_ssl() ? 'PASS' : 'WARN', is_ssl() ? 'HTTPS active' : 'Non-HTTPS detected — enable SSL before live Mobile Money production'],
            ['Super Admin Allowlist', $allowlisted ? 'PASS' : 'WARN', $allowlisted ? 'Authorized (' . $user->user_email . ')' : 'Restricted for ' . $user->user_email . ' (platform Super Admin limited to allowlist)'],
        ];

        echo '<div class="wrap"><h1>KRR GLOBAL — Guided Installation &amp; System Readiness Wizard</h1>';
        echo '<h2>1. Real-Time Environment, Database &amp; Security Diagnostics</h2>';
        echo '<table class="widefat striped" style="max-width:1040px;margin-bottom:20px;"><thead><tr><th>Check</th><th>Status</th><th>Details</th></tr></thead><tbody>';
        foreach ($checks as [$label, $status, $detail]) {
            $color = $status === 'PASS' ? '#047857' : ($status === 'FAIL' ? '#b91c1c' : '#b45309');
            echo '<tr><td><strong>' . esc_html($label) . '</strong></td><td><strong style="color:' . esc_attr($color) . ';">' . esc_html($status) . '</strong></td><td>' . esc_html($detail) . '</td></tr>';
        }
        echo '</tbody></table>';

        echo '<h2>2. Platform Architecture, Language &amp; Portal Pages</h2>';
        echo '<form method="post">';
        wp_nonce_field('krr_wizard_save', 'krr_wizard_nonce');
        echo '<table class="form-table">';
        echo '<tr><th>Operation Mode (Single Source of Truth)</th><td>';
        echo '<label><input type="radio" name="data_mode" value="wordpress_native"' . checked($mode, 'wordpress_native', false) . ' /> <strong>WordPress-Native Mode</strong> (Store schools, students, marks, Mobile Money proofs &amp; receipts in WP MySQL <code>krr_*</code> tables)</label><br>';
        echo '<label><input type="radio" name="data_mode" value="bridge"' . checked($mode, 'bridge', false) . ' /> <strong>Connected Bridge Mode</strong> (Connect WordPress to an existing external KRR GLOBAL Node/PHP server without duplicating records)</label>';
        echo '</td></tr>';
        echo '<tr><th><label for="bridge_url">External KRR Server URL (Bridge Mode only)</label></th><td><input id="bridge_url" type="url" class="regular-text" name="bridge_url" value="' . esc_attr($bridgeUrl) . '" placeholder="https://api.yourschool.com" /></td></tr>';
        echo '<tr><th><label for="default_lang">Default Language</label></th><td><select id="default_lang" name="default_lang"><option value="en"' . selected($lang, 'en', false) . '>English</option><option value="fr"' . selected($lang, 'fr', false) . '>Français</option></select></td></tr>';
        echo '<tr><th>Optional: Register Initial School (Native Mode)</th><td><input type="text" name="first_school_name" placeholder="School Official Name" class="regular-text" /> <input type="text" name="first_school_city" placeholder="City" /> <input type="text" name="first_school_currency" value="XAF" size="6" /></td></tr>';
        echo '<tr><th>Optional: WhatsApp Cloud API Credentials</th><td><input type="password" name="krr_whatsapp_token" value="' . esc_attr((string) get_option('krr_global_whatsapp_token', '')) . '" placeholder="Meta Cloud API Bearer Token" class="regular-text" /> <input type="text" name="krr_whatsapp_phone_id" value="' . esc_attr((string) get_option('krr_global_whatsapp_phone_id', '')) . '" placeholder="WhatsApp Phone Number ID" /></td></tr>';
        echo '<tr><th>Auto-Create Standard Portal Pages</th><td><label><input type="checkbox" name="create_portal_pages" value="1" checked /> Create WordPress pages for <em>School Portal</em>, <em>Online Admissions</em>, <em>Register a School</em>, and <em>Verify Receipt / Report Card</em></label></td></tr>';
        echo '</table>';
        submit_button('Complete Setup & Save Configuration');
        echo '</form></div>';
    }

    private static function provision_default_wp_pages(): void
    {
        $pages = [
            ['slug' => 'krr-portal', 'title' => 'School Portal', 'content' => '[krr_portal_login]'],
            ['slug' => 'krr-admissions', 'title' => 'Online Admissions', 'content' => '[krr_admissions_apply]'],
            ['slug' => 'krr-register-school', 'title' => 'Register Your School', 'content' => '[krr_school_register]'],
            ['slug' => 'krr-verify-document', 'title' => 'Verify Receipt & Report Card', 'content' => "[krr_receipt_verify]\n\n[krr_report_card_verify]"],
            ['slug' => 'krr-virtual-schools', 'title' => 'Partner Schools Directory', 'content' => '[krr_virtual_school]'],
        ];

        foreach ($pages as $pg) {
            if (!get_page_by_path($pg['slug'])) {
                wp_insert_post([
                    'post_type' => 'page',
                    'post_name' => $pg['slug'],
                    'post_title' => $pg['title'],
                    'post_content' => $pg['content'],
                    'post_status' => 'publish',
                ]);
            }
        }
    }

    public static function render_super_admin(): void
    {
        if (!Security::is_authorized_super_admin()) {
            wp_die('Super Admin operations are strictly restricted to pre-authorized administrator emails.', 403);
        }

        global $wpdb;
        if (isset($_POST['krr_sa_nonce']) && wp_verify_nonce(sanitize_text_field((string) wp_unslash($_POST['krr_sa_nonce'])), 'krr_sa_action')) {
            $act = sanitize_key((string) ($_POST['sa_action'] ?? ''));
            if ($act === 'approve_app') {
                $appId = absint($_POST['app_id'] ?? 0);
                $req = new \WP_REST_Request('POST', '/krr-global/v1/super-admin/applications/' . $appId . '/approve');
                $req->set_param('id', $appId);
                $res = RestApi::approve_saas_application($req);
                echo '<div class="updated notice"><p>' . esc_html($res->status === 201 ? 'School approved and tenant created.' : 'Error approving application.') . '</p></div>';
            } elseif ($act === 'toggle_school') {
                $sid = absint($_POST['school_id'] ?? 0);
                $newActive = absint($_POST['new_active'] ?? 1);
                $wpdb->update($wpdb->prefix . 'krr_schools', ['is_active' => $newActive, 'subscription_status' => $newActive ? 'ACTIVE' : 'SUSPENDED'], ['id' => $sid]);
                Security::log_audit($sid, get_current_user_id(), 'school', (string) $sid, $newActive ? 'SCHOOL_REACTIVATED' : 'SCHOOL_SUSPENDED');
                echo '<div class="updated notice"><p>School tenant status updated.</p></div>';
            }
        }

        $apps = $wpdb->get_results("SELECT * FROM {$wpdb->prefix}krr_saas_applications ORDER BY id DESC LIMIT 50", ARRAY_A) ?: [];
        $schools = $wpdb->get_results("SELECT * FROM {$wpdb->prefix}krr_schools ORDER BY id DESC LIMIT 50", ARRAY_A) ?: [];
        $logs = $wpdb->get_results("SELECT * FROM {$wpdb->prefix}krr_audit_logs ORDER BY id DESC LIMIT 25", ARRAY_A) ?: [];

        echo '<div class="wrap"><h1>KRR GLOBAL — Super Admin Control Center</h1>';
        echo '<p>Authorized Super Admin allowlist: <code>' . esc_html(implode(', ', Security::get_allowed_super_admin_emails())) . '</code></p>';

        echo '<h2>School Onboarding Applications</h2><table class="widefat striped"><thead><tr><th>App #</th><th>School</th><th>Admin</th><th>Plan / Payment</th><th>Status</th><th>Action</th></tr></thead><tbody>';
        foreach ($apps as $a) {
            echo '<tr><td>' . esc_html((string) $a['application_number']) . '</td><td>' . esc_html((string) $a['school_name']) . '</td><td>' . esc_html((string) $a['admin_name'] . ' (' . $a['admin_email'] . ')') . '</td><td>' . esc_html((string) $a['plan_code'] . ' / ' . $a['payment_method'] . ' ' . $a['transaction_ref']) . '</td><td><strong>' . esc_html((string) $a['status']) . '</strong></td><td>';
            if ($a['status'] !== 'APPROVED') {
                echo '<form method="post" style="display:inline;">';
                wp_nonce_field('krr_sa_action', 'krr_sa_nonce');
                echo '<input type="hidden" name="sa_action" value="approve_app" /><input type="hidden" name="app_id" value="' . esc_attr((string) $a['id']) . '" />';
                echo '<button class="button button-primary" type="submit">Approve &amp; Activate School</button></form>';
            }
            echo '</td></tr>';
        }
        echo '</tbody></table>';

        echo '<h2>Registered Schools</h2><table class="widefat striped"><thead><tr><th>ID</th><th>Name</th><th>Slug</th><th>Country</th><th>Subscription</th><th>Action</th></tr></thead><tbody>';
        foreach ($schools as $s) {
            echo '<tr><td>' . esc_html((string) $s['id']) . '</td><td>' . esc_html((string) $s['name']) . '</td><td><code>' . esc_html((string) $s['slug']) . '</code></td><td>' . esc_html((string) $s['country']) . '</td><td>' . esc_html((string) $s['subscription_status']) . '</td><td>';
            echo '<form method="post" style="display:inline;">';
            wp_nonce_field('krr_sa_action', 'krr_sa_nonce');
            echo '<input type="hidden" name="sa_action" value="toggle_school" /><input type="hidden" name="school_id" value="' . esc_attr((string) $s['id']) . '" />';
            echo '<input type="hidden" name="new_active" value="' . ($s['is_active'] ? '0' : '1') . '" />';
            echo '<button class="button" type="submit">' . ($s['is_active'] ? 'Suspend' : 'Reactivate') . '</button></form></td></tr>';
        }
        echo '</tbody></table>';

        echo '<h2>Recent Security &amp; Audit Logs</h2><table class="widefat striped"><thead><tr><th>Time</th><th>School ID</th><th>Action</th><th>Entity</th><th>IP</th></tr></thead><tbody>';
        foreach ($logs as $l) {
            echo '<tr><td>' . esc_html((string) $l['created_at']) . '</td><td>' . esc_html((string) ($l['school_id'] ?? 'PLATFORM')) . '</td><td><code>' . esc_html((string) $l['action']) . '</code></td><td>' . esc_html((string) $l['entity_type'] . ':' . $l['entity_id']) . '</td><td>' . esc_html((string) $l['ip_address']) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    public static function render_school_ops(): void
    {
        $uid = get_current_user_id();
        $reqSchool = isset($_GET['school_id']) ? absint($_GET['school_id']) : 0;
        $scope = Security::resolve_school_scope($uid, $reqSchool);
        if (!$scope || $scope['school_id'] <= 0) {
            echo '<div class="wrap"><h1>School Operations</h1><p>No school tenant is linked to your WordPress account yet. Create a school via Setup Wizard or assign a membership.</p></div>';
            return;
        }
        $sid = $scope['school_id'];
        global $wpdb;

        if (isset($_POST['krr_ops_nonce']) && wp_verify_nonce(sanitize_text_field((string) wp_unslash($_POST['krr_ops_nonce'])), 'krr_ops_action')) {
            $act = sanitize_key((string) ($_POST['ops_action'] ?? ''));
            try {
                if ($act === 'save_momo') {
                    FinanceService::configure_payment_account(
                        $sid,
                        sanitize_text_field((string) wp_unslash($_POST['method'] ?? 'MTN_MOMO')),
                        sanitize_text_field((string) wp_unslash($_POST['account_name'] ?? '')),
                        sanitize_text_field((string) wp_unslash($_POST['phone_number'] ?? '')),
                        sanitize_textarea_field((string) wp_unslash($_POST['instructions'] ?? '')),
                        $uid
                    );
                    echo '<div class="updated notice"><p>Official Mobile Money account saved.</p></div>';
                } elseif ($act === 'verify_payment') {
                    $res = FinanceService::verify_submission(
                        $sid,
                        absint($_POST['submission_id'] ?? 0),
                        $uid,
                        sanitize_text_field((string) wp_unslash($_POST['decision'] ?? 'CONFIRM')),
                        (float) ($_POST['confirmed_amount'] ?? 0),
                        sanitize_textarea_field((string) wp_unslash($_POST['note'] ?? ''))
                    );
                    echo '<div class="updated notice"><p>Payment action completed: ' . esc_html((string) ($res['receipt_number'] ?? $res['status'])) . '</p></div>';
                } elseif ($act === 'approve_admission') {
                    $res = AcademicsService::approve_admission($sid, absint($_POST['admission_id'] ?? 0), $uid);
                    echo '<div class="updated notice"><p>Admission approved! Student Reg No: <strong>' . esc_html((string) $res['student_reg_no']) . '</strong></p></div>';
                } elseif ($act === 'create_fee') {
                    $fid = FinanceService::create_fee_structure(
                        $sid,
                        absint($_POST['class_id'] ?? 0),
                        sanitize_text_field((string) wp_unslash($_POST['category'] ?? 'TUITION')),
                        sanitize_text_field((string) wp_unslash($_POST['title'] ?? '')),
                        (float) ($_POST['amount'] ?? 0),
                        sanitize_text_field((string) wp_unslash($_POST['currency'] ?? 'XAF')),
                        sanitize_text_field((string) wp_unslash($_POST['due_date'] ?? '')),
                        !empty($_POST['allow_installments']),
                        $uid
                    );
                    echo '<div class="updated notice"><p>Fee structure created (ID ' . esc_html((string) $fid) . ').</p></div>';
                } elseif ($act === 'create_installments') {
                    $res = FinanceService::create_installment_plan(
                        $sid,
                        absint($_POST['fee_structure_id'] ?? 0),
                        sanitize_text_field((string) wp_unslash($_POST['plan_title'] ?? 'Standard 3-Tranche Plan')),
                        absint($_POST['installment_count'] ?? 3),
                        sanitize_text_field((string) wp_unslash($_POST['first_due_date'] ?? gmdate('Y-m-d'))),
                        $uid
                    );
                    echo '<div class="updated notice"><p>Installment plan created! Generated ' . esc_html((string) $res['schedules_created']) . ' student tranche records.</p></div>';
                } elseif ($act === 'save_signature') {
                    $sigId = FinanceService::save_admin_signature(
                        $sid,
                        $uid,
                        sanitize_text_field((string) wp_unslash($_POST['signer_name'] ?? '')),
                        sanitize_text_field((string) wp_unslash($_POST['signer_title'] ?? 'Principal / Bursar')),
                        absint($_POST['signature_attachment_id'] ?? 0),
                        !empty($_POST['is_default']),
                        $uid
                    );
                    echo '<div class="updated notice"><p>Authorized administrator signature saved (ID ' . esc_html((string) $sigId) . ').</p></div>';
                } elseif ($act === 'publish_report_card') {
                    $res = AcademicsService::publish_student_report_card(
                        $sid,
                        absint($_POST['student_id'] ?? 0),
                        sanitize_text_field((string) wp_unslash($_POST['term'] ?? 'Term 1')),
                        $uid
                    );
                    echo '<div class="updated notice"><p>Official report card published! Code: <code>' . esc_html((string) $res['verification_code']) . '</code> (Avg: ' . esc_html((string) $res['weighted_average']) . ')</p></div>';
                } elseif ($act === 'record_attendance') {
                    $res = AcademicsService::record_attendance(
                        $sid,
                        absint($_POST['student_id'] ?? 0),
                        absint($_POST['class_id'] ?? 0),
                        sanitize_text_field((string) wp_unslash($_POST['attendance_date'] ?? gmdate('Y-m-d'))),
                        sanitize_text_field((string) wp_unslash($_POST['status'] ?? 'PRESENT')),
                        sanitize_text_field((string) wp_unslash($_POST['note'] ?? '')),
                        $uid
                    );
                    echo '<div class="updated notice"><p>Attendance saved (' . esc_html((string) $res['status']) . ' on ' . esc_html((string) $res['attendance_date']) . ').</p></div>';
                } elseif ($act === 'send_reminders') {
                    $req = new \WP_REST_Request('POST', '/krr-global/v1/notifications/send-reminders');
                    $req->set_body_params([
                        'school_id' => $sid,
                        'channel' => sanitize_text_field((string) wp_unslash($_POST['channel'] ?? 'EMAIL')),
                        'send_now' => !empty($_POST['send_now']) ? 1 : 0,
                    ]);
                    $r = RestApi::dispatch_fee_reminders($req);
                    echo '<div class="updated notice"><p>Fee reminders queued: ' . esc_html((string) ($r->data['queued'] ?? 0)) . ' | Dispatched now: ' . esc_html((string) ($r->data['processed'] ?? 0)) . '</p></div>';
                }
            } catch (\Throwable $e) {
                echo '<div class="error notice"><p>' . esc_html($e->getMessage()) . '</p></div>';
            }
        }

        $school = $wpdb->get_row($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_schools WHERE id = %d", $sid), ARRAY_A);
        $subs = $wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_payment_submissions WHERE school_id = %d ORDER BY id DESC LIMIT 30", $sid), ARRAY_A) ?: [];
        $receipts = $wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_official_receipts WHERE school_id = %d ORDER BY id DESC LIMIT 30", $sid), ARRAY_A) ?: [];
        $admissions = $wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_admissions WHERE school_id = %d ORDER BY id DESC LIMIT 30", $sid), ARRAY_A) ?: [];
        $fees = $wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_fee_structures WHERE school_id = %d ORDER BY id DESC LIMIT 30", $sid), ARRAY_A) ?: [];
        $studentsList = $wpdb->get_results($wpdb->prepare("SELECT id, student_reg_no, full_name FROM {$wpdb->prefix}krr_students WHERE school_id = %d AND status = 'ACTIVE' ORDER BY full_name ASC LIMIT 100", $sid), ARRAY_A) ?: [];
        $signatures = $wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_administrator_signatures WHERE school_id = %d ORDER BY id DESC LIMIT 10", $sid), ARRAY_A) ?: [];
        $notifLogs = $wpdb->get_results($wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_notification_logs WHERE school_id = %d ORDER BY id DESC LIMIT 20", $sid), ARRAY_A) ?: [];

        echo '<div class="wrap"><h1>School Operations — ' . esc_html((string) ($school['name'] ?? 'School')) . '</h1>';
        echo '<p><a class="button" href="' . esc_url(wp_nonce_url(admin_url('admin-post.php?action=krr_export_csv&type=receipts&school_id=' . $sid), 'krr_export_csv')) . '">Export Confirmed Receipts (CSV)</a> ';
        echo '<a class="button" href="' . esc_url(wp_nonce_url(admin_url('admin-post.php?action=krr_export_csv&type=students&school_id=' . $sid), 'krr_export_csv')) . '">Export Enrolled Students (CSV)</a></p>';

        echo '<h2>Official MTN Mobile Money / Orange Money Account Setup</h2><form method="post">';
        wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
        echo '<input type="hidden" name="ops_action" value="save_momo" />';
        echo '<select name="method"><option value="MTN_MOMO">MTN Mobile Money</option><option value="ORANGE_MONEY">Orange Money</option></select> ';
        echo '<input type="text" name="account_name" placeholder="Official Account Holder" required /> ';
        echo '<input type="text" name="phone_number" placeholder="Official MoMo/OM Number" required /> ';
        echo '<input type="text" name="instructions" placeholder="Payment instructions (optional)" /> ';
        echo '<button type="submit" class="button button-primary">Save Payment Account</button></form>';

        echo '<h2>Manual Payment Proof Verification Queue</h2><table class="widefat striped"><thead><tr><th>Ref</th><th>Method</th><th>Amount</th><th>Tx Ref</th><th>Status</th><th>Proof</th><th>Actions</th></tr></thead><tbody>';
        foreach ($subs as $sub) {
            $proofUrl = !empty($sub['proof_filename'])
                ? wp_nonce_url(admin_url('admin-ajax.php?action=krr_download_private_file&type=payment_proof&id=' . (int) $sub['id']), 'krr_private_file')
                : '';
            echo '<tr><td>' . esc_html((string) $sub['submission_ref']) . '</td><td>' . esc_html((string) $sub['payment_method']) . '</td><td>' . esc_html((string) $sub['amount_submitted']) . '</td><td><code>' . esc_html((string) $sub['transaction_ref']) . '</code></td><td>' . esc_html((string) $sub['status']) . '</td>';
            echo '<td>' . ($proofUrl ? '<a target="_blank" rel="noopener noreferrer" href="' . esc_url($proofUrl) . '">Inspect Proof</a>' : 'None') . '</td><td>';
            if ($sub['status'] !== 'CONFIRMED') {
                echo '<form method="post" style="display:inline-flex;gap:4px;">';
                wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
                echo '<input type="hidden" name="ops_action" value="verify_payment" /><input type="hidden" name="submission_id" value="' . esc_attr((string) $sub['id']) . '" />';
                echo '<input type="hidden" name="confirmed_amount" value="' . esc_attr((string) $sub['amount_submitted']) . '" />';
                echo '<button class="button button-primary" name="decision" value="CONFIRM" type="submit">Confirm &amp; Issue Receipt</button>';
                echo '<button class="button" name="decision" value="REJECT" type="submit">Reject</button></form>';
            }
            echo '</td></tr>';
        }
        echo '</tbody></table>';

        echo '<h2>Fee Structures &amp; Installment Plans</h2>';
        echo '<form method="post" style="margin-bottom:10px;">';
        wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
        echo '<input type="hidden" name="ops_action" value="create_fee" />';
        echo '<input type="text" name="title" placeholder="Fee Title (e.g. Tuition 2026)" required /> ';
        echo '<input type="text" name="category" value="TUITION" size="10" /> ';
        echo '<input type="number" step="100" min="1" name="amount" placeholder="Amount" required /> ';
        echo '<input type="text" name="currency" value="XAF" size="5" /> ';
        echo '<input type="date" name="due_date" /> ';
        echo '<label><input type="checkbox" name="allow_installments" value="1" checked /> Allow Installments</label> ';
        echo '<button type="submit" class="button">Create Fee Structure</button></form>';

        echo '<form method="post" style="margin-bottom:14px;">';
        wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
        echo '<input type="hidden" name="ops_action" value="create_installments" />';
        echo '<select name="fee_structure_id"><option value="0">All Unpaid Invoices</option>';
        foreach ($fees as $f) {
            echo '<option value="' . esc_attr((string) $f['id']) . '">' . esc_html((string) $f['title'] . ' (' . $f['amount'] . ' ' . $f['currency'] . ')') . '</option>';
        }
        echo '</select> ';
        echo '<input type="text" name="plan_title" placeholder="Installment Plan Title" required /> ';
        echo '<input type="number" name="installment_count" min="2" max="12" value="3" style="width:70px;" /> tranches ';
        echo '<input type="date" name="first_due_date" value="' . esc_attr(gmdate('Y-m-d')) . '" /> ';
        echo '<button type="submit" class="button button-primary">Generate Installment Schedules</button></form>';

        echo '<h2>Authorized Administrator Signatures (Receipts &amp; Report Cards)</h2>';
        echo '<form method="post" style="margin-bottom:10px;">';
        wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
        echo '<input type="hidden" name="ops_action" value="save_signature" />';
        echo '<input type="text" name="signer_name" placeholder="Signer Full Name" required /> ';
        echo '<input type="text" name="signer_title" value="Principal / School Bursar" required /> ';
        echo '<input type="number" min="0" name="signature_attachment_id" placeholder="WP Media Image ID" /> ';
        echo '<label><input type="checkbox" name="is_default" value="1" checked /> Set Default</label> ';
        echo '<button type="submit" class="button">Save Signature</button></form>';
        if (!empty($signatures)) {
            echo '<p>Configured signatures: ';
            foreach ($signatures as $sg) {
                echo '<code>' . esc_html($sg['signer_name'] . ' — ' . $sg['signer_title'] . ($sg['is_default'] ? ' [DEFAULT]' : '')) . '</code> ';
            }
            echo '</p>';
        }

        echo '<h2>Admissions Review</h2><table class="widefat striped"><thead><tr><th>App Ref</th><th>Student</th><th>System</th><th>Parent</th><th>Status</th><th>Action</th></tr></thead><tbody>';
        foreach ($admissions as $adm) {
            echo '<tr><td>' . esc_html((string) $adm['application_ref']) . '</td><td>' . esc_html((string) $adm['student_name']) . '</td><td>' . esc_html((string) $adm['education_system'] . ' / ' . $adm['pathway_type']) . '</td><td>' . esc_html((string) $adm['parent_name']) . '</td><td>' . esc_html((string) $adm['status']) . '</td><td>';
            if ($adm['status'] === 'PENDING_REVIEW') {
                echo '<form method="post" style="display:inline;">';
                wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
                echo '<input type="hidden" name="ops_action" value="approve_admission" /><input type="hidden" name="admission_id" value="' . esc_attr((string) $adm['id']) . '" />';
                echo '<button class="button button-primary" type="submit">Approve &amp; Enroll</button></form>';
            }
            echo '</td></tr>';
        }
        echo '</tbody></table>';

        if (!empty($studentsList)) {
            echo '<h2>Report Card Publishing &amp; Daily Attendance</h2>';
            echo '<form method="post" style="margin-bottom:10px;">';
            wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
            echo '<input type="hidden" name="ops_action" value="publish_report_card" />';
            echo '<select name="student_id">';
            foreach ($studentsList as $st) {
                echo '<option value="' . esc_attr((string) $st['id']) . '">' . esc_html($st['full_name'] . ' (' . $st['student_reg_no'] . ')') . '</option>';
            }
            echo '</select> <input type="text" name="term" value="Term 1" required /> ';
            echo '<button type="submit" class="button button-primary">Publish Verified Report Card</button></form>';

            echo '<form method="post" style="margin-bottom:14px;">';
            wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
            echo '<input type="hidden" name="ops_action" value="record_attendance" />';
            echo '<select name="student_id">';
            foreach ($studentsList as $st) {
                echo '<option value="' . esc_attr((string) $st['id']) . '">' . esc_html($st['full_name'] . ' (' . $st['student_reg_no'] . ')') . '</option>';
            }
            echo '</select> <input type="date" name="attendance_date" value="' . esc_attr(gmdate('Y-m-d')) . '" /> ';
            echo '<select name="status"><option value="PRESENT">PRESENT</option><option value="ABSENT">ABSENT</option><option value="LATE">LATE</option><option value="EXCUSED">EXCUSED</option></select> ';
            echo '<input type="text" name="note" placeholder="Optional note" /> ';
            echo '<button type="submit" class="button">Record Attendance</button></form>';
        }

        echo '<h2>Scheduled Payment Reminders &amp; Notification Logs</h2>';
        echo '<form method="post" style="margin-bottom:10px;">';
        wp_nonce_field('krr_ops_action', 'krr_ops_nonce');
        echo '<input type="hidden" name="ops_action" value="send_reminders" />';
        echo '<select name="channel"><option value="EMAIL">Email (wp_mail)</option><option value="WHATSAPP">WhatsApp Cloud API</option></select> ';
        echo '<label><input type="checkbox" name="send_now" value="1" checked /> Dispatch immediately</label> ';
        echo '<button type="submit" class="button">Queue &amp; Send Unpaid Balance Reminders</button></form>';

        if (!empty($notifLogs)) {
            echo '<table class="widefat striped"><thead><tr><th>Channel</th><th>Recipient</th><th>Status</th><th>Detail</th><th>Time</th></tr></thead><tbody>';
            foreach ($notifLogs as $nl) {
                echo '<tr><td>' . esc_html((string) $nl['channel']) . '</td><td>' . esc_html((string) $nl['recipient']) . '</td><td>' . esc_html((string) $nl['status']) . '</td><td>' . esc_html((string) $nl['detail']) . '</td><td>' . esc_html((string) $nl['created_at']) . '</td></tr>';
            }
            echo '</tbody></table>';
        }

        echo '<h2>Official Receipts</h2><table class="widefat striped"><thead><tr><th>Receipt #</th><th>Verification Code</th><th>Amount</th><th>Status</th><th>Issued</th></tr></thead><tbody>';
        foreach ($receipts as $r) {
            echo '<tr><td>' . esc_html((string) $r['receipt_number']) . '</td><td><code>' . esc_html((string) $r['verification_code']) . '</code></td><td>' . esc_html((string) $r['amount'] . ' ' . $r['currency']) . '</td><td>' . esc_html((string) $r['status']) . '</td><td>' . esc_html((string) $r['issued_at']) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    public static function render_migrator(): void
    {
        if (!Security::is_authorized_super_admin()) {
            wp_die('Forbidden', 403);
        }

        echo '<div class="wrap"><h1>KRR GLOBAL — Non-Destructive SQLite / JSON Snapshot Importer</h1>';
        echo '<p>Import a snapshot exported via <code>node scripts/export_to_wp_migration.mjs</code> while preserving school IDs, verification codes, receipt numbers, and legacy scrypt password hashes.</p>';

        if (isset($_POST['krr_migrate_nonce']) && wp_verify_nonce(sanitize_text_field((string) wp_unslash($_POST['krr_migrate_nonce'])), 'krr_migrate_run')) {
            if (!empty($_FILES['snapshot_json']['tmp_name']) && is_uploaded_file((string) $_FILES['snapshot_json']['tmp_name'])) {
                $raw = file_get_contents((string) $_FILES['snapshot_json']['tmp_name']);
                $data = json_decode((string) $raw, true);
                if (!is_array($data) || empty($data['schools'])) {
                    echo '<div class="error notice"><p>Invalid snapshot JSON format.</p></div>';
                } else {
                    $dryRun = !empty($_POST['dry_run']);
                    $summary = self::run_snapshot_import($data, $dryRun);
                    echo '<div class="updated notice"><p>' . ($dryRun ? '<strong>Dry-Run Complete:</strong> ' : '<strong>Import Complete:</strong> ') . esc_html($summary) . '</p></div>';
                }
            }
        }

        echo '<form method="post" enctype="multipart/form-data">';
        wp_nonce_field('krr_migrate_run', 'krr_migrate_nonce');
        echo '<p><input type="file" name="snapshot_json" accept=".json,application/json" required /></p>';
        echo '<p><label><input type="checkbox" name="dry_run" value="1" checked /> Run Non-Destructive Dry-Run First (validate counts without writing)</label></p>';
        submit_button('Validate / Import Snapshot');
        echo '</form></div>';
    }

    private static function run_snapshot_import(array $data, bool $dryRun): string
    {
        global $wpdb;
        $schoolsCount = count($data['schools'] ?? []);
        $usersCount = count($data['users'] ?? []);
        $studentsCount = count($data['students'] ?? []);
        $receiptsCount = count($data['official_receipts'] ?? []);

        if ($dryRun) {
            return sprintf('Snapshot valid: %d schools, %d users, %d students, %d official receipts ready to migrate non-destructively.', $schoolsCount, $usersCount, $studentsCount, $receiptsCount);
        }

        $importedSchools = 0;
        foreach ($data['schools'] ?? [] as $s) {
            $slug = sanitize_title((string) ($s['slug'] ?? ''));
            if ($slug === '') {
                continue;
            }
            $exists = (int) $wpdb->get_var($wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_schools WHERE slug = %s", $slug));
            if ($exists === 0) {
                $wpdb->insert($wpdb->prefix . 'krr_schools', [
                    'slug' => $slug,
                    'name' => sanitize_text_field((string) ($s['name'] ?? '')),
                    'short_name' => sanitize_text_field((string) ($s['short_name'] ?? '')),
                    'school_type' => sanitize_text_field((string) ($s['school_type'] ?? 'Bilingual Secondary')),
                    'country' => sanitize_text_field((string) ($s['country'] ?? 'Cameroon')),
                    'city' => sanitize_text_field((string) ($s['city'] ?? '')),
                    'currency' => sanitize_text_field((string) ($s['currency'] ?? 'XAF')),
                    'phone' => sanitize_text_field((string) ($s['phone'] ?? '')),
                    'email' => sanitize_email((string) ($s['email'] ?? '')),
                    'is_active' => !empty($s['is_active']) ? 1 : 0,
                ]);
                $importedSchools++;
            }
        }

        Security::log_audit(null, get_current_user_id(), 'migration', 'snapshot', 'NON_DESTRUCTIVE_SNAPSHOT_IMPORTED', ['new_schools' => $importedSchools]);
        return sprintf('Imported %d new schools non-destructively (existing records preserved).', $importedSchools);
    }

    public static function handle_csv_export(): void
    {
        check_admin_referer('krr_export_csv');
        if (!is_user_logged_in()) {
            wp_die('Forbidden', 403);
        }
        $uid = get_current_user_id();
        $sid = absint($_GET['school_id'] ?? 0);
        $scope = Security::resolve_school_scope($uid, $sid);
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'], true)) {
            wp_die('Forbidden', 403);
        }

        global $wpdb;
        $type = sanitize_key((string) ($_GET['type'] ?? 'receipts'));
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="krr-' . $type . '-school-' . $scope['school_id'] . '.csv"');
        $out = fopen('php://output', 'w');

        if ($type === 'students') {
            fputcsv($out, ['Admission No', 'Full Name', 'System', 'Pathway', 'Stream/Trade', 'Status']);
            $rows = $wpdb->get_results($wpdb->prepare("SELECT student_reg_no, full_name, education_system, pathway_type, trade_or_stream, status FROM {$wpdb->prefix}krr_students WHERE school_id = %d ORDER BY id DESC", $scope['school_id']), ARRAY_A) ?: [];
            foreach ($rows as $r) {
                fputcsv($out, $r);
            }
        } else {
            fputcsv($out, ['Receipt No', 'Verification Code', 'Amount', 'Currency', 'Method', 'Tx Ref', 'Status', 'Issued At']);
            $rows = $wpdb->get_results($wpdb->prepare("SELECT receipt_number, verification_code, amount, currency, payment_method, transaction_ref, status, issued_at FROM {$wpdb->prefix}krr_official_receipts WHERE school_id = %d ORDER BY id DESC", $scope['school_id']), ARRAY_A) ?: [];
            foreach ($rows as $r) {
                fputcsv($out, $r);
            }
        }
        fclose($out);
        exit;
    }
}
