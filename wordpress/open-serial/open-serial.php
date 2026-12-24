<?php
/**
 * Plugin Name:       Open Serial
 * Plugin URI:        https://yashjadeja7.github.io/open-serial/guides/wordpress/
 * Description:       Turns a category of posts into a novel that readers can follow in any reading app. Your website stays as it is.
 * Version:           0.1.0
 * Requires at least: 6.2
 * Requires PHP:      7.4
 * Author:            The Open Serial contributors
 * Author URI:        https://github.com/Yashjadeja7/open-serial
 * License:           Apache-2.0
 * License URI:       https://www.apache.org/licenses/LICENSE-2.0
 * Text Domain:       open-serial
 * Update URI:        https://yashjadeja7.github.io/open-serial/wordpress/
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'OPEN_SERIAL_VERSION', '0.1.0' );
define( 'OPEN_SERIAL_FILE', __FILE__ );

require_once __DIR__ . '/includes/class-open-serial-text.php';
require_once __DIR__ . '/includes/class-open-serial-numbers.php';
require_once __DIR__ . '/includes/class-open-serial-pictures.php';
require_once __DIR__ . '/includes/class-open-serial-novels.php';
require_once __DIR__ . '/includes/class-open-serial-chapters.php';
require_once __DIR__ . '/includes/class-open-serial-files.php';

Open_Serial_Files::hooks();

if ( is_admin() ) {
	require_once __DIR__ . '/includes/class-open-serial-admin.php';
	Open_Serial_Admin::hooks();
}

register_activation_hook( __FILE__, array( 'Open_Serial_Files', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'Open_Serial_Files', 'deactivate' ) );
