<?php
/**
 * Plugin Name: KRR GLOBAL Report Card Integrity Scanner (Optional Module)
 * Plugin URI: https://krrglobal.com
 * Description: Optional add-on providing SHA-256 report card snapshot verification and public document authenticity checks for KRR GLOBAL School Management.
 * Version: 2.0.0
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * Author: KRR GLOBAL
 * License: GPL-2.0-or-later
 * Text Domain: krr-global-report-card-scanner
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

add_action('plugins_loaded', static function (): void {
    if (!defined('KRR_GLOBAL_VERSION')) {
        add_action('admin_notices', static function (): void {
            if (!current_user_can('activate_plugins')) {
                return;
            }
            echo '<div class="notice notice-warning"><p><strong>KRR GLOBAL Report Card Scanner:</strong> Requires <em>KRR GLOBAL School Management</em> core plugin.</p></div>';
        });
        return;
    }

    add_shortcode('krr_report_card_hash_check', static function (): string {
        if (!is_user_logged_in()) {
            return '<p>Sign in as authorized school staff to inspect cryptographic snapshot hashes.</p>';
        }
        $code = isset($_GET['rc_code']) ? strtoupper(sanitize_text_field((string) wp_unslash($_GET['rc_code']))) : '';
        $html = '<div class="krr-portal-card"><form method="get"><label>Report Card Verification Code <input type="text" name="rc_code" value="' . esc_attr($code) . '" placeholder="KRR-RC-..." required /></label> <button type="submit" class="krr-btn">Verify Hash</button></form>';
        if ($code !== '') {
            global $wpdb;
            $row = $wpdb->get_row($wpdb->prepare("SELECT verification_code, snapshot_hash, weighted_average, status, issued_at FROM {$wpdb->prefix}krr_report_cards WHERE verification_code = %s LIMIT 1", $code), ARRAY_A);
            if ($row) {
                $html .= '<p><strong>Status:</strong> ' . esc_html((string) $row['status']) . ' | <strong>SHA-256:</strong> <code>' . esc_html((string) $row['snapshot_hash']) . '</code></p>';
            } else {
                $html .= '<p>No matching report card record found.</p>';
            }
        }
        return $html . '</div>';
    });
});
