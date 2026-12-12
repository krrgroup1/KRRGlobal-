<?php
/**
 * Theme-independent Virtual School wrapper template.
 * Ensures /school/{slug}/ continues rendering even if a third-party WordPress theme is activated.
 */

if (!defined('ABSPATH')) {
    exit;
}

get_header();
?>
<main id="primary" class="krr-virtual-school-main" style="max-width:1120px;margin:32px auto;padding:0 16px;">
  <?= \KrrGlobalWp\Shortcodes::render_virtual_school(); ?>
</main>
<?php
get_footer();
