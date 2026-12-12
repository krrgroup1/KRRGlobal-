<?php
/**
 * Plugin Name: KRR GLOBAL Virtual Builder
 * Plugin URI: https://krrglobal.com
 * Description: Drag-and-drop visual page, header/footer, template, SEO, and homepage builder for KRR GLOBAL WordPress sites with WordPress Media Library integration, draft/preview, revisions, and live database publishing.
 * Version: 2.0.0
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * Author: KRR GLOBAL
 * License: GPL-2.0-or-later
 * Text Domain: krr-global-virtual-builder
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

define('KRR_VB_VERSION', '2.0.0');
define('KRR_VB_FILE', __FILE__);
define('KRR_VB_DIR', plugin_dir_path(__FILE__));
define('KRR_VB_URL', plugin_dir_url(__FILE__));

require_once KRR_VB_DIR . 'includes/class-krr-vb-renderer.php';
require_once KRR_VB_DIR . 'includes/class-krr-vb-rest.php';
require_once KRR_VB_DIR . 'includes/class-krr-vb-admin.php';

register_activation_hook(__FILE__, static function (): void {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $charset = $wpdb->get_charset_collate();
    $table = $wpdb->prefix . 'krr_builder_revisions';

    dbDelta("CREATE TABLE {$table} (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        post_id BIGINT UNSIGNED NOT NULL,
        author_wp_user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
        revision_note VARCHAR(180) NOT NULL DEFAULT '',
        blocks_json LONGTEXT NOT NULL,
        seo_json LONGTEXT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'PUBLISHED',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_post_rev (post_id, created_at)
    ) {$charset};");

    if (get_option('krr_vb_global_styles', '') === '') {
        add_option('krr_vb_global_styles', [
            'primary_color' => '#0f2942',
            'accent_color' => '#047857',
            'highlight_color' => '#d97706',
            'heading_font' => 'Plus Jakarta Sans, system-ui, sans-serif',
            'body_font' => 'Plus Jakarta Sans, system-ui, sans-serif',
            'header_cta_label' => 'Portal Sign In',
            'header_cta_url' => home_url('/krr-portal/'),
            'footer_tagline' => 'Connected multi-school administration and fee verification.',
        ]);
    }
});

add_action('init', static function (): void {
    register_post_type('krr_vb_template', [
        'labels' => ['name' => 'Builder Templates', 'singular_name' => 'Builder Template'],
        'public' => false,
        'show_ui' => true,
        'show_in_menu' => false,
        'supports' => ['title', 'editor', 'custom-fields'],
    ]);

    register_post_type('krr_vb_component', [
        'labels' => ['name' => 'Builder Components', 'singular_name' => 'Builder Component'],
        'public' => false,
        'show_ui' => true,
        'show_in_menu' => false,
        'supports' => ['title', 'editor', 'custom-fields'],
    ]);
});

add_action('plugins_loaded', static function (): void {
    if (!defined('KRR_GLOBAL_VERSION')) {
        add_action('admin_notices', static function (): void {
            if (!current_user_can('activate_plugins')) {
                return;
            }
            echo '<div class="notice notice-warning"><p><strong>KRR GLOBAL Virtual Builder:</strong> For full school directory, admissions, and portal embeds, also activate <em>KRR GLOBAL School Management</em> core plugin.</p></div>';
        });
    }

    \KrrGlobalVb\Renderer::init();
    \KrrGlobalVb\RestController::init();
    \KrrGlobalVb\AdminUi::init();
});
