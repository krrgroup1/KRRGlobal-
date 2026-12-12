<?php
if (!defined('ABSPATH')) {
    exit;
}
get_header();
?>
<main id="krr-main-content" class="krr-main krr-container">
  <?php if (have_posts()) : ?>
    <?php while (have_posts()) : the_post(); ?>
      <article id="post-<?php the_ID(); ?>" <?php post_class('krr-article'); ?>>
        <h1><?php the_title(); ?></h1>
        <div class="krr-entry-content"><?php the_content(); ?></div>
      </article>
    <?php endwhile; ?>
    <?php the_posts_pagination(); ?>
  <?php else : ?>
    <p><?= esc_html(krr_theme_t('No content found.', 'Aucun contenu trouvé.')); ?></p>
  <?php endif; ?>
</main>
<?php get_footer(); ?>
