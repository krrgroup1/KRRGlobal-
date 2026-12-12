<?php
/**
 * Template Name: KRR GLOBAL Portal Canvas (Ad-Free)
 * Description: Distraction-free portal workspace with zero advertising scripts or public sidebars.
 */

if (!defined('ABSPATH')) {
    exit;
}
get_header();
?>
<main id="krr-main-content" class="krr-main krr-container krr-portal-canvas">
  <?php while (have_posts()) : the_post(); ?>
    <h1><?php the_title(); ?></h1>
    <?php the_content(); ?>
  <?php endwhile; ?>
</main>
<?php get_footer(); ?>
