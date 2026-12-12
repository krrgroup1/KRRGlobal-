<?php
if (!defined('ABSPATH')) {
    exit;
}
get_header();

$lang = krr_theme_lang();
$headline = $lang === 'fr'
    ? (string) get_theme_mod('krr_hero_headline_fr', 'Plateforme Unifiée de Gestion Scolaire et Vérification Mobile Money')
    : (string) get_theme_mod('krr_hero_headline_en', 'Unified School Management & Mobile Money Fee Verification Platform');
$sub = $lang === 'fr'
    ? (string) get_theme_mod('krr_hero_sub_fr', 'Administration multi-écoles pour les systèmes anglophone, francophone et technique avec reçus vérifiés et bulletins scolaires.')
    : (string) get_theme_mod('krr_hero_sub_en', 'Multi-tenant administration for Anglophone, Francophone, and Technical & Vocational schools with verified receipts and academic reporting.');
$portalUrl = (string) get_theme_mod('krr_portal_page_url', home_url('/krr-portal/'));
$admissionsUrl = (string) get_theme_mod('krr_admissions_page_url', home_url('/krr-admissions/'));
$momoNote = (string) get_theme_mod('krr_momo_guide_note', 'Tuition and subscription payments are submitted via official MTN Mobile Money or Orange Money accounts and confirmed manually by an authorized officer before an official receipt is issued.');
$customFrontId = (get_option('show_on_front') === 'page') ? (int) get_option('page_on_front', 0) : 0;
?>

<main id="krr-main-content" class="krr-main">
<?php if ($customFrontId > 0 && have_posts()) : ?>
  <div class="krr-container krr-article">
    <?php while (have_posts()) : the_post(); ?>
      <?php the_content(); ?>
    <?php endwhile; ?>
  </div>
<?php else : ?>
  <section class="krr-hero">
    <div class="krr-container krr-hero-grid">
      <div>
        <span class="krr-kicker"><?= esc_html(krr_theme_t('Multi-School SaaS & Institution Portal', 'Plateforme Multi-Écoles & Portail Éducatif')); ?></span>
        <h1><?= esc_html($headline); ?></h1>
        <p class="krr-hero-sub"><?= esc_html($sub); ?></p>
        <div class="krr-hero-ctas">
          <a class="krr-btn-primary" href="<?= esc_url(home_url('/krr-register-school/')); ?>"><?= esc_html(krr_theme_t('Register a School', 'Inscrire une École')); ?></a>
          <a class="krr-btn-secondary" href="<?= esc_url($admissionsUrl); ?>"><?= esc_html(krr_theme_t('Online Admissions', 'Admissions en Ligne')); ?></a>
          <a class="krr-btn-outline" href="<?= esc_url($portalUrl); ?>"><?= esc_html(krr_theme_t('Sign In to Portal', 'Connexion Portail')); ?></a>
        </div>
      </div>
      <div class="krr-hero-card">
        <h2><?= esc_html(krr_theme_t('Instant Document Verification', 'Vérification Instantanée')); ?></h2>
        <p><?= esc_html(krr_theme_t('Verify an official KRR GLOBAL receipt or report card directly against the school ledger.', 'Vérifiez un reçu officiel ou un bulletin directement dans le registre de l’école.')); ?></p>
        <?php
        if (shortcode_exists('krr_receipt_verify')) {
            echo do_shortcode('[krr_receipt_verify]');
        } else {
            echo '<p><small>' . esc_html(krr_theme_t('Activate the KRR GLOBAL Core Plugin to enable live receipt verification.', 'Activez le plugin principal KRR GLOBAL pour activer la vérification.')) . '</small></p>';
        }
        ?>
      </div>
    </div>
  </section>

  <section class="krr-section">
    <div class="krr-container">
      <h2><?= esc_html(krr_theme_t('Core School Management Capabilities', 'Fonctionnalités Principales de Gestion')); ?></h2>
      <div class="krr-cards-grid">
        <article class="krr-card">
          <h3><?= esc_html(krr_theme_t('Anglophone, Francophone & Technical', 'Systèmes Anglophone, Francophone & Technique')); ?></h3>
          <p><?= esc_html(krr_theme_t('Separate configurable levels from Form 1 to Upper Sixth, 6ème to Terminale, and Technical Trades without forcing mismatched grading scales.', 'Niveaux configurables séparément du Form 1 à Upper Sixth, de la 6ème à la Terminale, et filières techniques.')); ?></p>
        </article>
        <article class="krr-card">
          <h3><?= esc_html(krr_theme_t('Manual MTN MoMo & Orange Money', 'Vérification Manuelle MTN MoMo & Orange Money')); ?></h3>
          <p><?= esc_html($momoNote); ?></p>
        </article>
        <article class="krr-card">
          <h3><?= esc_html(krr_theme_t('Dedicated Role Portals', 'Portails Sécurisés par Rôle')); ?></h3>
          <p><?= esc_html(krr_theme_t('Isolated portals for Platform Super Administrators, School Admins, Bursars, Teachers, Students, and Parents.', 'Portails isolés par établissement pour Administrateurs, Économes, Enseignants, Élèves et Parents.')); ?></p>
        </article>
      </div>
    </div>
  </section>

  <?php
  $programmes = new WP_Query(['post_type' => ['krr_programme', 'krr_trade'], 'posts_per_page' => 6, 'post_status' => 'publish']);
  if ($programmes->have_posts()) :
  ?>
  <section class="krr-section krr-section-alt">
    <div class="krr-container">
      <h2><?= esc_html(krr_theme_t('Academic Programmes & Technical Trades', 'Programmes Académiques & Filières Techniques')); ?></h2>
      <div class="krr-cards-grid">
        <?php while ($programmes->have_posts()) : $programmes->the_post(); ?>
          <article class="krr-card">
            <h3><a href="<?php the_permalink(); ?>"><?php echo esc_html($lang === 'fr' && get_post_meta(get_the_ID(), '_krr_title_fr', true) ? (string) get_post_meta(get_the_ID(), '_krr_title_fr', true) : get_the_title()); ?></a></h3>
            <div><?php the_excerpt(); ?></div>
          </article>
        <?php endwhile; wp_reset_postdata(); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php
  $newsAndEvents = new WP_Query(['post_type' => ['krr_news', 'krr_event'], 'posts_per_page' => 4, 'post_status' => 'publish']);
  if ($newsAndEvents->have_posts()) :
  ?>
  <section class="krr-section">
    <div class="krr-container">
      <h2><?= esc_html(krr_theme_t('School News & Academic Calendar', 'Actualités & Calendrier Scolaire')); ?></h2>
      <div class="krr-cards-grid">
        <?php while ($newsAndEvents->have_posts()) : $newsAndEvents->the_post(); ?>
          <article class="krr-card">
            <h3><a href="<?php the_permalink(); ?>"><?php echo esc_html($lang === 'fr' && get_post_meta(get_the_ID(), '_krr_title_fr', true) ? (string) get_post_meta(get_the_ID(), '_krr_title_fr', true) : get_the_title()); ?></a></h3>
            <?php $evDate = (string) get_post_meta(get_the_ID(), '_krr_event_date', true); ?>
            <?php if ($evDate !== '') : ?><p><small><strong><?= esc_html($evDate); ?></strong></small></p><?php endif; ?>
            <div><?php the_excerpt(); ?></div>
          </article>
        <?php endwhile; wp_reset_postdata(); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>

  <?php if (shortcode_exists('krr_school_directory')) : ?>
  <section class="krr-section">
    <div class="krr-container">
      <?= do_shortcode('[krr_school_directory]'); ?>
    </div>
  </section>
  <?php endif; ?>

  <?php
  $faqs = new WP_Query(['post_type' => 'krr_faq', 'posts_per_page' => 6, 'post_status' => 'publish']);
  if ($faqs->have_posts()) :
  ?>
  <section class="krr-section krr-section-alt">
    <div class="krr-container">
      <h2><?= esc_html(krr_theme_t('Frequently Asked Questions', 'Questions Fréquentes')); ?></h2>
      <div class="krr-faq-list">
        <?php while ($faqs->have_posts()) : $faqs->the_post(); ?>
          <details class="krr-faq-item">
            <summary><?php echo esc_html($lang === 'fr' && get_post_meta(get_the_ID(), '_krr_title_fr', true) ? (string) get_post_meta(get_the_ID(), '_krr_title_fr', true) : get_the_title()); ?></summary>
            <div><?php
              $frBody = (string) get_post_meta(get_the_ID(), '_krr_content_fr', true);
              if ($lang === 'fr' && $frBody !== '') {
                  echo wp_kses_post($frBody);
              } else {
                  the_content();
              }
            ?></div>
          </details>
        <?php endwhile; wp_reset_postdata(); ?>
      </div>
    </div>
  </section>
  <?php endif; ?>
<?php endif; ?>
</main>

<?php get_footer(); ?>
