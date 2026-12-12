<?php
if (!defined('ABSPATH')) {
    exit;
}
$email = (string) get_theme_mod('krr_contact_email', '');
$phone = (string) get_theme_mod('krr_contact_phone', '');
$address = (string) get_theme_mod('krr_contact_address', '');
$vbStyles = get_option('krr_vb_global_styles', []);
$footerTagline = (is_array($vbStyles) && !empty($vbStyles['footer_tagline']))
    ? (string) $vbStyles['footer_tagline']
    : (string) get_bloginfo('description');
?>
<footer class="krr-site-footer" role="contentinfo">
  <div class="krr-container krr-footer-grid">
    <div>
      <h3><?php bloginfo('name'); ?></h3>
      <?php if ($footerTagline !== '') : ?><p><?= esc_html($footerTagline); ?></p><?php endif; ?>
      <?php if ($address !== '' || $phone !== '' || $email !== '') : ?>
        <ul class="krr-contact-list">
          <?php if ($address !== '') : ?><li><?= esc_html($address); ?></li><?php endif; ?>
          <?php if ($phone !== '') : ?><li><?= esc_html($phone); ?></li><?php endif; ?>
          <?php if ($email !== '') : ?><li><a href="mailto:<?= esc_attr($email); ?>"><?= esc_html($email); ?></a></li><?php endif; ?>
        </ul>
      <?php else : ?>
        <p><small><?= esc_html(krr_theme_t('Configure official contact details in Appearance -> Customize -> KRR GLOBAL Identity.', 'Configurez vos coordonnées officielles dans Apparence -> Personnaliser.')); ?></small></p>
      <?php endif; ?>
    </div>

    <div>
      <h4><?= esc_html(krr_theme_t('Platform & Portals', 'Plateforme & Portails')); ?></h4>
      <?php
      if (has_nav_menu('footer')) {
          wp_nav_menu(['theme_location' => 'footer', 'container' => false]);
      } else {
          echo '<ul>';
          echo '<li><a href="' . esc_url(home_url('/krr-virtual-schools/')) . '">' . esc_html(krr_theme_t('Partner Schools', 'Écoles Partenaires')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/krr-register-school/')) . '">' . esc_html(krr_theme_t('Register a School', 'Inscrire une École')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/krr-admissions/')) . '">' . esc_html(krr_theme_t('Online Admissions', 'Admissions en Ligne')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/krr-verify-document/')) . '">' . esc_html(krr_theme_t('Receipt & Report Card Verification', 'Vérification de Reçus & Bulletins')) . '</a></li>';
          echo '</ul>';
      }
      ?>
    </div>

    <div>
      <h4><?= esc_html(krr_theme_t('Legal & Policies', 'Mentions Légales')); ?></h4>
      <?php
      if (has_nav_menu('legal')) {
          wp_nav_menu(['theme_location' => 'legal', 'container' => false]);
      } else {
          echo '<ul>';
          echo '<li><a href="' . esc_url(get_privacy_policy_url() ?: home_url('/privacy-policy/')) . '">' . esc_html(krr_theme_t('Privacy Policy', 'Politique de Confidentialité')) . '</a></li>';
          echo '<li><a href="' . esc_url(home_url('/terms-and-conditions/')) . '">' . esc_html(krr_theme_t('Terms & Conditions', 'Conditions Générales')) . '</a></li>';
          echo '</ul>';
      }
      if (is_active_sidebar('krr-footer-info')) {
          dynamic_sidebar('krr-footer-info');
      }
      ?>
    </div>
  </div>

  <?php if (krr_theme_is_ad_allowed_context() && is_active_sidebar('krr-public-ad-slot')) : ?>
    <div class="krr-container krr-public-ad-wrap">
      <?php dynamic_sidebar('krr-public-ad-slot'); ?>
    </div>
  <?php endif; ?>

  <div class="krr-container krr-footer-bottom">
    <small>&copy; <?= esc_html(gmdate('Y')); ?> <?php bloginfo('name'); ?>.</small>
  </div>
</footer>
<?php wp_footer(); ?>
</body>
</html>
