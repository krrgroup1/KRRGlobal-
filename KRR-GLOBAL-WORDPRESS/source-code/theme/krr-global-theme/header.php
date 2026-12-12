<?php
if (!defined('ABSPATH')) {
    exit;
}
$lang = krr_theme_lang();
$vbStyles = get_option('krr_vb_global_styles', []);
$portalUrl = (is_array($vbStyles) && !empty($vbStyles['header_cta_url']))
    ? (string) $vbStyles['header_cta_url']
    : (string) get_theme_mod('krr_portal_page_url', home_url('/krr-portal/'));
$ctaLabel = (is_array($vbStyles) && !empty($vbStyles['header_cta_label']))
    ? (string) $vbStyles['header_cta_label']
    : krr_theme_t('Portal Sign In', 'Connexion Portail');
$enUrl = add_query_arg('krr_lang', 'en');
$frUrl = add_query_arg('krr_lang', 'fr');
?>
<!doctype html>
<html <?php language_attributes(); ?>>
<head>
  <meta charset="<?php bloginfo('charset'); ?>" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <?php wp_head(); ?>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>
<a class="krr-skip-link" href="#krr-main-content"><?= esc_html(krr_theme_t('Skip to main content', 'Aller au contenu principal')); ?></a>

<header class="krr-site-header" role="banner">
  <div class="krr-container krr-header-inner">
    <div class="krr-brand">
      <?php if (has_custom_logo()) : ?>
        <div class="krr-logo-wrap"><?php the_custom_logo(); ?></div>
      <?php endif; ?>
      <a class="krr-site-title" href="<?= esc_url(home_url('/')); ?>">
        <span><?php bloginfo('name'); ?></span>
      </a>
    </div>

    <button class="krr-nav-toggle" type="button" aria-expanded="false" aria-controls="krr-primary-nav">
      <?= esc_html(krr_theme_t('Menu', 'Menu')); ?>
    </button>

    <nav id="krr-primary-nav" class="krr-primary-nav" aria-label="<?= esc_attr(krr_theme_t('Main navigation', 'Navigation principale')); ?>">
      <?php
      if (has_nav_menu('primary')) {
          wp_nav_menu([
              'theme_location' => 'primary',
              'container' => false,
              'menu_class' => 'krr-menu-list',
          ]);
      } else {
          echo '<ul class="krr-menu-list">';
          echo '<li><a href="' . esc_url(home_url('/')) . '">' . esc_html(krr_theme_t('Home', 'Accueil')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/programmes/')) . '">' . esc_html(krr_theme_t('Programmes', 'Programmes')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/trades/')) . '">' . esc_html(krr_theme_t('Technical Trades', 'Filières Techniques')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/krr-admissions/')) . '">' . esc_html(krr_theme_t('Admissions', 'Admissions')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/krr-verify-document/')) . '">' . esc_html(krr_theme_t('Verify Receipt', 'Vérifier un Reçu')) . '</a></li>';
          echo '</ul>';
      }
      ?>
      <div class="krr-header-actions">
        <span class="krr-lang-switch" aria-label="Language">
          <a href="<?= esc_url($enUrl); ?>" class="<?= $lang === 'en' ? 'active' : ''; ?>">EN</a> /
          <a href="<?= esc_url($frUrl); ?>" class="<?= $lang === 'fr' ? 'active' : ''; ?>">FR</a>
        </span>
        <a class="krr-cta-btn" href="<?= esc_url($portalUrl); ?>">
          <?= esc_html($ctaLabel); ?>
        </a>
      </div>
    </nav>
  </div>
</header>
