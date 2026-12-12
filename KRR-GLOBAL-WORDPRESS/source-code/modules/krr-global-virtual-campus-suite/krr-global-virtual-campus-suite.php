<?php
/**
 * Plugin Name: KRR GLOBAL Virtual Campus Suite (Optional Module)
 * Plugin URI: https://krrglobal.com
 * Description: Optional add-on for KRR GLOBAL School Management adding Library Books & Loans, School Transport Routes, and Boarding/Dormitory management tables and tenant-scoped directories.
 * Version: 2.0.0
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * Author: KRR GLOBAL
 * License: GPL-2.0-or-later
 * Text Domain: krr-global-virtual-campus
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

register_activation_hook(__FILE__, static function (): void {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();
    $p = $wpdb->prefix;

    dbDelta("CREATE TABLE {$p}krr_library_books (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        school_id BIGINT UNSIGNED NOT NULL,
        isbn VARCHAR(40) NOT NULL DEFAULT '',
        title VARCHAR(200) NOT NULL,
        author VARCHAR(160) NOT NULL DEFAULT '',
        copies_total INT NOT NULL DEFAULT 1,
        copies_available INT NOT NULL DEFAULT 1,
        PRIMARY KEY (id),
        KEY idx_school_book (school_id)
    ) {$charset};");

    dbDelta("CREATE TABLE {$p}krr_transport_routes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        school_id BIGINT UNSIGNED NOT NULL,
        route_name VARCHAR(160) NOT NULL,
        driver_name VARCHAR(160) NOT NULL DEFAULT '',
        fee_per_term DECIMAL(12,2) NOT NULL DEFAULT 0.00,
        currency VARCHAR(12) NOT NULL DEFAULT 'XAF',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        PRIMARY KEY (id),
        KEY idx_school_route (school_id)
    ) {$charset};");

    dbDelta("CREATE TABLE {$p}krr_boarding_dormitories (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        school_id BIGINT UNSIGNED NOT NULL,
        dorm_name VARCHAR(160) NOT NULL,
        gender VARCHAR(24) NOT NULL DEFAULT 'MIXED',
        capacity INT NOT NULL DEFAULT 40,
        matron_or_patron VARCHAR(160) NOT NULL DEFAULT '',
        PRIMARY KEY (id),
        KEY idx_school_dorm (school_id)
    ) {$charset};");
});

add_action('plugins_loaded', static function (): void {
    if (!defined('KRR_GLOBAL_VERSION')) {
        add_action('admin_notices', static function (): void {
            if (!current_user_can('activate_plugins')) {
                return;
            }
            echo '<div class="notice notice-warning"><p><strong>KRR GLOBAL Virtual Campus Suite:</strong> Please install and activate <em>KRR GLOBAL School Management</em> core plugin first.</p></div>';
        });
        return;
    }

    add_shortcode('krr_campus_facilities', static function ($atts): string {
        global $wpdb;
        $a = shortcode_atts(['school_id' => '0'], $atts);
        $sid = absint($a['school_id']);
        if ($sid <= 0) {
            return '<p>Specify <code>school_id</code> to display active transport routes and campus resources.</p>';
        }
        $routes = $wpdb->get_results($wpdb->prepare("SELECT route_name, fee_per_term, currency FROM {$wpdb->prefix}krr_transport_routes WHERE school_id = %d AND is_active = 1", $sid), ARRAY_A) ?: [];
        $books = (int) $wpdb->get_var($wpdb->prepare("SELECT COALESCE(SUM(copies_total),0) FROM {$wpdb->prefix}krr_library_books WHERE school_id = %d", $sid));
        $out = '<div class="krr-portal-card"><h4>Campus Services</h4><p>Library Catalog Copies: <strong>' . esc_html((string) $books) . '</strong></p>';
        if (!empty($routes)) {
            $out .= '<ul>';
            foreach ($routes as $r) {
                $out .= '<li>' . esc_html((string) $r['route_name'] . ' — ' . number_format((float) $r['fee_per_term'], 0) . ' ' . $r['currency']) . '</li>';
            }
            $out .= '</ul>';
        }
        return $out . '</div>';
    });
});
