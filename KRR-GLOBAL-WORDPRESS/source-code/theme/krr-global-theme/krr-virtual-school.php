<?php
/**
 * Tenant School Microsite Template (/school/{slug}/).
 * Renders real database school details, classes/trades, official Mobile Money payment instructions,
 * public announcements, and admissions application without ads.
 */

if (!defined('ABSPATH')) {
    exit;
}

get_header();
$slug = sanitize_title((string) get_query_var('krr_school_slug', ''));
?>
<main id="krr-main-content" class="krr-main krr-container krr-article">
<?php
if (class_exists('\KrrGlobalWp\RestApi') && $slug !== '') {
    $req = new \WP_REST_Request('GET', '/krr-global/v1/public/schools/' . $slug);
    $req->set_param('slug', $slug);
    $res = \KrrGlobalWp\RestApi::get_public_school_detail($req);
    if ($res->status === 200 && !empty($res->data['school'])) {
        $s = $res->data['school'];
        $logoUrl = !empty($s['logo_attachment_id']) ? wp_get_attachment_image_url((int) $s['logo_attachment_id'], 'medium') : '';
        ?>
        <section class="krr-card" style="margin-bottom:24px;">
          <?php if ($logoUrl) : ?>
            <img src="<?= esc_url($logoUrl); ?>" alt="<?= esc_attr((string) $s['name']); ?>" style="max-height:72px;margin-bottom:12px;" />
          <?php endif; ?>
          <h1><?= esc_html((string) $s['name']); ?></h1>
          <?php if (!empty($s['slogan'])) : ?><p><em><?= esc_html((string) $s['slogan']); ?></em></p><?php endif; ?>
          <p><?= esc_html(trim(($s['school_type'] ?? '') . ' — ' . ($s['city'] ?? '') . ', ' . ($s['country'] ?? ''))); ?></p>
          <?php if (!empty($s['address']) || !empty($s['phone']) || !empty($s['email'])) : ?>
            <p><small><?= esc_html(trim(($s['address'] ?? '') . ' | ' . ($s['phone'] ?? '') . ' | ' . ($s['email'] ?? ''))); ?></small></p>
          <?php endif; ?>
        </section>

        <?php if (!empty($res->data['classes'])) : ?>
          <section class="krr-card" style="margin-bottom:24px;">
            <h2><?= esc_html(krr_theme_t('Academic Programmes, Classes & Technical Trades', 'Programmes, Classes & Filières')); ?></h2>
            <div class="krr-cards-grid">
              <?php foreach ($res->data['classes'] as $cl) : ?>
                <article class="krr-card">
                  <h3><?= esc_html((string) $cl['name']); ?></h3>
                  <p><?= esc_html((string) ($cl['education_system'] . ' — ' . $cl['pathway_type'] . ($cl['stream_or_trade'] ? ' (' . $cl['stream_or_trade'] . ')' : ''))); ?></p>
                </article>
              <?php endforeach; ?>
            </div>
          </section>
        <?php endif; ?>

        <?php if (!empty($res->data['payment_accounts'])) : ?>
          <section class="krr-card" style="margin-bottom:24px;">
            <h2><?= esc_html(krr_theme_t('Official Tuition Mobile Money Accounts', 'Comptes Officiels Mobile Money')); ?></h2>
            <ul>
              <?php foreach ($res->data['payment_accounts'] as $pa) : ?>
                <li><strong><?= esc_html((string) $pa['method']); ?></strong>: <?= esc_html((string) $pa['account_name']); ?> — <code><?= esc_html((string) $pa['phone_number']); ?></code>
                <?php if (!empty($pa['instructions'])) : ?><div><small><?= esc_html((string) $pa['instructions']); ?></small></div><?php endif; ?></li>
              <?php endforeach; ?>
            </ul>
          </section>
        <?php endif; ?>

        <?php if (!empty($res->data['announcements'])) : ?>
          <section class="krr-card" style="margin-bottom:24px;">
            <h2><?= esc_html(krr_theme_t('Public Announcements', 'Annonces Publiques')); ?></h2>
            <?php foreach ($res->data['announcements'] as $ann) : ?>
              <article style="margin-bottom:14px;">
                <strong><?= esc_html((string) $ann['title']); ?></strong>
                <p><?= esc_html((string) $ann['body']); ?></p>
              </article>
            <?php endforeach; ?>
          </section>
        <?php endif; ?>

        <?php
        if (shortcode_exists('krr_admissions_apply')) {
            echo do_shortcode('[krr_admissions_apply school_id="' . (int) $s['id'] . '"]');
        }
    } else {
        echo '<section class="krr-card"><h1>' . esc_html(krr_theme_t('School Profile Not Found', 'École Introuvable')) . '</h1></section>';
    }
} elseif (shortcode_exists('krr_virtual_school')) {
    echo do_shortcode('[krr_virtual_school]');
}
?>
</main>
<?php get_footer(); ?>
