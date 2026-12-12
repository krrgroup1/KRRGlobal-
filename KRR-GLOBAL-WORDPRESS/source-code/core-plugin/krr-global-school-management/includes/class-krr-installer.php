<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

final class Installer
{
    public static function activate(): void
    {
        $errors = krr_global_check_environment();
        if (!empty($errors)) {
            wp_die(
                esc_html(implode(' ', $errors)),
                'KRR GLOBAL Activation Error',
                ['back_link' => true]
            );
        }

        self::register_roles();
        self::run_migrations();
        self::ensure_private_storage();
        self::seed_defaults_if_empty();

        if (get_option('krr_global_data_mode', '') === '') {
            add_option('krr_global_data_mode', 'wordpress_native');
        }
        if (get_option('krr_global_default_lang', '') === '') {
            add_option('krr_global_default_lang', 'en');
        }
        if (get_option('krr_global_enabled_modules', '') === '') {
            add_option('krr_global_enabled_modules', [
                'admissions' => true,
                'fees' => true,
                'academics' => true,
                'report_cards' => true,
                'attendance' => true,
                'announcements' => true,
                'virtual_campus' => true,
            ]);
        }

        Content::register_post_types_and_rewrites();
        flush_rewrite_rules();

        if (!wp_next_scheduled('krr_global_hourly_reminders')) {
            wp_schedule_event(time() + 300, 'hourly', 'krr_global_hourly_reminders');
        }
    }

    public static function deactivate(): void
    {
        // Never drop tables or delete records on deactivation.
        wp_clear_scheduled_hook('krr_global_hourly_reminders');
        flush_rewrite_rules();
    }

    public static function maybe_upgrade(): void
    {
        $installed = (string) get_option('krr_global_db_version', '000');
        if (version_compare($installed, KRR_GLOBAL_DB_VERSION, '<')) {
            self::register_roles();
            self::run_migrations();
            self::ensure_private_storage();
        }
    }

    public static function register_roles(): void
    {
        $roles = [
            'krr_platform_super_admin' => ['Platform Super Admin (KRR GLOBAL)', ['read' => true, 'krr_manage_platform' => true, 'krr_manage_school' => true, 'krr_verify_payments' => true, 'krr_enter_marks' => true]],
            'krr_school_admin' => ['School Administrator (KRR GLOBAL)', ['read' => true, 'krr_manage_school' => true, 'krr_verify_payments' => true, 'krr_enter_marks' => true]],
            'krr_bursar' => ['School Bursar / Accountant', ['read' => true, 'krr_verify_payments' => true]],
            'krr_teacher' => ['Teacher (KRR GLOBAL)', ['read' => true, 'krr_enter_marks' => true]],
            'krr_student' => ['Student (KRR GLOBAL)', ['read' => true, 'krr_view_student_portal' => true]],
            'krr_parent' => ['Parent / Guardian (KRR GLOBAL)', ['read' => true, 'krr_view_parent_portal' => true]],
        ];

        foreach ($roles as $roleSlug => [$displayName, $caps]) {
            if (!get_role($roleSlug)) {
                add_role($roleSlug, $displayName, $caps);
            } else {
                $roleObj = get_role($roleSlug);
                if ($roleObj) {
                    foreach ($caps as $cap => $grant) {
                        if ($grant && !$roleObj->has_cap($cap)) {
                            $roleObj->add_cap($cap);
                        }
                    }
                }
            }
        }

        $adminRole = get_role('administrator');
        if ($adminRole) {
            foreach (['krr_manage_platform', 'krr_manage_school', 'krr_verify_payments', 'krr_enter_marks'] as $cap) {
                if (!$adminRole->has_cap($cap)) {
                    $adminRole->add_cap($cap);
                }
            }
        }
    }

    public static function ensure_private_storage(): string
    {
        $uploadDir = wp_upload_dir();
        $base = trailingslashit($uploadDir['basedir']) . 'krr-private';
        $subdirs = ['proofs', 'receipts', 'documents', 'branding', 'signatures', 'saas_proofs', 'exports'];

        if (!is_dir($base)) {
            wp_mkdir_p($base);
        }
        foreach ($subdirs as $sub) {
            $path = $base . '/' . $sub;
            if (!is_dir($path)) {
                wp_mkdir_p($path);
            }
        }

        $htaccess = $base . '/.htaccess';
        if (!is_file($htaccess)) {
            // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
            file_put_contents(
                $htaccess,
                "Options -Indexes\n<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Deny from all\n</IfModule>\n"
            );
        }

        $indexPhp = $base . '/index.php';
        if (!is_file($indexPhp)) {
            // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
            file_put_contents($indexPhp, "<?php http_response_code(403); exit;\n");
        }

        $webConfig = $base . '/web.config';
        if (!is_file($webConfig)) {
            // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents
            file_put_contents(
                $webConfig,
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<configuration><system.webServer><authorization><deny users=\"*\" /></authorization></system.webServer></configuration>\n"
            );
        }

        return $base;
    }

    public static function run_migrations(): void
    {
        global $wpdb;
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';

        $charset = $wpdb->get_charset_collate();
        $p = $wpdb->prefix;

        $migrationsTable = "{$p}krr_schema_migrations";
        dbDelta("CREATE TABLE {$migrationsTable} (
            version VARCHAR(64) NOT NULL,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (version)
        ) {$charset};");

        $appliedRows = $wpdb->get_col("SELECT version FROM {$migrationsTable}") ?: [];
        $applied = array_flip($appliedRows);

        $migrations = [
            '001_core_tenants_users' => static function () use ($p, $charset): void {
                dbDelta("CREATE TABLE {$p}krr_schools (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    slug VARCHAR(120) NOT NULL,
                    name VARCHAR(255) NOT NULL,
                    short_name VARCHAR(80) NOT NULL DEFAULT '',
                    school_type VARCHAR(80) NOT NULL DEFAULT 'Bilingual Secondary',
                    country VARCHAR(100) NOT NULL DEFAULT 'Cameroon',
                    city VARCHAR(120) NOT NULL DEFAULT '',
                    currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
                    address VARCHAR(255) NOT NULL DEFAULT '',
                    phone VARCHAR(60) NOT NULL DEFAULT '',
                    email VARCHAR(160) NOT NULL DEFAULT '',
                    website VARCHAR(255) NOT NULL DEFAULT '',
                    registration_number VARCHAR(120) NOT NULL DEFAULT '',
                    slogan VARCHAR(255) NOT NULL DEFAULT '',
                    logo_attachment_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    signature_attachment_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    education_systems_json LONGTEXT NULL,
                    subscription_status VARCHAR(40) NOT NULL DEFAULT 'ACTIVE',
                    subscription_plan_code VARCHAR(64) NOT NULL DEFAULT 'STARTER',
                    subscription_ends_at DATETIME NULL,
                    is_active TINYINT(1) NOT NULL DEFAULT 1,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_slug (slug),
                    KEY idx_active (is_active)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_school_memberships (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    wp_user_id BIGINT UNSIGNED NOT NULL,
                    school_role VARCHAR(48) NOT NULL,
                    teacher_code VARCHAR(64) NOT NULL DEFAULT '',
                    legacy_password_hash VARCHAR(255) NOT NULL DEFAULT '',
                    is_active TINYINT(1) NOT NULL DEFAULT 1,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_school_user (school_id, wp_user_id),
                    KEY idx_user (wp_user_id)
                ) {$charset};");
            },

            '002_academics_systems_trades' => static function () use ($p, $charset): void {
                dbDelta("CREATE TABLE {$p}krr_academic_years (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    name VARCHAR(64) NOT NULL,
                    is_current TINYINT(1) NOT NULL DEFAULT 0,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_year (school_id, is_current)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_classes (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    academic_year_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    name VARCHAR(120) NOT NULL,
                    education_system VARCHAR(32) NOT NULL DEFAULT 'ANGLOPHONE',
                    pathway_type VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
                    stream_or_trade VARCHAR(120) NOT NULL DEFAULT '',
                    level_order INT NOT NULL DEFAULT 1,
                    is_active TINYINT(1) NOT NULL DEFAULT 1,
                    PRIMARY KEY (id),
                    KEY idx_school_class (school_id, is_active)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_subjects (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    class_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    code VARCHAR(40) NOT NULL DEFAULT '',
                    name_en VARCHAR(160) NOT NULL,
                    name_fr VARCHAR(160) NOT NULL DEFAULT '',
                    coefficient DECIMAL(6,2) NOT NULL DEFAULT 1.00,
                    is_compulsory TINYINT(1) NOT NULL DEFAULT 1,
                    has_practical TINYINT(1) NOT NULL DEFAULT 0,
                    teacher_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    PRIMARY KEY (id),
                    KEY idx_school_subject (school_id, class_id)
                ) {$charset};");
            },

            '003_admissions_students_parents' => static function () use ($p, $charset): void {
                dbDelta("CREATE TABLE {$p}krr_parents (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    wp_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    full_name VARCHAR(180) NOT NULL,
                    email VARCHAR(160) NOT NULL,
                    phone VARCHAR(60) NOT NULL DEFAULT '',
                    whatsapp_number VARCHAR(60) NOT NULL DEFAULT '',
                    address VARCHAR(255) NOT NULL DEFAULT '',
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_parent (school_id, email)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_admissions (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    application_ref VARCHAR(64) NOT NULL,
                    student_name VARCHAR(180) NOT NULL,
                    dob DATE NULL,
                    gender VARCHAR(24) NOT NULL DEFAULT '',
                    previous_school VARCHAR(180) NOT NULL DEFAULT '',
                    education_system VARCHAR(32) NOT NULL DEFAULT 'ANGLOPHONE',
                    pathway_type VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
                    class_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    trade_or_stream VARCHAR(120) NOT NULL DEFAULT '',
                    parent_name VARCHAR(180) NOT NULL,
                    parent_email VARCHAR(160) NOT NULL,
                    parent_phone VARCHAR(60) NOT NULL,
                    document_path VARCHAR(255) NOT NULL DEFAULT '',
                    status VARCHAR(32) NOT NULL DEFAULT 'PENDING_REVIEW',
                    decision_note TEXT NULL,
                    reviewed_by BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    reviewed_at DATETIME NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_app_ref (application_ref),
                    KEY idx_school_adm (school_id, status)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_students (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    wp_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    parent_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    admission_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    student_reg_no VARCHAR(64) NOT NULL,
                    full_name VARCHAR(180) NOT NULL,
                    dob DATE NULL,
                    gender VARCHAR(24) NOT NULL DEFAULT '',
                    class_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    education_system VARCHAR(32) NOT NULL DEFAULT 'ANGLOPHONE',
                    pathway_type VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
                    trade_or_stream VARCHAR(120) NOT NULL DEFAULT '',
                    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_school_reg (school_id, student_reg_no),
                    KEY idx_school_student (school_id, class_id, status)
                ) {$charset};");
            },

            '004_fees_momo_ledger_receipts' => static function () use ($p, $charset): void {
                dbDelta("CREATE TABLE {$p}krr_school_payment_accounts (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    method VARCHAR(32) NOT NULL,
                    account_name VARCHAR(180) NOT NULL,
                    phone_number VARCHAR(64) NOT NULL,
                    instructions TEXT NULL,
                    is_active TINYINT(1) NOT NULL DEFAULT 1,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_school_method (school_id, method)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_fee_structures (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    class_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    academic_year_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    category VARCHAR(64) NOT NULL DEFAULT 'TUITION',
                    title VARCHAR(180) NOT NULL,
                    amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
                    due_date DATE NULL,
                    allow_installments TINYINT(1) NOT NULL DEFAULT 1,
                    PRIMARY KEY (id),
                    KEY idx_school_fee (school_id, class_id)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_student_invoices (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    fee_structure_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    invoice_number VARCHAR(64) NOT NULL,
                    title VARCHAR(180) NOT NULL,
                    total_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    confirmed_paid DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
                    due_date DATE NULL,
                    status VARCHAR(32) NOT NULL DEFAULT 'UNPAID',
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_inv (school_id, invoice_number),
                    KEY idx_student_inv (school_id, student_id, status)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_payment_submissions (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    invoice_id BIGINT UNSIGNED NOT NULL,
                    parent_wp_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    submission_ref VARCHAR(64) NOT NULL,
                    payment_method VARCHAR(32) NOT NULL,
                    amount_submitted DECIMAL(14,2) NOT NULL,
                    sender_number VARCHAR(64) NOT NULL,
                    receiving_account_number VARCHAR(64) NOT NULL,
                    transaction_ref VARCHAR(120) NOT NULL,
                    transaction_date VARCHAR(64) NOT NULL,
                    proof_filename VARCHAR(255) NOT NULL DEFAULT '',
                    proof_mime VARCHAR(80) NOT NULL DEFAULT '',
                    status VARCHAR(48) NOT NULL DEFAULT 'PENDING_ADMINISTRATOR_VERIFICATION',
                    reviewer_note TEXT NULL,
                    reviewed_by BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    reviewed_at DATETIME NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_sub_ref (submission_ref),
                    KEY idx_school_sub (school_id, status, transaction_ref)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_payment_transactions (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    submission_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    invoice_id BIGINT UNSIGNED NOT NULL,
                    transaction_ref VARCHAR(120) NOT NULL,
                    payment_method VARCHAR(32) NOT NULL,
                    amount_confirmed DECIMAL(14,2) NOT NULL,
                    currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
                    confirmed_by BIGINT UNSIGNED NOT NULL,
                    confirmed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_tx_ref (school_id, payment_method, transaction_ref),
                    UNIQUE KEY uniq_tx_sub (submission_id)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_financial_ledger (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    invoice_id BIGINT UNSIGNED NOT NULL,
                    transaction_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    entry_type VARCHAR(32) NOT NULL,
                    amount DECIMAL(14,2) NOT NULL,
                    description VARCHAR(255) NOT NULL,
                    created_by BIGINT UNSIGNED NOT NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_ledger (school_id, student_id)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_official_receipts (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    transaction_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    receipt_number VARCHAR(64) NOT NULL,
                    verification_code VARCHAR(64) NOT NULL,
                    amount DECIMAL(14,2) NOT NULL,
                    currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
                    amount_in_words VARCHAR(255) NOT NULL DEFAULT '',
                    previous_balance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    remaining_balance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    payment_method VARCHAR(32) NOT NULL,
                    transaction_ref VARCHAR(120) NOT NULL,
                    issued_by_name VARCHAR(180) NOT NULL DEFAULT '',
                    issued_by_title VARCHAR(120) NOT NULL DEFAULT 'School Bursar',
                    status VARCHAR(24) NOT NULL DEFAULT 'ISSUED',
                    issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_rcp_no (receipt_number),
                    UNIQUE KEY uniq_ver_code (verification_code),
                    KEY idx_school_rcp (school_id, student_id)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_refund_records (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    transaction_id BIGINT UNSIGNED NOT NULL,
                    receipt_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    amount DECIMAL(14,2) NOT NULL,
                    reason TEXT NOT NULL,
                    processed_by BIGINT UNSIGNED NOT NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_ref (school_id, transaction_id)
                ) {$charset};");
            },

            '005_exams_marks_report_cards' => static function () use ($p, $charset): void {
                dbDelta("CREATE TABLE {$p}krr_assessments (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    academic_year_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    term VARCHAR(48) NOT NULL DEFAULT 'Term 1',
                    student_id BIGINT UNSIGNED NOT NULL,
                    class_id BIGINT UNSIGNED NOT NULL,
                    subject_id BIGINT UNSIGNED NOT NULL,
                    ca_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    practical_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    exam_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    total_score DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    max_score DECIMAL(6,2) NOT NULL DEFAULT 20.00,
                    coefficient DECIMAL(6,2) NOT NULL DEFAULT 1.00,
                    teacher_remark VARCHAR(255) NOT NULL DEFAULT '',
                    status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
                    teacher_wp_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    approved_by BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_mark (school_id, term, student_id, subject_id),
                    KEY idx_school_marks (school_id, class_id, term, status)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_report_cards (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    class_id BIGINT UNSIGNED NOT NULL,
                    term VARCHAR(48) NOT NULL,
                    verification_code VARCHAR(64) NOT NULL,
                    weighted_average DECIMAL(6,2) NOT NULL DEFAULT 0.00,
                    total_coefficient DECIMAL(8,2) NOT NULL DEFAULT 0.00,
                    subject_count INT NOT NULL DEFAULT 0,
                    snapshot_json LONGTEXT NULL,
                    snapshot_hash CHAR(64) NOT NULL DEFAULT '',
                    status VARCHAR(24) NOT NULL DEFAULT 'VALID',
                    published_by BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    issued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_rc_code (verification_code),
                    KEY idx_school_rc (school_id, student_id, term)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_attendance (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    class_id BIGINT UNSIGNED NOT NULL,
                    attendance_date DATE NOT NULL,
                    status VARCHAR(24) NOT NULL DEFAULT 'PRESENT',
                    note VARCHAR(255) NOT NULL DEFAULT '',
                    recorded_by BIGINT UNSIGNED NOT NULL,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_att (school_id, student_id, attendance_date)
                ) {$charset};");
            },

            '006_saas_modules_audit_logs' => static function () use ($p, $charset): void {
                dbDelta("CREATE TABLE {$p}krr_saas_plans (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    code VARCHAR(48) NOT NULL,
                    name_en VARCHAR(120) NOT NULL,
                    name_fr VARCHAR(120) NOT NULL,
                    billing_period VARCHAR(32) NOT NULL DEFAULT 'ANNUAL',
                    duration_days INT NOT NULL DEFAULT 365,
                    price DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
                    max_students INT NOT NULL DEFAULT 500,
                    max_staff INT NOT NULL DEFAULT 40,
                    is_active TINYINT(1) NOT NULL DEFAULT 1,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_plan_code (code)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_saas_applications (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    application_number VARCHAR(64) NOT NULL,
                    school_name VARCHAR(255) NOT NULL,
                    school_type VARCHAR(80) NOT NULL DEFAULT 'Bilingual Secondary',
                    country VARCHAR(100) NOT NULL DEFAULT 'Cameroon',
                    city VARCHAR(120) NOT NULL DEFAULT '',
                    admin_name VARCHAR(180) NOT NULL,
                    admin_email VARCHAR(160) NOT NULL,
                    admin_phone VARCHAR(60) NOT NULL,
                    plan_code VARCHAR(48) NOT NULL DEFAULT 'STARTER',
                    payment_method VARCHAR(32) NOT NULL DEFAULT 'MTN_MOMO',
                    transaction_ref VARCHAR(120) NOT NULL DEFAULT '',
                    amount_submitted DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    proof_filename VARCHAR(255) NOT NULL DEFAULT '',
                    status VARCHAR(32) NOT NULL DEFAULT 'PENDING_REVIEW',
                    review_note TEXT NULL,
                    created_school_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    UNIQUE KEY uniq_saas_app (application_number)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_announcements (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    title VARCHAR(255) NOT NULL,
                    body TEXT NOT NULL,
                    is_public TINYINT(1) NOT NULL DEFAULT 0,
                    created_by BIGINT UNSIGNED NOT NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_ann (school_id, is_public)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_audit_logs (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NULL,
                    actor_wp_user_id BIGINT UNSIGNED NULL,
                    entity_type VARCHAR(64) NOT NULL,
                    entity_id VARCHAR(64) NOT NULL,
                    action VARCHAR(96) NOT NULL,
                    details_json LONGTEXT NULL,
                    ip_address VARCHAR(64) NOT NULL DEFAULT '',
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_audit (school_id, action, created_at)
                ) {$charset};");
            },

            '007_parity_installments_signatures_notifications' => static function () use ($p, $charset): void {
                dbDelta("CREATE TABLE {$p}krr_installment_plans (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    fee_structure_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    title VARCHAR(180) NOT NULL,
                    installment_count INT NOT NULL DEFAULT 3,
                    currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
                    is_active TINYINT(1) NOT NULL DEFAULT 1,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_plan (school_id, fee_structure_id)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_installment_schedules (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    plan_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL,
                    invoice_id BIGINT UNSIGNED NOT NULL,
                    installment_number INT NOT NULL,
                    due_date DATE NOT NULL,
                    amount_due DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    amount_paid DECIMAL(14,2) NOT NULL DEFAULT 0.00,
                    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
                    PRIMARY KEY (id),
                    KEY idx_school_sched (school_id, student_id, invoice_id)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_administrator_signatures (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    wp_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    signer_name VARCHAR(180) NOT NULL,
                    signer_title VARCHAR(120) NOT NULL DEFAULT 'Principal / Bursar',
                    signature_attachment_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    is_default TINYINT(1) NOT NULL DEFAULT 1,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_sig (school_id, is_default)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_scheduled_reminders (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    student_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
                    channel VARCHAR(24) NOT NULL DEFAULT 'EMAIL',
                    recipient VARCHAR(160) NOT NULL,
                    subject VARCHAR(180) NOT NULL DEFAULT 'Fee Reminder',
                    message TEXT NOT NULL,
                    scheduled_for DATETIME NOT NULL,
                    status VARCHAR(32) NOT NULL DEFAULT 'SCHEDULED',
                    sent_at DATETIME NULL,
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_rem (school_id, status, scheduled_for)
                ) {$charset};");

                dbDelta("CREATE TABLE {$p}krr_notification_logs (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    school_id BIGINT UNSIGNED NOT NULL,
                    channel VARCHAR(24) NOT NULL,
                    recipient VARCHAR(160) NOT NULL,
                    subject VARCHAR(180) NOT NULL DEFAULT '',
                    status VARCHAR(32) NOT NULL,
                    detail VARCHAR(255) NOT NULL DEFAULT '',
                    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (id),
                    KEY idx_school_notif (school_id, channel, status)
                ) {$charset};");
            },
        ];

        foreach ($migrations as $version => $runner) {
            if (!isset($applied[$version])) {
                $runner();
                $wpdb->insert($migrationsTable, ['version' => $version]);
            }
        }

        update_option('krr_global_db_version', KRR_GLOBAL_DB_VERSION);
    }

    public static function seed_defaults_if_empty(): void
    {
        global $wpdb;
        $plansTable = $wpdb->prefix . 'krr_saas_plans';
        $count = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$plansTable}");
        if ($count === 0) {
            $wpdb->insert($plansTable, [
                'code' => 'STARTER',
                'name_en' => 'Starter School Plan',
                'name_fr' => 'Forfait École Starter',
                'billing_period' => 'ANNUAL',
                'duration_days' => 365,
                'price' => 150000,
                'currency' => 'XAF',
                'max_students' => 350,
                'max_staff' => 30,
                'is_active' => 1,
            ]);
            $wpdb->insert($plansTable, [
                'code' => 'STANDARD_PRO',
                'name_en' => 'Standard Multi-System Plan',
                'name_fr' => 'Forfait Multi-Système Pro',
                'billing_period' => 'ANNUAL',
                'duration_days' => 365,
                'price' => 300000,
                'currency' => 'XAF',
                'max_students' => 1200,
                'max_staff' => 90,
                'is_active' => 1,
            ]);
        }
    }
}
