<?php
/**
 * Safe uninstall procedure for KRR GLOBAL School Management.
 * Data preservation is the default: relational tables and private financial/student files
 * are NEVER deleted unless the administrator explicitly opted in via Settings.
 */

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

$purgeData = (bool) get_option('krr_global_purge_on_uninstall', false);

if (!$purgeData) {
    // Preserve all schools, students, payments, receipts, and audit logs.
    return;
}

global $wpdb;

$tables = [
    'krr_schema_migrations',
    'krr_notification_logs',
    'krr_scheduled_reminders',
    'krr_administrator_signatures',
    'krr_installment_schedules',
    'krr_installment_plans',
    'krr_audit_logs',
    'krr_announcements',
    'krr_attendance',
    'krr_assessments',
    'krr_report_cards',
    'krr_refund_records',
    'krr_official_receipts',
    'krr_financial_ledger',
    'krr_payment_transactions',
    'krr_payment_submissions',
    'krr_student_invoices',
    'krr_fee_structures',
    'krr_school_payment_accounts',
    'krr_admissions',
    'krr_students',
    'krr_parents',
    'krr_teachers',
    'krr_subjects',
    'krr_classes',
    'krr_academic_years',
    'krr_school_memberships',
    'krr_saas_applications',
    'krr_saas_plans',
    'krr_schools',
];

foreach ($tables as $t) {
    $tableName = $wpdb->prefix . $t;
    // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
    $wpdb->query("DROP TABLE IF EXISTS `{$tableName}`");
}

$options = [
    'krr_global_db_version',
    'krr_global_data_mode',
    'krr_global_bridge_url',
    'krr_global_bridge_token',
    'krr_global_default_lang',
    'krr_global_setup_completed',
    'krr_global_platform_settings',
    'krr_global_purge_on_uninstall',
    'krr_global_enabled_modules',
    'krr_global_whatsapp_token',
    'krr_global_whatsapp_phone_id',
];

foreach ($options as $opt) {
    delete_option($opt);
}
