<?php
if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

delete_option('krr_global_api_base');
delete_option('krr_global_school_slug');
delete_option('krr_global_default_lang');
delete_option('krr_global_iframe_height');
