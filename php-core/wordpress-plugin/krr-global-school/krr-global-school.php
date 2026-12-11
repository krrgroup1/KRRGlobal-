<?php
/**
 * Plugin Name: KRR GLOBAL School Portal Integration
 * Plugin URI: https://krrglobal.com
 * Description: Connects WordPress school websites to KRR GLOBAL online admissions, parent/student/teacher portals, MTN MoMo / Orange Money payment workflows, and live official receipt & report card verification.
 * Version: 1.2.0
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * Author: KRR GLOBAL
 * License: GPL-2.0-or-later
 * Text Domain: krr-global
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('admin_menu', static function (): void {
    add_options_page(
        'KRR GLOBAL Settings',
        'KRR GLOBAL',
        'manage_options',
        'krr-global-settings',
        static function (): void {
            if (!current_user_can('manage_options')) {
                return;
            }
            if (isset($_POST['krr_save_nonce']) && wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['krr_save_nonce'])), 'krr_save_settings')) {
                $rawBase = isset($_POST['krr_global_api_base']) ? esc_url_raw(wp_unslash($_POST['krr_global_api_base'])) : '';
                $rawSlug = isset($_POST['krr_global_school_slug']) ? sanitize_title(wp_unslash($_POST['krr_global_school_slug'])) : '';
                $rawLang = isset($_POST['krr_global_default_lang']) && wp_unslash($_POST['krr_global_default_lang']) === 'fr' ? 'fr' : 'en';
                $rawHeight = isset($_POST['krr_global_iframe_height']) ? max(480, min(1600, (int) $_POST['krr_global_iframe_height'])) : 820;

                update_option('krr_global_api_base', untrailingslashit($rawBase));
                update_option('krr_global_school_slug', $rawSlug);
                update_option('krr_global_default_lang', $rawLang);
                update_option('krr_global_iframe_height', $rawHeight);
                echo '<div class="updated notice is-dismissible"><p>KRR GLOBAL integration settings saved.</p></div>';
            }

            $apiBase = esc_attr((string) get_option('krr_global_api_base', ''));
            $slug = esc_attr((string) get_option('krr_global_school_slug', ''));
            $lang = (string) get_option('krr_global_default_lang', 'en');
            $height = (int) get_option('krr_global_iframe_height', 820);

            echo '<div class="wrap"><h1>KRR GLOBAL WordPress Integration</h1>';
            echo '<p>Connect your WordPress school website directly to your hosted KRR GLOBAL backend (cPanel, VPS, InfinityFree, or Netlify + API).</p>';
            echo '<form method="post">';
            wp_nonce_field('krr_save_settings', 'krr_save_nonce');
            echo '<table class="form-table">';
            echo '<tr><th><label for="krr_global_api_base">KRR GLOBAL Portal URL</label></th><td><input id="krr_global_api_base" type="url" name="krr_global_api_base" value="' . $apiBase . '" placeholder="https://portal.yourschool.com" class="regular-text" required /></td></tr>';
            echo '<tr><th><label for="krr_global_school_slug">School Slug (Tenant ID)</label></th><td><input id="krr_global_school_slug" type="text" name="krr_global_school_slug" value="' . $slug . '" placeholder="st-mary-bilingual" class="regular-text" /></td></tr>';
            echo '<tr><th><label for="krr_global_default_lang">Default Portal Language</label></th><td><select id="krr_global_default_lang" name="krr_global_default_lang"><option value="en"' . selected($lang, 'en', false) . '>English</option><option value="fr"' . selected($lang, 'fr', false) . '>Français</option></select></td></tr>';
            echo '<tr><th><label for="krr_global_iframe_height">Embedded Portal Height (px)</label></th><td><input id="krr_global_iframe_height" type="number" min="480" max="1600" name="krr_global_iframe_height" value="' . esc_attr((string) $height) . '" /></td></tr>';
            echo '</table>';
            submit_button('Save Integration Settings');
            echo '</form>';
            echo '<h2>Available Shortcodes</h2><ul>';
            echo '<li><code>[krr_parent_portal]</code> — Button launching the KRR GLOBAL Parent &amp; Admissions Portal</li>';
            echo '<li><code>[krr_admissions_apply]</code> — Direct online admissions CTA button</li>';
            echo '<li><code>[krr_school_portal height="820"]</code> — Full responsive embedded KRR GLOBAL portal iframe</li>';
            echo '<li><code>[krr_receipt_verify]</code> &amp; <code>[krr_report_card_verify]</code> — Inline live anti-fraud receipt &amp; report card verification widget</li>';
            echo '</ul></div>';
        }
    );
});

function krr_global_build_portal_url(array $args = []): string
{
    $base = untrailingslashit((string) get_option('krr_global_api_base', ''));
    if ($base === '') {
        return '';
    }
    $slug = (string) get_option('krr_global_school_slug', '');
    $lang = (string) get_option('krr_global_default_lang', 'en');
    $query = array_filter(array_merge([
        'school' => $slug,
        'lang' => $lang,
    ], $args), static fn ($v) => $v !== '');
    return $base . '/?' . http_build_query($query);
}

add_shortcode('krr_parent_portal', static function ($atts): string {
    $a = shortcode_atts(['label' => 'Open Parent & Admissions Portal'], $atts);
    $url = krr_global_build_portal_url();
    if ($url === '') {
        return '<p>KRR GLOBAL backend URL is not configured in WordPress Settings.</p>';
    }
    return '<div class="krr-global-portal"><a class="button button-primary" style="display:inline-block;padding:10px 18px;background:#0f2942;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;" href="' . esc_url($url) . '" target="_blank" rel="noopener noreferrer">' . esc_html($a['label']) . '</a></div>';
});

add_shortcode('krr_admissions_apply', static function ($atts): string {
    $a = shortcode_atts(['label' => 'Apply for Online Admission'], $atts);
    $url = krr_global_build_portal_url(['view' => 'admissions']);
    if ($url === '') {
        return '<p>KRR GLOBAL backend URL is not configured in WordPress Settings.</p>';
    }
    return '<div class="krr-global-admissions"><a class="button button-primary" style="display:inline-block;padding:10px 18px;background:#047857;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;" href="' . esc_url($url) . '" target="_blank" rel="noopener noreferrer">' . esc_html($a['label']) . '</a></div>';
});

add_shortcode('krr_school_portal', static function ($atts): string {
    $defaultHeight = (int) get_option('krr_global_iframe_height', 820);
    $a = shortcode_atts([
        'view' => '',
        'height' => (string) $defaultHeight,
    ], $atts);
    $url = krr_global_build_portal_url($a['view'] !== '' ? ['view' => sanitize_key($a['view'])] : []);
    if ($url === '') {
        return '<p>KRR GLOBAL backend URL is not configured in WordPress Settings.</p>';
    }
    $height = max(480, min(1600, (int) $a['height']));
    return '<div class="krr-global-embed" style="width:100%;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#ffffff;">'
        . '<iframe src="' . esc_url($url) . '" title="KRR GLOBAL School Portal" style="width:100%;height:' . esc_attr((string) $height) . 'px;border:0;display:block;" loading="lazy" allow="clipboard-write"></iframe>'
        . '</div>';
});

function krr_global_render_verify_widget(string $placeholder, string $buttonLabel): string
{
    $base = untrailingslashit((string) get_option('krr_global_api_base', ''));
    if ($base === '') {
        return '<p>KRR GLOBAL backend URL is not configured in WordPress Settings.</p>';
    }
    $restUrl = esc_url_raw(rest_url('krr-global/v1/verify/'));
    $uid = 'krr_verify_' . wp_generate_password(6, false, false);
    ob_start();
    ?>
    <div id="<?= esc_attr($uid) ?>" class="krr-global-verify-box" style="max-width:520px;padding:16px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;">
      <form class="krr-verify-form" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input type="text" name="code" required placeholder="<?= esc_attr($placeholder) ?>" style="flex:1;min-width:200px;padding:9px 12px;border:1px solid #cbd5e1;border-radius:6px;" />
        <button type="submit" style="padding:9px 16px;background:#0f2942;color:#fff;border:0;border-radius:6px;font-weight:600;cursor:pointer;"><?= esc_html($buttonLabel) ?></button>
      </form>
      <div class="krr-verify-result" style="margin-top:10px;font-size:14px;"></div>
    </div>
    <script>
    (function(){
      var root = document.getElementById(<?= wp_json_encode($uid) ?>);
      if (!root) return;
      var form = root.querySelector('.krr-verify-form');
      var out = root.querySelector('.krr-verify-result');
      form.addEventListener('submit', function(e){
        e.preventDefault();
        var code = (form.code.value || '').trim();
        if (!code) return;
        out.textContent = 'Verifying official ledger record...';
        fetch(<?= wp_json_encode($restUrl) ?> + encodeURIComponent(code))
          .then(function(r){ return r.json(); })
          .then(function(data){
            out.innerHTML = '';
            var p = document.createElement('p');
            p.style.margin = '0';
            p.style.fontWeight = '600';
            if (data && data.verified) {
              p.style.color = '#047857';
              var rec = data.receipt || data.reportCard || {};
              p.textContent = 'VERIFIED OFFICIAL DOCUMENT' + (rec.school_name ? ' — ' + rec.school_name : '') + (rec.student_name ? ' (' + rec.student_name + ')' : '');
            } else {
              p.style.color = '#b91c1c';
              p.textContent = (data && data.error) ? data.error : 'Verification code not found.';
            }
            out.appendChild(p);
          })
          .catch(function(){
            out.textContent = 'Unable to reach verification service right now.';
          });
      });
    })();
    </script>
    <?php
    return (string) ob_get_clean();
}

add_shortcode('krr_receipt_verify', static function (): string {
    return krr_global_render_verify_widget('Enter Receipt Code (e.g. KRRV-...)', 'Verify Official Receipt');
});

add_shortcode('krr_report_card_verify', static function (): string {
    return krr_global_render_verify_widget('Enter Report Card Code (e.g. KRR-RC-...)', 'Verify Report Card');
});

add_action('rest_api_init', static function (): void {
    register_rest_route('krr-global/v1', '/verify/(?P<code>[A-Za-z0-9\-]+)', [
        'methods' => 'GET',
        'permission_callback' => '__return_true',
        'callback' => static function ($request) {
            $base = untrailingslashit((string) get_option('krr_global_api_base', ''));
            if ($base === '') {
                return new WP_Error('not_configured', 'KRR GLOBAL backend URL missing', ['status' => 500]);
            }
            $code = strtoupper(trim((string) $request['code']));
            if (!preg_match('/^[A-Z0-9\-]{4,64}$/', $code)) {
                return new WP_REST_Response(['verified' => false, 'error' => 'Invalid verification code format.'], 400);
            }
            $endpoint = str_starts_with($code, 'KRR-RC-')
                ? '/api/public/verify-report-card/'
                : '/api/public/verify-receipt/';
            $resp = wp_remote_get($base . $endpoint . rawurlencode($code), ['timeout' => 10]);
            if (is_wp_error($resp)) {
                return new WP_Error('upstream_error', $resp->get_error_message(), ['status' => 502]);
            }
            $status = (int) wp_remote_retrieve_response_code($resp);
            $decoded = json_decode((string) wp_remote_retrieve_body($resp), true);
            if (!is_array($decoded)) {
                $decoded = ['verified' => false, 'error' => 'Invalid response from KRR GLOBAL server.'];
            }
            return new WP_REST_Response($decoded, $status > 0 ? $status : 200);
        },
    ]);
});
