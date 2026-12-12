<?php
/**
 * KRR GLOBAL WordPress Theme functions.
 * Strictly presentation, navigation, Customizer, SEO metadata, and safe ad-placement rules.
 * Zero core school-management business logic lives here.
 */

declare(strict_types=1);

if (!defined('ABSPATH')) {
    exit;
}

define('KRR_THEME_VERSION', '2.0.0');

add_action('after_setup_theme', static function (): void {
    load_theme_textdomain('krr-global-theme', get_template_directory() . '/languages');
    add_theme_support('title-tag');
    add_theme_support('post-thumbnails');
    add_theme_support('automatic-feed-links');
    add_theme_support('html5', ['search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'style', 'script']);
    add_theme_support('custom-logo', [
        'height' => 80,
        'width' => 260,
        'flex-height' => true,
        'flex-width' => true,
    ]);

    register_nav_menus([
        'primary' => __('Primary Navigation', 'krr-global-theme'),
        'footer' => __('Footer Navigation', 'krr-global-theme'),
        'legal' => __('Legal & Policy Links', 'krr-global-theme'),
    ]);
});

add_action('widgets_init', static function (): void {
    register_sidebar([
        'name' => __('Public Footer Info', 'krr-global-theme'),
        'id' => 'krr-footer-info',
        'before_widget' => '<div class="krr-widget">',
        'after_widget' => '</div>',
        'before_title' => '<h3>',
        'after_title' => '</h3>',
    ]);

    register_sidebar([
        'name' => __('Public Content Ad Slot (Non-Portal Only)', 'krr-global-theme'),
        'id' => 'krr-public-ad-slot',
        'description' => __('Displays strictly on public informational pages. Automatically suppressed on all portals, payment pages, receipts, and admissions.', 'krr-global-theme'),
        'before_widget' => '<aside class="krr-ad-box" aria-label="Advertisement">',
        'after_widget' => '</aside>',
        'before_title' => '<span class="krr-ad-label">',
        'after_title' => '</span>',
    ]);
});

add_action('wp_enqueue_scripts', static function (): void {
    wp_enqueue_style('krr-theme-style', get_stylesheet_uri(), [], KRR_THEME_VERSION);
    wp_enqueue_style('krr-theme-layout', get_template_directory_uri() . '/assets/css/theme.css', ['krr-theme-style'], KRR_THEME_VERSION);
    wp_enqueue_script('krr-theme-js', get_template_directory_uri() . '/assets/js/theme.js', [], KRR_THEME_VERSION, true);
});

/**
 * Determine active presentation language ('en' or 'fr').
 */
function krr_theme_lang(): string
{
    if (isset($_GET['krr_lang'])) {
        return $_GET['krr_lang'] === 'fr' ? 'fr' : 'en';
    }
    if (isset($_COOKIE['krr_theme_lang'])) {
        return $_COOKIE['krr_theme_lang'] === 'fr' ? 'fr' : 'en';
    }
    $opt = (string) get_option('krr_global_default_lang', 'en');
    return $opt === 'fr' ? 'fr' : 'en';
}

function krr_theme_t(string $en, string $fr): string
{
    return krr_theme_lang() === 'fr' ? $fr : $en;
}

/**
 * Enforce strict AdSense / ad-script safety:
 * NEVER place advertisements or third-party ad tracking scripts on:
 * - Student, Parent, Teacher, Bursar, School Admin, or Super Admin portals
 * - Payment, verification, receipt, or admissions pages
 * - Virtual school portal routes (/school/*)
 * - Logged-in portal contexts
 */
function krr_theme_is_ad_allowed_context(): bool
{
    if (is_admin() || is_user_logged_in() || is_404() || is_search()) {
        return false;
    }
    if (is_page_template('page-templates/template-portal.php') || is_page_template('page-templates/template-admissions.php')) {
        return false;
    }
    if (!empty(get_query_var('krr_school_slug'))) {
        return false;
    }
    if (is_singular()) {
        global $post;
        if ($post && preg_match('/\[krr_(portal_login|super_admin_portal|school_admin_portal|bursar_portal|teacher_portal|student_portal|parent_portal|admissions_apply|school_register|virtual_school|receipt_verify|report_card_verify)\b/i', (string) $post->post_content)) {
            return false;
        }
    }
    return (bool) get_theme_mod('krr_adsense_enabled', false);
}

add_action('customize_register', static function (\WP_Customize_Manager $wp_customize): void {
    $wp_customize->add_section('krr_identity_section', [
        'title' => __('KRR GLOBAL Identity & Hero', 'krr-global-theme'),
        'priority' => 30,
    ]);

    $fields = [
        'krr_hero_headline_en' => ['Hero Headline (English)', 'Unified School Management & Mobile Money Fee Verification Platform', 'text'],
        'krr_hero_headline_fr' => ['Hero Headline (French)', 'Plateforme Unifiée de Gestion Scolaire et Vérification Mobile Money', 'text'],
        'krr_hero_sub_en' => ['Hero Subheadline (English)', 'Multi-tenant administration for Anglophone, Francophone, and Technical & Vocational schools with verified receipts and academic reporting.', 'textarea'],
        'krr_hero_sub_fr' => ['Hero Subheadline (French)', 'Administration multi-écoles pour les systèmes anglophone, francophone et technique avec reçus vérifiés et bulletins scolaires.', 'textarea'],
        'krr_portal_page_url' => ['School Portal Page URL', home_url('/krr-portal/'), 'url'],
        'krr_admissions_page_url' => ['Admissions Page URL', home_url('/krr-admissions/'), 'url'],
        'krr_contact_email' => ['Official Contact Email (Leave blank if unconfigured)', '', 'email'],
        'krr_contact_phone' => ['Official Contact Phone (Leave blank if unconfigured)', '', 'text'],
        'krr_contact_address' => ['Official Address', '', 'text'],
        'krr_momo_guide_note' => ['Payment Verification Guide Note', 'Tuition and subscription payments are submitted via official MTN Mobile Money or Orange Money accounts and confirmed manually by an authorized officer before an official receipt is issued.', 'textarea'],
        'krr_adsense_publisher_id' => ['Google AdSense Publisher ID (Public Pages Only)', '', 'text'],
    ];

    foreach ($fields as $key => [$label, $default, $type]) {
        $sanitize = $type === 'url' ? 'esc_url_raw' : ($type === 'email' ? 'sanitize_email' : ($type === 'textarea' ? 'sanitize_textarea_field' : 'sanitize_text_field'));
        $wp_customize->add_setting($key, ['default' => $default, 'sanitize_callback' => $sanitize]);
        $wp_customize->add_control($key, ['label' => $label, 'section' => 'krr_identity_section', 'type' => $type === 'email' || $type === 'url' ? 'text' : $type]);
    }

    $wp_customize->add_setting('krr_adsense_enabled', ['default' => false, 'sanitize_callback' => static fn ($v): bool => (bool) $v]);
    $wp_customize->add_control('krr_adsense_enabled', [
        'label' => __('Enable AdSense on Public Informational Pages Only (Never on Portals/Payments)', 'krr-global-theme'),
        'section' => 'krr_identity_section',
        'type' => 'checkbox',
    ]);
});

add_action('wp_head', static function (): void {
    $title = wp_get_document_title();
    $desc = get_bloginfo('description');
    if ($desc === '') {
        $desc = (string) get_theme_mod('krr_hero_sub_en', '');
    }
    $canonical = is_singular() ? (string) get_permalink() : home_url('/');

    echo '<meta name="description" content="' . esc_attr(wp_strip_all_tags($desc)) . '" />' . "\n";
    echo '<link rel="canonical" href="' . esc_url($canonical) . '" />' . "\n";
    echo '<meta property="og:title" content="' . esc_attr($title) . '" />' . "\n";
    echo '<meta property="og:description" content="' . esc_attr(wp_strip_all_tags($desc)) . '" />' . "\n";
    echo '<meta property="og:type" content="website" />' . "\n";
    echo '<meta property="og:url" content="' . esc_url($canonical) . '" />' . "\n";

    $org = [
        '@context' => 'https://schema.org',
        '@type' => 'EducationalOrganization',
        'name' => get_bloginfo('name'),
        'url' => home_url('/'),
        'description' => wp_strip_all_tags($desc),
    ];
    $email = (string) get_theme_mod('krr_contact_email', '');
    $phone = (string) get_theme_mod('krr_contact_phone', '');
    if ($email !== '') {
        $org['email'] = $email;
    }
    if ($phone !== '') {
        $org['telephone'] = $phone;
    }
    echo '<script type="application/ld+json">' . wp_json_encode($org, JSON_UNESCAPED_SLASHES) . '</script>' . "\n";

    $pubId = trim((string) get_theme_mod('krr_adsense_publisher_id', ''));
    if ($pubId !== '' && krr_theme_is_ad_allowed_context()) {
        echo '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' . esc_attr($pubId) . '" crossorigin="anonymous"></script>' . "\n";
    }
}, 5);
