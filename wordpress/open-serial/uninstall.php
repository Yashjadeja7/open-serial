<?php
/**
 * The plugin is deleted: take everything it remembered along. Posts stay as they are.
 *
 * Switching the plugin off keeps everything, so a novel can come back with its address and its readers' places.
 *
 * @package Open_Serial
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

require_once __DIR__ . '/includes/class-open-serial-novels.php';
require_once __DIR__ . '/includes/class-open-serial-files.php';

foreach ( array_keys( Open_Serial_Novels::all() ) as $open_serial_slug ) {
	Open_Serial_Novels::delete_files( (string) $open_serial_slug );
}
foreach ( array( 'open_serial_novels', 'open_serial_plain_addresses', 'open_serial_changed', 'open_serial_key' ) as $open_serial_option ) {
	delete_option( $open_serial_option );
}
foreach ( array( '_open_serial', '_open_serial_type', '_open_serial_number' ) as $open_serial_key ) {
	delete_post_meta_by_key( $open_serial_key );
}
