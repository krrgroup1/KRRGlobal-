<?php
/**
 * Plugin Name: KRR GLOBAL School Management
 * Plugin URI: https://krrglobal.com
 * Description: Multi-tenant Virtual School Management SaaS for WordPress supporting Anglophone, Francophone & Technical Education, online admissions, manual MTN MoMo & Orange Money verification, immutable ledger & PDF-ready official receipts, exams, marks, report cards, and multi-role portals.
 * Version: 2.0.0
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * Author: KRR GLOBAL
 * License: GPL-2.0-or-later
 * Text Domain: krr-global-school-management
 * Domain Path: /languages
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

define('KRR_GLOBAL_VERSION', '2.0.0');
define('KRR_GLOBAL_DB_VERSION', '007');
define('KRR_GLOBAL_MIN_PHP', '8.0.0');
define('KRR_GLOBAL_MIN_WP', '6.0');
define('KRR_GLOBAL_PLUGIN_FILE', __FILE__);
define('KRR_GLOBAL_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('KRR_GLOBAL_PLUGIN_URL', plugin_dir_url(__FILE__));

/**
 * Verify runtime dependencies before loading plugin modules.
 * Never silently fail if PHP version or extensions are missing.
 */
function krr_global_check_environment(): array
{
    $errors = [];

    if (version_compare(PHP_VERSION, KRR_GLOBAL_MIN_PHP, '<')) {
        $errors[] = sprintf(
            'KRR GLOBAL requires PHP %s or higher (running PHP %s).',
            KRR_GLOBAL_MIN_PHP,
            PHP_VERSION
        );
    }

    global $wp_version;
    if (isset($wp_version) && version_compare($wp_version, KRR_GLOBAL_MIN_WP, '<')) {
        $errors[] = sprintf(
            'KRR GLOBAL requires WordPress %s or higher (running %s).',
            KRR_GLOBAL_MIN_WP,
            $wp_version
        );
    }

    foreach (['json', 'mbstring', 'openssl'] as $ext) {
        if (!extension_loaded($ext)) {
            $errors[] = sprintf('Required PHP extension "%s" is not enabled on this host.', $ext);
        }
    }

    return $errors;
}

require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-installer.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-security.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-bridge-client.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-content.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-finance-service.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-academics-service.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-notifications-service.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-rest-api.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-admin.php';
require_once KRR_GLOBAL_PLUGIN_DIR . 'includes/class-krr-shortcodes.php';

register_activation_hook(__FILE__, [\KrrGlobalWp\Installer::class, 'activate']);
register_deactivation_hook(__FILE__, [\KrrGlobalWp\Installer::class, 'deactivate']);

add_action('plugins_loaded', static function (): void {
    load_plugin_textdomain(
        'krr-global-school-management',
        false,
        dirname(plugin_basename(__FILE__)) . '/languages'
    );

    $envErrors = krr_global_check_environment();
    if (!empty($envErrors)) {
        add_action('admin_notices', static function () use ($envErrors): void {
            if (!current_user_can('activate_plugins')) {
                return;
            }
            echo '<div class="notice notice-error"><p><strong>KRR GLOBAL School Management could not fully start:</strong></p><ul>';
            foreach ($envErrors as $err) {
                echo '<li>' . esc_html($err) . '</li>';
            }
            echo '</ul></div>';
        });
        return;
    }

    // Run non-destructive versioned migrations automatically if DB version incremented on plugin update.
    \KrrGlobalWp\Installer::maybe_upgrade();

    \KrrGlobalWp\Security::init();
    \KrrGlobalWp\Content::init();
    \KrrGlobalWp\NotificationsService::init();
    \KrrGlobalWp\RestApi::init();
    \KrrGlobalWp\Admin::init();
    \KrrGlobalWp\Shortcodes::init();
});
