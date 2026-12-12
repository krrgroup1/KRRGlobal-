<?php
declare(strict_types=1);

namespace KrrGlobalVb;

if (!defined('ABSPATH')) {
    exit;
}

final class Renderer
{
    public static function init(): void
    {
        add_action('wp_head', [self::class, 'output_global_styles_and_seo'], 8);
        add_filter('the_content', [self::class, 'maybe_render_draft_preview'], 20);
        add_shortcode('krr_virtual_builder_page', [self::class, 'render_shortcode']);
    }

    public static function output_global_styles_and_seo(): void
    {
        $styles = get_option('krr_vb_global_styles', []);
        if (is_array($styles)) {
            $primary = sanitize_hex_color((string) ($styles['primary_color'] ?? '#0f2942')) ?: '#0f2942';
            $accent = sanitize_hex_color((string) ($styles['accent_color'] ?? '#047857')) ?: '#047857';
            $highlight = sanitize_hex_color((string) ($styles['highlight_color'] ?? '#d97706')) ?: '#d97706';
            $hFont = preg_replace('/[^a-zA-Z0-9,\-\s]/', '', (string) ($styles['heading_font'] ?? 'Plus Jakarta Sans, sans-serif'));
            $bFont = preg_replace('/[^a-zA-Z0-9,\-\s]/', '', (string) ($styles['body_font'] ?? 'Plus Jakarta Sans, sans-serif'));
            echo "<style id=\"krr-vb-global-vars\">:root{--krr-navy:{$primary};--krr-emerald:{$accent};--krr-amber:{$highlight};--krr-heading-font:{$hFont};--krr-body-font:{$bFont};}body{font-family:var(--krr-body-font);}h1,h2,h3,h4{font-family:var(--krr-heading-font);}</style>\n";
        }

        if (is_singular()) {
            $pid = get_the_ID();
            if ($pid) {
                $seoTitle = (string) get_post_meta($pid, '_krr_vb_seo_title', true);
                $seoDesc = (string) get_post_meta($pid, '_krr_vb_seo_description', true);
                $ogImg = (string) get_post_meta($pid, '_krr_vb_og_image', true);
                if ($seoTitle !== '') {
                    echo '<meta property="og:title" content="' . esc_attr($seoTitle) . '" />' . "\n";
                }
                if ($seoDesc !== '') {
                    echo '<meta name="description" content="' . esc_attr($seoDesc) . '" />' . "\n";
                    echo '<meta property="og:description" content="' . esc_attr($seoDesc) . '" />' . "\n";
                }
                if ($ogImg !== '') {
                    echo '<meta property="og:image" content="' . esc_url($ogImg) . '" />' . "\n";
                }
            }
        }
    }

    public static function maybe_render_draft_preview(string $content): string
    {
        if (!is_singular() || !isset($_GET['krr_vb_preview']) || !current_user_can('edit_pages')) {
            return $content;
        }
        $nonce = isset($_GET['krr_vb_nonce']) ? sanitize_text_field((string) wp_unslash($_GET['krr_vb_nonce'])) : '';
        if (!wp_verify_nonce($nonce, 'krr_vb_preview_post_' . get_the_ID())) {
            return $content;
        }
        $draftRaw = (string) get_post_meta((int) get_the_ID(), '_krr_vb_draft_json', true);
        $blocks = json_decode($draftRaw, true);
        if (!is_array($blocks)) {
            return $content;
        }
        return '<div class="krr-vb-preview-banner" style="padding:10px 14px;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;border-radius:8px;margin-bottom:16px;font-weight:700;">Previewing Unpublished Virtual Builder Draft</div>'
            . self::render_blocks_to_html($blocks);
    }

    public static function render_shortcode($atts = []): string
    {
        $a = shortcode_atts(['id' => '0'], $atts);
        $pid = absint($a['id']) ?: (int) get_the_ID();
        if ($pid <= 0) {
            return '';
        }
        $raw = (string) get_post_meta($pid, '_krr_vb_published_json', true);
        $blocks = json_decode($raw, true);
        if (!is_array($blocks)) {
            return '';
        }
        return self::render_blocks_to_html($blocks);
    }

    public static function render_blocks_to_html(array $blocks): string
    {
        $html = '<div class="krr-vb-root">' . "\n";
        foreach ($blocks as $block) {
            if (!is_array($block)) {
                continue;
            }
            $type = sanitize_key((string) ($block['type'] ?? 'text'));
            $bg = sanitize_hex_color((string) ($block['bgColor'] ?? '')) ?: '';
            $pad = max(12, min(96, (int) ($block['padding'] ?? 32)));
            $cols = max(1, min(3, (int) ($block['columns'] ?? 1)));
            $style = ($bg ? 'background:' . $bg . ';' : '') . 'padding:' . $pad . 'px 20px;border-radius:12px;margin-bottom:20px;';

            $html .= '<section class="krr-vb-section krr-vb-type-' . esc_attr($type) . '" style="' . esc_attr($style) . '">' . "\n";

            if ($type === 'hero') {
                $heading = esc_html((string) ($block['heading'] ?? ''));
                $sub = esc_html((string) ($block['body'] ?? ''));
                $btnText = esc_html((string) ($block['buttonText'] ?? ''));
                $btnUrl = esc_url((string) ($block['buttonUrl'] ?? ''));
                $img = esc_url((string) ($block['imageUrl'] ?? ''));
                $html .= '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:24px;align-items:center;">';
                $html .= '<div><h2 style="margin-top:0;font-size:2rem;">' . $heading . '</h2><p>' . $sub . '</p>';
                if ($btnText !== '' && $btnUrl !== '') {
                    $html .= '<p><a class="krr-btn krr-btn-primary" href="' . $btnUrl . '">' . $btnText . '</a></p>';
                }
                $html .= '</div>';
                if ($img !== '') {
                    $html .= '<div><img src="' . $img . '" alt="' . esc_attr((string) ($block['imageAlt'] ?? $heading)) . '" style="width:100%;height:auto;border-radius:12px;" /></div>';
                }
                $html .= '</div>';
            } elseif ($type === 'gallery') {
                $heading = esc_html((string) ($block['heading'] ?? ''));
                if ($heading !== '') {
                    $html .= '<h2>' . $heading . '</h2>';
                }
                $images = is_array($block['gallery'] ?? null) ? $block['gallery'] : [];
                $html .= '<div style="display:grid;grid-template-columns:repeat(' . $cols . ',minmax(0,1fr));gap:14px;">';
                foreach ($images as $im) {
                    $url = esc_url((string) ($im['url'] ?? ''));
                    $alt = esc_attr((string) ($im['alt'] ?? ''));
                    if ($url !== '') {
                        $html .= '<figure style="margin:0;"><img src="' . $url . '" alt="' . $alt . '" style="width:100%;height:220px;object-fit:cover;border-radius:10px;" /></figure>';
                    }
                }
                $html .= '</div>';
            } elseif ($type === 'cta_buttons') {
                $heading = esc_html((string) ($block['heading'] ?? ''));
                $body = esc_html((string) ($block['body'] ?? ''));
                $btnText = esc_html((string) ($block['buttonText'] ?? 'Learn More'));
                $btnUrl = esc_url((string) ($block['buttonUrl'] ?? '#'));
                $html .= '<h2>' . $heading . '</h2><p>' . $body . '</p>';
                $html .= '<a class="krr-btn krr-btn-primary" href="' . $btnUrl . '">' . $btnText . '</a>';
            } elseif ($type === 'columns') {
                $heading = esc_html((string) ($block['heading'] ?? ''));
                if ($heading !== '') {
                    $html .= '<h2>' . $heading . '</h2>';
                }
                $items = is_array($block['items'] ?? null) ? $block['items'] : [];
                $html .= '<div style="display:grid;grid-template-columns:repeat(' . $cols . ',minmax(0,1fr));gap:16px;">';
                foreach ($items as $it) {
                    $html .= '<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:18px;">';
                    $html .= '<h3 style="margin-top:0;">' . esc_html((string) ($it['title'] ?? '')) . '</h3>';
                    $html .= '<p>' . esc_html((string) ($it['text'] ?? '')) . '</p></div>';
                }
                $html .= '</div>';
            } elseif ($type === 'shortcode_embed') {
                $sc = sanitize_key((string) ($block['shortcode'] ?? 'krr_school_directory'));
                $allowedShortcodes = [
                    'krr_school_directory',
                    'krr_virtual_school',
                    'krr_admissions_apply',
                    'krr_school_register',
                    'krr_receipt_verify',
                    'krr_report_card_verify',
                    'krr_portal_login',
                ];
                if (in_array($sc, $allowedShortcodes, true)) {
                    $html .= '[' . $sc . ']';
                }
            } else {
                $heading = esc_html((string) ($block['heading'] ?? ''));
                $body = wp_kses_post((string) ($block['body'] ?? ''));
                $img = esc_url((string) ($block['imageUrl'] ?? ''));
                if ($heading !== '') {
                    $html .= '<h2>' . $heading . '</h2>';
                }
                if ($img !== '') {
                    $html .= '<p><img src="' . $img . '" alt="' . esc_attr((string) ($block['imageAlt'] ?? $heading)) . '" style="max-width:100%;height:auto;border-radius:10px;" /></p>';
                }
                if ($body !== '') {
                    $html .= '<div>' . wpautop($body) . '</div>';
                }
            }

            $html .= "\n</section>\n";
        }
        $html .= "</div>\n";
        return $html;
    }
}
