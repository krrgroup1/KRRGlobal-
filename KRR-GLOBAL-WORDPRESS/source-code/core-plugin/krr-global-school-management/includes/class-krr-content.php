<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

final class Content
{
    public static function init(): void
    {
        add_action('init', [self::class, 'register_post_types_and_rewrites']);
        add_filter('query_vars', [self::class, 'register_query_vars']);
        add_action('add_meta_boxes', [self::class, 'add_bilingual_meta_boxes']);
        add_action('save_post', [self::class, 'save_bilingual_meta']);
        add_filter('the_content', [self::class, 'render_virtual_school_content']);
        add_action('template_redirect', [self::class, 'handle_virtual_school_route']);
    }

    public static function register_post_types_and_rewrites(): void
    {
        $cpts = [
            'krr_programme' => ['Academic Programmes', 'Programme', 'dashicons-welcome-learn-more', 'programmes'],
            'krr_trade' => ['Technical Trades', 'Technical Trade', 'dashicons-hammer', 'trades'],
            'krr_news' => ['School News', 'News Article', 'dashicons-megaphone', 'school-news'],
            'krr_event' => ['School Calendar & Events', 'School Event', 'dashicons-calendar-alt', 'school-events'],
            'krr_faq' => ['FAQs', 'FAQ', 'dashicons-editor-help', 'faqs'],
            'krr_gallery' => ['Campus Gallery', 'Gallery Item', 'dashicons-format-gallery', 'campus-gallery'],
        ];

        foreach ($cpts as $slug => [$plural, $singular, $icon, $rewriteSlug]) {
            register_post_type($slug, [
                'labels' => [
                    'name' => $plural,
                    'singular_name' => $singular,
                    'add_new_item' => 'Add New ' . $singular,
                    'edit_item' => 'Edit ' . $singular,
                ],
                'public' => true,
                'has_archive' => true,
                'show_in_rest' => true,
                'menu_icon' => $icon,
                'menu_position' => 28,
                'supports' => ['title', 'editor', 'thumbnail', 'excerpt', 'custom-fields'],
                'rewrite' => ['slug' => $rewriteSlug],
            ]);
        }

        register_taxonomy('krr_education_system', ['krr_programme', 'krr_trade'], [
            'labels' => ['name' => 'Education Systems', 'singular_name' => 'Education System'],
            'public' => true,
            'hierarchical' => true,
            'show_in_rest' => true,
        ]);

        register_taxonomy('krr_school_tag', ['krr_programme', 'krr_trade', 'krr_news', 'krr_event', 'krr_gallery'], [
            'labels' => ['name' => 'School Tenants', 'singular_name' => 'School Tenant'],
            'public' => true,
            'hierarchical' => true,
            'show_in_rest' => true,
        ]);

        add_rewrite_rule('^school/([^/]+)/?$', 'index.php?krr_school_slug=$matches[1]', 'top');
    }

    public static function register_query_vars(array $vars): array
    {
        $vars[] = 'krr_school_slug';
        $vars[] = 'krr_lang';
        return $vars;
    }

    public static function add_bilingual_meta_boxes(): void
    {
        $screens = ['krr_programme', 'krr_trade', 'krr_news', 'krr_event', 'krr_faq', 'krr_gallery', 'page'];
        add_meta_box(
            'krr_bilingual_fields',
            'KRR GLOBAL Bilingual (French) & School Tenant Fields',
            [self::class, 'render_meta_box'],
            $screens,
            'normal',
            'high'
        );
    }

    public static function render_meta_box(\WP_Post $post): void
    {
        wp_nonce_field('krr_save_bilingual_meta', 'krr_bilingual_nonce');
        $titleFr = (string) get_post_meta($post->ID, '_krr_title_fr', true);
        $contentFr = (string) get_post_meta($post->ID, '_krr_content_fr', true);
        $schoolId = (int) get_post_meta($post->ID, '_krr_school_id', true);
        $eventDate = (string) get_post_meta($post->ID, '_krr_event_date', true);

        echo '<p><label for="krr_school_id"><strong>School Tenant ID (0 = Platform-Wide)</strong></label><br>';
        echo '<input type="number" min="0" id="krr_school_id" name="krr_school_id" value="' . esc_attr((string) $schoolId) . '" /></p>';

        echo '<p><label for="krr_title_fr"><strong>French Title (Titre en Français)</strong></label><br>';
        echo '<input type="text" class="widefat" id="krr_title_fr" name="krr_title_fr" value="' . esc_attr($titleFr) . '" /></p>';

        echo '<p><label for="krr_content_fr"><strong>French Content / Answer (Contenu en Français)</strong></label><br>';
        echo '<textarea class="widefat" rows="4" id="krr_content_fr" name="krr_content_fr">' . esc_textarea($contentFr) . '</textarea></p>';

        if ($post->post_type === 'krr_event') {
            echo '<p><label for="krr_event_date"><strong>Event Date</strong></label><br>';
            echo '<input type="date" id="krr_event_date" name="krr_event_date" value="' . esc_attr($eventDate) . '" /></p>';
        }
    }

    public static function save_bilingual_meta(int $postId): void
    {
        if (!isset($_POST['krr_bilingual_nonce']) || !wp_verify_nonce(sanitize_text_field((string) wp_unslash($_POST['krr_bilingual_nonce'])), 'krr_save_bilingual_meta')) {
            return;
        }
        if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) {
            return;
        }
        if (!current_user_can('edit_post', $postId)) {
            return;
        }

        if (isset($_POST['krr_school_id'])) {
            update_post_meta($postId, '_krr_school_id', absint($_POST['krr_school_id']));
        }
        if (isset($_POST['krr_title_fr'])) {
            update_post_meta($postId, '_krr_title_fr', sanitize_text_field((string) wp_unslash($_POST['krr_title_fr'])));
        }
        if (isset($_POST['krr_content_fr'])) {
            update_post_meta($postId, '_krr_content_fr', wp_kses_post((string) wp_unslash($_POST['krr_content_fr'])));
        }
        if (isset($_POST['krr_event_date'])) {
            update_post_meta($postId, '_krr_event_date', sanitize_text_field((string) wp_unslash($_POST['krr_event_date'])));
        }
    }

    public static function handle_virtual_school_route(): void
    {
        $slug = get_query_var('krr_school_slug');
        if (empty($slug)) {
            return;
        }
        // Theme-independent fallback rendering if active theme has no specific virtual-school template.
        add_filter('template_include', static function (string $template): string {
            $themeTemplate = locate_template(['krr-virtual-school.php']);
            if ($themeTemplate !== '') {
                return $themeTemplate;
            }
            $pluginTemplate = KRR_GLOBAL_PLUGIN_DIR . 'templates/virtual-school-wrapper.php';
            return is_file($pluginTemplate) ? $pluginTemplate : $template;
        });
    }

    public static function render_virtual_school_content(string $content): string
    {
        return $content;
    }
}
