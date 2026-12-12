<?php
if (!defined('ABSPATH')) {
    exit;
}
get_header();
$lang = krr_theme_lang();
?>
<main id="krr-main-content" class="krr-main krr-container">
  <?php while (have_posts()) : the_post(); ?>
    <article id="post-<?php the_ID(); ?>" <?php post_class('krr-article'); ?>>
      <h1><?php echo esc_html($lang === 'fr' && get_post_meta(get_the_ID(), '_krr_title_fr', true) ? (string) get_post_meta(get_the_ID(), '_krr_title_fr', true) : get_the_title()); ?></h1>
      <div class="krr-entry-content">
        <?php
        $fr = (string) get_post_meta(get_the_ID(), '_krr_content_fr', true);
        if ($lang === 'fr' && $fr !== '') {
            echo wp_kses_post($fr);
        } else {
            the_content();
        }
        ?>
      </div>
    </article>
  <?php endwhile; ?>
</main>
<?php get_footer(); ?>
