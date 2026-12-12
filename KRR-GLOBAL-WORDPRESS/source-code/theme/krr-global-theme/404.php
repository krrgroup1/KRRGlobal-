<?php
if (!defined('ABSPATH')) {
    exit;
}
get_header();
?>
<main id="krr-main-content" class="krr-main krr-container">
  <section class="krr-card" style="max-width:620px;margin:40px auto;text-align:center;">
    <h1>404</h1>
    <p><?= esc_html(krr_theme_t('The requested page could not be found.', 'La page demandée est introuvable.')); ?></p>
    <a class="krr-btn-primary" href="<?= esc_url(home_url('/')); ?>"><?= esc_html(krr_theme_t('Return Home', 'Retour à l’accueil')); ?></a>
  </section>
</main>
<?php get_footer(); ?>
