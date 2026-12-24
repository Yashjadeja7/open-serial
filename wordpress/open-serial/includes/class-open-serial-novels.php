<?php
/**
 * What the author decided about each novel, and the addresses it has.
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The novels of this website. Each one is a category.
 */
class Open_Serial_Novels {

	const OPTION = 'open_serial_novels';

	/** Set when the web host keeps addresses like /open-serial/my-novel/novel.json for itself. */
	const PLAIN = 'open_serial_plain_addresses';

	const RATINGS  = array( 'all', 'teen', 'mature', 'adult' );
	const STATUSES = array( 'ongoing', 'completed', 'hiatus' );
	const WARNINGS = array( 'violence', 'gore', 'death', 'peril', 'abuse', 'self-harm', 'suicide', 'sexual-content', 'drugs', 'language', 'discrimination' );

	/**
	 * Every novel, by the name in its address.
	 *
	 * @return array[]
	 */
	public static function all() {
		$novels = get_option( self::OPTION, array() );
		return is_array( $novels ) ? $novels : array();
	}

	/**
	 * One novel, or null.
	 *
	 * @param string $slug The name in its address.
	 * @return array|null
	 */
	public static function get( $slug ) {
		return self::all()[ $slug ] ?? null;
	}

	/**
	 * Keep a novel.
	 *
	 * @param string $slug  The name in its address.
	 * @param array  $novel What the author decided.
	 */
	public static function save( $slug, array $novel ) {
		$novels          = self::all();
		$novels[ $slug ] = $novel;
		update_option( self::OPTION, $novels );
	}

	/**
	 * Forget a novel. Its posts stay.
	 *
	 * @param string $slug The name in its address.
	 */
	public static function delete( $slug ) {
		$novels = self::all();
		unset( $novels[ $slug ] );
		update_option( self::OPTION, $novels );
		self::delete_files( $slug );
	}

	/**
	 * Forget the files that were made for a novel.
	 *
	 * @param string $slug The name in its address.
	 */
	public static function delete_files( $slug ) {
		$key = Open_Serial_Files::key( $slug );
		foreach ( array_keys( (array) get_option( $key, array() ) ) as $file ) {
			delete_transient( Open_Serial_Files::key( "$slug/$file" ) );
		}
		delete_transient( $key );
		delete_option( $key );
	}

	/**
	 * A name for the address of a new novel. It never changes afterwards, whatever happens to the title or the
	 * category, because readers' apps keep it.
	 *
	 * @param string $title    The novel's title.
	 * @param int    $category Its category.
	 * @return string
	 */
	public static function new_slug( $title, $category ) {
		$base = trim( substr( preg_replace( '/[^a-z0-9]+/', '-', strtolower( remove_accents( $title ) ) ), 0, 60 ), '-' );
		if ( strlen( $base ) < 2 ) {
			$base = 'novel-' . (int) $category;
		}
		$slug = $base;
		$n    = 1;
		while ( self::get( $slug ) ) {
			++$n;
			$slug = "$base-$n";
		}
		return $slug;
	}

	/**
	 * Check what the form sent.
	 *
	 * @param array  $input The form's fields, without added slashes.
	 * @param string $slug  The novel being changed, or an empty string for a new one.
	 * @return array|WP_Error The novel.
	 */
	public static function from_form( array $input, $slug = '' ) {
		$list  = (array) ( $input['warnings'] ?? array() );
		$input = array_filter( $input, 'is_scalar' );
		$text  = static function ( $name, $max ) use ( $input ) {
			return mb_substr( sanitize_text_field( (string) ( $input[ $name ] ?? '' ) ), 0, $max );
		};
		$one   = static function ( $name, array $allowed, $otherwise ) use ( $input ) {
			$value = (string) ( $input[ $name ] ?? '' );
			return in_array( $value, $allowed, true ) ? $value : $otherwise;
		};
		// Not absint(): it makes the category 1 out of -1, which stands for "none chosen".
		$id   = static function ( $name ) use ( $input ) {
			return max( 0, (int) ( $input[ $name ] ?? 0 ) );
		};
		$old  = $slug ? self::get( $slug ) : null;
		$tags = array();
		foreach ( explode( ',', (string) ( $input['tags'] ?? '' ) ) as $tag ) {
			$tag = preg_replace( '/\s+/u', '-', mb_strtolower( trim( sanitize_text_field( $tag ) ) ) );
			if ( '' !== $tag ) {
				$tags[] = mb_substr( $tag, 0, 50 );
			}
		}
		$novel = array(
			'id'       => $old['id'] ?? 'urn:uuid:' . wp_generate_uuid4(),
			'category' => $id( 'category' ),
			'title'    => $text( 'title', 300 ),
			'author'   => $text( 'author', 200 ),
			'summary'  => mb_substr( sanitize_textarea_field( (string) ( $input['summary'] ?? '' ) ), 0, 5000 ),
			'rating'   => $one( 'rating', self::RATINGS, '' ),
			'warnings' => array_values( array_intersect( self::WARNINGS, $list ) ),
			'status'   => $one( 'status', self::STATUSES, 'ongoing' ),
			'tags'     => array_slice( array_values( array_unique( $tags ) ), 0, 30 ),
			'language' => self::language( $text( 'language', 35 ) ),
			'cover'    => $id( 'cover' ),
			'page'     => $id( 'page' ),
			'text'     => $one( 'text', array( 'app', 'site' ), 'app' ),
			'upcoming' => ! empty( $input['upcoming'] ),
			'link'     => ! empty( $input['link'] ),
			'gone'     => ! empty( $old['gone'] ),
		);
		if ( ! get_term( $novel['category'], 'category' ) instanceof WP_Term ) {
			return new WP_Error( 'category', __( 'Choose the category your chapters are in.', 'open-serial' ) );
		}
		foreach ( self::all() as $other => $data ) {
			if ( $other !== $slug && $data['category'] === $novel['category'] ) {
				/* translators: %s: the title of a novel. */
				return new WP_Error( 'category', sprintf( __( 'This category already is the novel “%s”.', 'open-serial' ), $data['title'] ) );
			}
		}
		if ( '' === $novel['title'] || '' === $novel['author'] ) {
			return new WP_Error( 'title', __( 'A novel needs a title and an author’s name.', 'open-serial' ) );
		}
		if ( '' === $novel['rating'] ) {
			return new WP_Error( 'rating', __( 'Choose who the story is for. Many apps hide a story that doesn’t say.', 'open-serial' ) );
		}
		return $novel;
	}

	/**
	 * A language code apps understand: "en-US". Without one, the website's own language.
	 *
	 * @param string $code What somebody typed.
	 * @return string
	 */
	public static function language( $code = '' ) {
		foreach ( array( $code, get_bloginfo( 'language' ) ) as $try ) {
			// WordPress has languages like "de-DE-formal". Apps only know the first two parts.
			if ( preg_match( '/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,4})?/', $try, $m ) ) {
				return str_replace( '_', '-', $m[0] );
			}
		}
		return 'en';
	}

	/**
	 * The novels a post belongs to. A post in a sub-category belongs to the novel as well.
	 *
	 * @param int $post_id The post.
	 * @return string[] Their names in the address.
	 */
	public static function of_post( $post_id ) {
		$terms = get_the_terms( $post_id, 'category' );
		$ids   = array();
		foreach ( is_array( $terms ) ? $terms : array() as $term ) {
			$ids[] = $term->term_id;
			$ids   = array_merge( $ids, get_ancestors( $term->term_id, 'category', 'taxonomy' ) );
		}
		return self::of_categories( $ids );
	}

	/**
	 * The novels made from some categories, without those taken out of reading apps.
	 *
	 * @param int[] $ids Categories.
	 * @return string[]
	 */
	public static function of_categories( array $ids ) {
		$slugs = array();
		foreach ( self::all() as $slug => $novel ) {
			if ( empty( $novel['gone'] ) && in_array( $novel['category'], array_map( 'intval', $ids ), true ) ) {
				$slugs[] = (string) $slug;
			}
		}
		return $slugs;
	}

	/**
	 * Are addresses of the kind ?open_serial=my-novel/novel.json in use?
	 *
	 * @return bool
	 */
	public static function plain_addresses() {
		return ! get_option( 'permalink_structure' ) || get_option( self::PLAIN );
	}

	/**
	 * The address of a novel's file.
	 *
	 * Built from the setting itself, not home_url(): plugins for several languages change that one with every
	 * visitor, and this address may never change.
	 *
	 * @param string $slug The name in its address.
	 * @param string $file Which file.
	 * @return string
	 */
	public static function address( $slug, $file = 'novel.json' ) {
		global $wp_rewrite;
		$home = self::secure( untrailingslashit( get_option( 'home' ) ) );
		if ( self::plain_addresses() ) {
			return "$home/?open_serial=$slug/$file";
		}
		return "$home/{$wp_rewrite->root}open-serial/$slug/$file";
	}

	/**
	 * How one of a novel's files links to another.
	 *
	 * @param string $slug The name in its address.
	 * @param string $file Which file.
	 * @return string
	 */
	public static function link( $slug, $file ) {
		return self::plain_addresses() ? "?open_serial=$slug/$file" : $file;
	}

	/**
	 * Reading apps only open https addresses (core 1.3), except on the author's own computer.
	 *
	 * @param string $url An address on this website.
	 * @return string
	 */
	public static function secure( $url ) {
		$local = in_array( wp_parse_url( $url, PHP_URL_HOST ), array( 'localhost', '127.0.0.1' ), true );
		return $local ? $url : set_url_scheme( $url, 'https' );
	}

	/**
	 * The whole address of something on this website.
	 *
	 * @param string $link The way from the start of its host, as in "/blog/?…".
	 * @return string
	 */
	public static function on_this_site( $link ) {
		return self::secure( preg_replace( '~^(\w+://[^/]+).*$~', '$1', get_option( 'home' ) ) . $link );
	}

	/**
	 * The novel's web page: the one the author chose, or its category.
	 *
	 * @param array $novel The novel.
	 * @return string
	 */
	public static function page( array $novel ) {
		$page = ! empty( $novel['page'] ) && 'publish' === get_post_status( $novel['page'] ) ? get_permalink( $novel['page'] ) : '';
		if ( ! $page ) {
			$page = get_term_link( (int) $novel['category'], 'category' );
		}
		return is_string( $page ) ? self::secure( $page ) : self::secure( home_url( '/' ) );
	}
}
