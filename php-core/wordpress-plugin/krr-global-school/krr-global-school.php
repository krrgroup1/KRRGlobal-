<?php
/**
 * Plugin Name: KRR GLOBAL School Portal Integration
 * Description: Connects WordPress school websites to KRR GLOBAL admissions, parent portal, MTN MoMo / Orange Money instructions, and official receipt verification.
 * Version: 1.0.0
 * Author: KRR GLOBAL
 * Text Domain: krr-global
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('admin_menu', function () {
    add_options_page(
        'KRR GLOBAL Settings',
        'KRR GLOBAL',
        'manage_options',
        'krr-global-settings',
        function () {
            if (!current_user_can('manage_options')) return;
            if (isset($_POST['krr_save_nonce']) && wp_verify_nonce($_POST['krr_save_nonce'], 'krr_save_settings')) {
                update_option('krr_global_api_base', esc_url_raw($_POST['krr_global_api_base'] ?? ''));
                update_option('krr_global_school_slug', sanitize_text_field($_POST['krr_global_school_slug'] ?? ''));
                echo '<div class="updated"><p>KRR GLOBAL settings saved.</p></div>';
            }
            $apiBase = esc_attr(get_option('krr_global_api_base', ''));
            $slug = esc_attr(get_option('krr_global_school_slug', ''));
            echo '<div class="wrap"><h1>KRR GLOBAL Integration</h1><form method="post">';
            wp_nonce_field('krr_save_settings', 'krr_save_nonce');
            echo '<table class="form-table"><tr><th>KRR GLOBAL Backend URL</th><td><input type="url" name="krr_global_api_base" value="' . $apiBase . '" class="regular-text" /></td></tr>';
            echo '<tr><th>School Slug</th><td><input type="text" name="krr_global_school_slug" value="' . $slug . '" class="regular-text" /></td></tr></table>';
            submit_button('Save Integration Settings');
            echo '</form><p>Shortcodes: <code>[krr_parent_portal]</code> and <code>[krr_receipt_verify]</code></p></div>';
        }
    );
});

add_shortcode('krr_parent_portal', function () {
    $base = esc_url(get_option('krr_global_api_base', ''));
    $slug = esc_attr(get_option('krr_global_school_slug', ''));
    if (!$base) {
        return '<p>KRR GLOBAL backend URL is not configured in WordPress Settings.</p>';
    }
    return '<div class="krr-global-portal"><a class="button button-primary" href="' . $base . '/?school=' . $slug . '" target="_blank" rel="noopener">Open KRR GLOBAL Parent &amp; Admissions Portal</a></div>';
});

add_shortcode('krr_receipt_verify', function () {
    $base = esc_url(get_option('krr_global_api_base', ''));
    if (!$base) {
        return '<p>KRR GLOBAL backend URL is not configured.</p>';
    }
    return '<form action="' . $base . '/" method="get"><label>Receipt Verification Code <input type="text" name="verify" required /></label> <button type="submit">Verify Official Receipt</button></form>';
});

add_action('rest_api_init', function () {
    register_rest_route('krr-global/v1', '/verify/(?P<code>[A-Za-z0-9\-]+)', [
        'methods' => 'GET',
        'permission_callback' => '__return_true',
        'callback' => function ($request) {
            $base = rtrim((string) get_option('krr_global_api_base', ''), '/');
            if (!$base) {
                return new WP_Error('not_configured', 'KRR GLOBAL backend URL missing', ['status' => 500]);
            }
            $code = (string) $request['code'];
            $endpoint = str_starts_with(strtoupper($code), 'KRR-RC-')
                ? '/api/public/verify-report-card/'
                : '/api/public/verify-receipt/';
            $resp = wp_remote_get($base . $endpoint . rawurlencode($code));
            if (is_wp_error($resp)) {
                return $resp;
            }
            return json_decode(wp_remote_retrieve_body($resp), true);
        },
    ]);
});
