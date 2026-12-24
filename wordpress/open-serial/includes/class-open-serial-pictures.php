<?php
/**
 * Pictures: covers, and the ones in chapters.
 *
 * Web servers hand out WordPress's uploads by themselves, without the permission apps in a browser need (core 13.1.1),
 * and with whatever a camera wrote into them: often the place where a photo was taken. So apps get a novel's pictures
 * from this plugin, without those details (identity 2.5). The pictures on the website stay as they are.
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Links to pictures, and the pictures themselves.
 */
class Open_Serial_Pictures {

	const QUERY = 'open_serial_picture';

	/** Signs the links, so nobody can ask for a picture that isn't in a chapter yet. */
	const KEY = 'open_serial_key';

	/** The kinds this plugin can take hidden details out of. */
	const TYPES = array(
		'jpg'  => 'image/jpeg',
		'jpeg' => 'image/jpeg',
		'png'  => 'image/png',
		'webp' => 'image/webp',
		'gif'  => 'image/gif',
	);

	/** Bytes. A bigger picture could stop a small website. */
	const MOST = 20971520;

	/**
	 * How apps get a picture of this website.
	 *
	 * @param string $src Its address, or the way to it from the start of the website.
	 * @return string|false|null A link from the start of the website; false if apps can't get this kind; null if it isn't an upload.
	 */
	public static function link( $src ) {
		$uploads = wp_get_upload_dir();
		// Old posts often have another beginning: http instead of https, or a "www." the website has lost since.
		$base = preg_replace( '~^(?:https?:)?//(?:www\.)?~i', '//', $uploads['baseurl'] ) . '/';
		$src  = preg_replace( array( '~^(?:https?:)?//(?:www\.)?~i', '~[?#].*$~' ), array( '//', '' ), $src );
		if ( 0 !== strpos( $src, '//' ) ) {
			$base = (string) wp_parse_url( $uploads['baseurl'], PHP_URL_PATH ) . '/';
		}
		if ( 0 !== strpos( $src, $base ) ) {
			return null;
		}
		$path = rawurldecode( substr( $src, strlen( $base ) ) );
		if ( ! is_file( $uploads['basedir'] . '/' . $path ) || ! self::is_open( $uploads['basedir'], $path ) ) {
			return null;
		}
		$type = strtolower( pathinfo( $path, PATHINFO_EXTENSION ) );
		if ( ! isset( self::TYPES[ $type ] ) || filesize( $uploads['basedir'] . '/' . $path ) > self::MOST ) {
			return false;
		}
		// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- file names may have any letters.
		$name = strtr( rtrim( base64_encode( $path ), '=' ), '+/', '-_' );
		$home = untrailingslashit( (string) wp_parse_url( get_option( 'home' ), PHP_URL_PATH ) );
		// Always this kind of address: many web hosts answer for everything that ends in ".png" themselves.
		return "$home/?" . self::QUERY . "=$name-" . self::sign( $path ) . ".$type";
	}

	/**
	 * Is a file in a folder the web server gives to everyone? Shops and download plugins put files in closed ones.
	 *
	 * @param string $folder Where uploads are.
	 * @param string $path   The way from there.
	 * @return bool
	 */
	private static function is_open( $folder, $path ) {
		$parts = explode( '/', $path );
		array_pop( $parts );
		foreach ( $parts as $part ) {
			if ( '' === $part || '.' === $part[0] || '_' === $part[0] ) {
				return false;
			}
			$folder .= "/$part";
			if ( is_file( "$folder/.htaccess" ) ) {
				return false;
			}
		}
		return true;
	}

	/**
	 * The mark that says this plugin made a link.
	 *
	 * @param string $path The way to the picture.
	 * @return string
	 */
	private static function sign( $path ) {
		$key = get_option( self::KEY );
		if ( ! $key ) {
			add_option( self::KEY, wp_generate_password( 40, false ) );
			$key = get_option( self::KEY );
		}
		return substr( hash_hmac( 'sha256', $path, (string) $key ), 0, 16 );
	}

	/**
	 * The picture a link asks for.
	 *
	 * @param string $asked What stands behind the "=".
	 * @return array|null file, type.
	 */
	public static function find( $asked ) {
		if ( ! preg_match( '/^([A-Za-z0-9_-]+)-([0-9a-f]{16})\.([a-z]{3,4})$/', $asked, $m ) || ! isset( self::TYPES[ $m[3] ] ) ) {
			return null;
		}
		// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		$path = (string) base64_decode( strtr( $m[1], '-_', '+/' ) );
		if ( ! hash_equals( self::sign( $path ), $m[2] ) || false !== strpos( "/$path/", '/../' ) ) {
			return null;
		}
		$folder = wp_get_upload_dir()['basedir'];
		return is_file( "$folder/$path" ) && self::is_open( $folder, $path ) ? array(
			'file' => "$folder/$path",
			'type' => $m[3],
		) : null;
	}

	// ---------- hidden details; needs no WordPress functions, so it can be tested by itself ----------

	/**
	 * A picture without what isn't part of the picture: place, date, camera, names, comments. Nothing is compressed again.
	 *
	 * @param string $bytes The picture.
	 * @return string|null Null if it isn't a picture of a kind this can read.
	 */
	public static function clean( $bytes ) {
		if ( "\xFF\xD8" === substr( $bytes, 0, 2 ) ) {
			return self::clean_jpeg( $bytes );
		}
		if ( "\x89PNG\r\n\x1A\n" === substr( $bytes, 0, 8 ) ) {
			return self::clean_png( $bytes );
		}
		if ( 'RIFF' === substr( $bytes, 0, 4 ) && 'WEBP' === substr( $bytes, 8, 4 ) ) {
			return self::clean_webp( $bytes );
		}
		if ( preg_match( '/^GIF8[79]a/', $bytes ) ) {
			return self::clean_gif( $bytes );
		}
		return null;
	}

	/**
	 * JPEG: a row of parts, each with its length. Colours stay; camera details, captions and comments go. So does
	 * everything behind the end: phones put a second picture or a short film there, with details of its own.
	 *
	 * @param string $b The picture.
	 * @return string|null
	 */
	private static function clean_jpeg( $b ) {
		$out  = "\xFF\xD8";
		$turn = 1;
		$end  = strlen( $b );
		$at   = 2;
		while ( $at + 1 < $end ) {
			if ( "\xFF" !== $b[ $at ] ) {
				return null;
			}
			$mark = ord( $b[ $at + 1 ] );
			if ( 0xFF === $mark ) {
				++$at;
				continue;
			}
			if ( 0xD9 === $mark ) {
				break;
			}
			if ( 0x01 === $mark || ( $mark >= 0xD0 && $mark <= 0xD7 ) ) {
				$at += 2;
				continue;
			}
			if ( $at + 4 > $end ) {
				return null;
			}
			$length = 2 + unpack( 'n', $b, $at + 2 )[1];
			if ( $length < 4 || $at + $length > $end ) {
				return null;
			}
			$part = substr( $b, $at, $length );
			$at  += $length;
			if ( 0xE1 === $mark && 'Exif' === substr( $part, 4, 4 ) ) {
				$turn = self::turned( substr( $part, 10 ) );
			}
			// JFIF, the colour profile and Adobe's colour kind say how to show it. The other notes of this sort don't.
			$is_note = 0xFE === $mark || ( $mark >= 0xE1 && $mark <= 0xEF );
			$is_kept = ( 0xE2 === $mark && 'ICC_PROFILE' === substr( $part, 4, 11 ) ) || 0xEE === $mark;
			if ( $is_note && ! $is_kept ) {
				continue;
			}
			$out .= $part;
			if ( 0xDA === $mark ) { // The picture itself, up to the next mark.
				$next = preg_match( '/\xFF[^\x00\xD0-\xD7\xFF]/', $b, $m, PREG_OFFSET_CAPTURE, $at ) ? $m[0][1] : $end;
				$out .= substr( $b, $at, $next - $at );
				$at   = $next;
			}
		}
		// "Show me on my side" was among the camera's details. It is the one that has to stay.
		$side = $turn > 1 && $turn < 9 ? "\xFF\xE1\x00\x22Exif\0\0MM\x00\x2A\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00" . chr( $turn ) . "\x00\x00\x00\x00\x00\x00" : '';
		return "\xFF\xD8" . $side . substr( $out, 2 ) . "\xFF\xD9";
	}

	/**
	 * Which way up a photo is (1 is upright).
	 *
	 * @param string $exif The camera's details.
	 * @return int
	 */
	private static function turned( $exif ) {
		if ( strlen( $exif ) < 10 ) {
			return 1;
		}
		$small = 'II' === substr( $exif, 0, 2 );
		$start = unpack( $small ? 'V' : 'N', $exif, 4 )[1];
		if ( $start + 2 > strlen( $exif ) ) {
			return 1;
		}
		$count = min( unpack( $small ? 'v' : 'n', $exif, $start )[1], intdiv( strlen( $exif ) - $start - 2, 12 ) );
		for ( $i = 0; $i < $count; $i++ ) {
			$at = $start + 2 + $i * 12;
			if ( 0x0112 === unpack( $small ? 'v' : 'n', $exif, $at )[1] ) {
				return unpack( $small ? 'v' : 'n', $exif, $at + 8 )[1];
			}
		}
		return 1;
	}

	/**
	 * PNG: texts, camera details and the time of the last change go.
	 *
	 * @param string $b The picture.
	 * @return string|null
	 */
	private static function clean_png( $b ) {
		$out = substr( $b, 0, 8 );
		$end = strlen( $b );
		$at  = 8;
		while ( $at + 12 <= $end ) {
			$length = 12 + unpack( 'N', $b, $at )[1];
			$type   = substr( $b, $at + 4, 4 );
			if ( $at + $length > $end ) {
				return null;
			}
			if ( ! in_array( $type, array( 'tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME' ), true ) ) {
				$out .= substr( $b, $at, $length );
			}
			$at += $length;
			if ( 'IEND' === $type ) {
				return $out;
			}
		}
		return null;
	}

	/**
	 * WebP: camera details go, and the note that says they are there.
	 *
	 * @param string $b The picture.
	 * @return string|null
	 */
	private static function clean_webp( $b ) {
		$out = '';
		$end = min( strlen( $b ), 8 + unpack( 'V', $b, 4 )[1] );
		$at  = 12;
		while ( $at + 8 <= $end ) {
			$type   = substr( $b, $at, 4 );
			$length = unpack( 'V', $b, $at + 4 )[1];
			$length = 8 + $length + $length % 2;
			$part   = substr( $b, $at, $length );
			$at    += $length;
			if ( in_array( $type, array( 'EXIF', 'XMP ' ), true ) ) {
				continue;
			}
			if ( 'VP8X' === $type && strlen( $part ) > 8 ) {
				$part[8] = chr( ord( $part[8] ) & ~0x0C );
			}
			$out .= $part;
		}
		return '' === $out ? null : 'RIFF' . pack( 'V', 4 + strlen( $out ) ) . 'WEBP' . $out;
	}

	/**
	 * GIF: comments go, moving pictures keep moving.
	 *
	 * @param string $b The picture.
	 * @return string|null
	 */
	private static function clean_gif( $b ) {
		$end    = strlen( $b );
		$colors = static function ( $at ) use ( $b, $end ) {
			$flags = $at < $end ? ord( $b[ $at ] ) : 0;
			return $flags & 0x80 ? 3 * 2 ** ( ( $flags & 7 ) + 1 ) : 0;
		};
		$behind = static function ( $at ) use ( $b, $end ) {
			// Behind a row of blocks that each begin with their length.
			while ( $at < $end && "\0" !== $b[ $at ] ) {
				$at += ord( $b[ $at ] ) + 1;
			}
			return $at + 1;
		};
		$at     = 13 + $colors( 10 );
		$out    = substr( $b, 0, $at );
		while ( $at < $end ) {
			$from = $at;
			if ( ';' === $b[ $at ] ) {
				return $out . ';';
			}
			if ( '!' === $b[ $at ] ) {
				$kind = substr( $b, $at + 1, 1 );
				$at   = $behind( $at + 2 );
				if ( "\xFE" === $kind || ( "\xFF" === $kind && 'XMP Data' === substr( $b, $from + 3, 8 ) ) ) {
					continue;
				}
			} elseif ( ',' === $b[ $at ] ) {
				$at = $behind( $at + 11 + $colors( $at + 9 ) );
			} else {
				return null;
			}
			$out .= substr( $b, $from, $at - $from );
		}
		return null;
	}
}
