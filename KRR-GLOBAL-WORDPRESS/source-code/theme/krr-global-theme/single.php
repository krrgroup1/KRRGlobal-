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
      <header class="krr-entry-header">
        <h1><?php echo esc_html($lang === 'fr' && get_post_meta(get_the_ID(), '_krr_title_fr', true) ? (string) get_post_meta(get_the_ID(), '_krr_title_fr', true) : get_the_title()); ?></h1>
        <p class="krr-meta"><time datetime="<?= esc_attr(get_the_date('c')); ?>"><?= esc_html(get_the_date()); ?></time></p>
      </header>
      <?php if (has_post_thumbnail()) : ?>
        <div class="krr-featured-img"><?php the_post_thumbnail('large'); ?></div>
      <?php endif; ?>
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
