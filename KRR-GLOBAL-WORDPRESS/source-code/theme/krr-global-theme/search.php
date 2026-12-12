<?php
if (!defined('ABSPATH')) {
    exit;
}
get_header();
?>
<main id="krr-main-content" class="krr-main krr-container">
  <h1><?= esc_html(sprintf(krr_theme_t('Search results for: %s', 'Résultats pour : %s'), get_search_query())); ?></h1>
  <?php get_search_form(); ?>
  <?php if (have_posts()) : ?>
    <div class="krr-cards-grid">
      <?php while (have_posts()) : the_post(); ?>
        <article class="krr-card">
          <h2><a href="<?php the_permalink(); ?>"><?php the_title(); ?></a></h2>
          <div><?php the_excerpt(); ?></div>
        </article>
      <?php endwhile; ?>
    </div>
    <?php the_posts_pagination(); ?>
  <?php else : ?>
    <p><?= esc_html(krr_theme_t('No matching results found.', 'Aucun résultat trouvé.')); ?></p>
  <?php endif; ?>
</main>
<?php get_footer(); ?>
