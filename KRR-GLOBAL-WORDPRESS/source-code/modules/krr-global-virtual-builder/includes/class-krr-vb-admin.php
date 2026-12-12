<?php
declare(strict_types=1);

namespace KrrGlobalVb;

if (!defined('ABSPATH')) {
    exit;
}

final class AdminUi
{
    public static function init(): void
    {
        add_action('admin_menu', [self::class, 'register_menu']);
        add_action('admin_enqueue_scripts', [self::class, 'enqueue_editor_assets']);
    }

    public static function register_menu(): void
    {
        add_menu_page(
            'KRR Virtual Builder',
            'Virtual Builder',
            'edit_pages',
            'krr-virtual-builder',
            [self::class, 'render_builder_page'],
            'dashicons-layout',
            27
        );
    }

    public static function enqueue_editor_assets(string $hook): void
    {
        if ($hook !== 'toplevel_page_krr-virtual-builder') {
            return;
        }
        wp_enqueue_media();
        wp_enqueue_style('krr-vb-editor-css', KRR_VB_URL . 'assets/css/vb-editor.css', [], KRR_VB_VERSION);
        wp_enqueue_script('krr-vb-editor-js', KRR_VB_URL . 'assets/js/vb-editor.js', [], KRR_VB_VERSION, true);
        wp_localize_script('krr-vb-editor-js', 'KrrVbConfig', [
            'restBase' => esc_url_raw(rest_url('krr-global-vb/v1/')),
            'nonce' => wp_create_nonce('wp_rest'),
            'navAdminUrl' => esc_url_raw(admin_url('nav-menus.php')),
        ]);
    }

    public static function render_builder_page(): void
    {
        if (!RestController::can_edit()) {
            wp_die('Insufficient permissions.', 403);
        }
        ?>
        <div class="wrap krr-vb-wrap">
          <div class="krr-vb-topbar">
            <div>
              <h1>KRR GLOBAL Virtual Builder</h1>
              <span id="krr-vb-status" class="krr-vb-status" aria-live="polite">Loading workspace...</span>
            </div>
            <div class="krr-vb-toolbar-actions">
              <select id="krr-vb-page-select" aria-label="Select page to edit"></select>
              <input type="text" id="krr-vb-new-page-title" placeholder="New page title..." class="regular-text" style="width:150px;" />
              <button type="button" class="button" id="krr-vb-new-page">+ Create Page</button>
              <span class="krr-vb-devices" role="group" aria-label="Viewport preview">
                <button type="button" class="button active" data-device="desktop">Desktop</button>
                <button type="button" class="button" data-device="tablet">Tablet</button>
                <button type="button" class="button" data-device="mobile">Mobile</button>
              </span>
              <button type="button" class="button" id="krr-vb-save-draft">Save Draft</button>
              <a class="button" id="krr-vb-preview-link" href="#" target="_blank" rel="noopener noreferrer">Preview Draft</a>
              <button type="button" class="button button-primary" id="krr-vb-publish">Publish Live</button>
            </div>
          </div>

          <div class="krr-vb-grid">
            <aside class="krr-vb-sidebar">
              <h3>Add Section / Component</h3>
              <div class="krr-vb-palette">
                <button type="button" class="button krr-vb-add" data-type="hero">Hero Banner</button>
                <button type="button" class="button krr-vb-add" data-type="text">Heading &amp; Text</button>
                <button type="button" class="button krr-vb-add" data-type="columns">Multi-Column Grid</button>
                <button type="button" class="button krr-vb-add" data-type="gallery">Image Gallery</button>
                <button type="button" class="button krr-vb-add" data-type="cta_buttons">CTA &amp; Links</button>
                <button type="button" class="button krr-vb-add" data-type="shortcode_embed">KRR School Module</button>
              </div>

              <h3>Templates &amp; Components</h3>
              <div id="krr-vb-templates-list"></div>
              <input type="text" id="krr-vb-template-title" placeholder="Template name..." style="width:100%;margin-top:6px;" />
              <button type="button" class="button" id="krr-vb-save-template" style="width:100%;margin-top:6px;">Save Page as Template</button>

              <h3>Navigation &amp; Global Styles</h3>
              <p><a class="button" href="<?= esc_url(admin_url('nav-menus.php')); ?>" target="_blank" rel="noopener noreferrer">Edit WordPress Menus</a></p>
              <div class="krr-vb-field-group">
                <label>Primary Color <input type="color" id="krr-vb-color-primary" value="#0f2942" /></label>
                <label>Accent Color <input type="color" id="krr-vb-color-accent" value="#047857" /></label>
                <label>Header CTA Label <input type="text" id="krr-vb-header-cta" /></label>
                <label>Header CTA URL <input type="url" id="krr-vb-header-url" /></label>
                <label>Footer Tagline <input type="text" id="krr-vb-footer-tagline" /></label>
                <button type="button" class="button" id="krr-vb-save-styles">Save Global Styles</button>
              </div>
            </aside>

            <section class="krr-vb-canvas-wrap">
              <div id="krr-vb-canvas" class="krr-vb-canvas krr-vb-device-desktop"></div>
            </section>

            <aside class="krr-vb-inspector">
              <h3>Section Inspector</h3>
              <div id="krr-vb-section-inspector">Select a section on the canvas to edit headings, media, links, and layout.</div>

              <hr />
              <h3>Page Settings &amp; SEO</h3>
              <div class="krr-vb-field-group">
                <label>Page Title <input type="text" id="krr-vb-page-title" /></label>
                <label>Visibility Status
                  <select id="krr-vb-page-status">
                    <option value="publish">Published (Public)</option>
                    <option value="draft">Draft (Unpublished)</option>
                    <option value="private">Private (Admins Only)</option>
                  </select>
                </label>
                <label><input type="checkbox" id="krr-vb-set-home" /> Set as Site Homepage</label>
                <label>SEO Title <input type="text" id="krr-vb-seo-title" /></label>
                <label>SEO Meta Description <textarea id="krr-vb-seo-desc" rows="2"></textarea></label>
                <label>Open Graph Image URL <input type="url" id="krr-vb-seo-og" /></label>
              </div>

              <hr />
              <h3>Revision History</h3>
              <ul id="krr-vb-revisions" class="krr-vb-revisions"></ul>
            </aside>
          </div>
        </div>
        <?php
    }
}
