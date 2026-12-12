<?php
if (!defined('ABSPATH')) {
    exit;
}
get_header();
?>
<main id="krr-main-content" class="krr-main krr-container">
  <header class="krr-archive-header">
    <h1><?php the_archive_title(); ?></h1>
    <?php the_archive_description('<div class="krr-archive-desc">', '</div>'); ?>
  </header>
  <?php if (have_posts()) : ?>
    <div class="krr-cards-grid">
      <?php while (have_posts()) : the_post(); ?>
        <article <?php post_class('krr-card'); ?>>
          <h2><a href="<?php the_permalink(); ?>"><?php the_title(); ?></a></h2>
          <div><?php the_excerpt(); ?></div>
        </article>
      <?php endwhile; ?>
    </div>
    <?php the_posts_pagination(); ?>
  <?php else : ?>
    <p><?= esc_html(krr_theme_t('No entries found in this section.', 'Aucun élément dans cette rubrique.')); ?></p>
  <?php endif; ?>
</main>
<?php get_footer(); ?>
