<?php
/**
 * Template Name: KRR GLOBAL Online Admissions (Ad-Free)
 * Description: Dedicated online admissions workflow page without advertisements.
 */

if (!defined('ABSPATH')) {
    exit;
}
get_header();
?>
<main id="krr-main-content" class="krr-main krr-container">
  <?php while (have_posts()) : the_post(); ?>
    <h1><?php the_title(); ?></h1>
    <div><?php the_content(); ?></div>
    <?php
    if (shortcode_exists('krr_admissions_apply') && !has_shortcode(get_the_content(), 'krr_admissions_apply')) {
        echo do_shortcode('[krr_admissions_apply]');
    }
    ?>
  <?php endwhile; ?>
</main>
<?php get_footer(); ?>
