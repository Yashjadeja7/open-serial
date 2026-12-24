<?php
// Runs the parts of the plugin that need no WordPress, for the tests in this folder.
// In: a list of { "html", "options" }, { "assign": [posts], "names" }, { "heading": [title, number], "names" }
// or { "picture": base64 } as JSON. Out: the answers.
define( 'ABSPATH', __DIR__ );
error_reporting( E_ALL );
set_error_handler( static function ( $n, $message, $file, $line ) {
	throw new ErrorException( $message, 0, $n, $file, $line );
} );
require __DIR__ . '/../open-serial/includes/class-open-serial-text.php';
require __DIR__ . '/../open-serial/includes/class-open-serial-numbers.php';
require __DIR__ . '/../open-serial/includes/class-open-serial-pictures.php';
$answers = array();
foreach ( json_decode( stream_get_contents( STDIN ), true ) as $case ) {
	$names = $case['names'] ?? array();
	if ( isset( $case['picture'] ) ) {
		$clean     = Open_Serial_Pictures::clean( base64_decode( $case['picture'] ) );
		$answers[] = null === $clean ? null : base64_encode( $clean );
	} elseif ( isset( $case['html'] ) ) {
		$answers[] = Open_Serial_Text::from_html( $case['html'], $case['options'] ?? array() );
	} elseif ( isset( $case['assign'] ) ) {
		$posts = array();
		foreach ( $case['assign'] as $k => $post ) {
			$posts[] = array(
				'id'     => $k,
				'title'  => $post[0],
				'number' => isset( $post[1] ) ? (float) $post[1] : null,
				'extra'  => ! empty( $post[2] ),
			);
		}
		$answers[] = array_values( Open_Serial_Numbers::assign( $posts, $names ) );
	} else {
		$answers[] = Open_Serial_Numbers::heading( $case['heading'][0], (float) $case['heading'][1], $names );
	}
}
echo json_encode( $answers, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES );
