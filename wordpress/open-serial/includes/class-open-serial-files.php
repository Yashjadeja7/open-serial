<?php
/**
 * The files reading apps ask for: novel.json, older chapters in archives, and one text for each chapter.
 *
 * They aren't written to the disk. WordPress answers for them, so a chapter comes out the moment WordPress
 * publishes its post, and never before.
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Addresses, answers, and the places on the website that lead to them.
 */
class Open_Serial_Files {

	const QUERY = 'open_serial';
	const TYPE  = 'application/vnd.openserial+json';
	const RULE  = '^open-serial/([a-z0-9-]+/[A-Za-z0-9._-]+)$';

	/** Holds something new after every change. */
	const CHANGED = 'open_serial_changed';

	/** Chapters in one archive (core §5). The novel file itself holds the newest 100 to 299. */
	const ARCHIVE = 200;

	/** A reading app that opens in the browser, for the link under a chapter. */
	const READER = 'https://serial-reader-woad.vercel.app/';

	/**
	 * Connect to WordPress.
	 */
	public static function hooks() {
		add_action( 'init', array( __CLASS__, 'add_addresses' ) );
		add_filter( 'query_vars', array( __CLASS__, 'query_vars' ) );
		add_action( 'pre_get_posts', array( __CLASS__, 'ask_for_little' ) );
		add_filter( 'redirect_canonical', array( __CLASS__, 'stay_here' ) );
		add_action( 'template_redirect', array( __CLASS__, 'let_apps_in' ), 1 );
		// After plugins that close a whole website (a login, "coming soon"): they decide first.
		add_action( 'template_redirect', array( __CLASS__, 'answer' ), 100 );
		add_action( 'wp_head', array( __CLASS__, 'head' ), 5 );
		add_filter( 'the_content', array( __CLASS__, 'link_below' ), 30 );

		add_action( 'transition_post_status', array( __CLASS__, 'post_changed' ), 10, 3 );
		add_action( 'set_object_terms', array( __CLASS__, 'forget' ) );
		add_action( 'edited_category', array( __CLASS__, 'forget' ) );
		add_action( 'delete_category', array( __CLASS__, 'forget' ) );
		add_action( 'deleted_post', array( __CLASS__, 'forget' ) );
		add_action( 'update_option_' . Open_Serial_Novels::OPTION, array( __CLASS__, 'forget' ) );
		foreach ( array( 'added_post_meta', 'updated_post_meta', 'deleted_post_meta' ) as $hook ) {
			add_action( $hook, array( __CLASS__, 'meta_changed' ), 10, 3 );
		}
		foreach ( array( 'home', 'permalink_structure', Open_Serial_Novels::PLAIN ) as $option ) {
			add_action( "update_option_$option", array( __CLASS__, 'forget' ) );
			add_action( "add_option_$option", array( __CLASS__, 'forget' ) );
		}
	}

	/**
	 * The plugin was switched on.
	 */
	public static function activate() {
		self::add_addresses();
		flush_rewrite_rules();
	}

	/**
	 * The plugin was switched off. WordPress writes its list of addresses again at the next visit, without ours.
	 * Writing it right now would keep them in, because this plugin is still running.
	 */
	public static function deactivate() {
		delete_option( 'rewrite_rules' );
	}

	/**
	 * Tell WordPress which addresses are ours.
	 */
	public static function add_addresses() {
		add_rewrite_rule( self::RULE, 'index.php?' . self::QUERY . '=$matches[1]', 'top' );
	}

	/**
	 * Let our part of an address through.
	 *
	 * @param string[] $names Names WordPress knows.
	 * @return string[]
	 */
	public static function query_vars( $names ) {
		$names[] = self::QUERY;
		$names[] = Open_Serial_Pictures::QUERY;
		return $names;
	}

	/**
	 * What an app asks for: a file, or a picture.
	 *
	 * @param WP_Query|null $query Where to look, if not in the page's own search.
	 * @return string[] The file and the picture; empty strings for a visitor of the website.
	 */
	private static function asked( $query = null ) {
		$asked = array();
		foreach ( array( self::QUERY, Open_Serial_Pictures::QUERY ) as $name ) {
			$value   = $query ? $query->get( $name ) : get_query_var( $name );
			$asked[] = is_string( $value ) ? $value : '';
		}
		return $asked;
	}

	/**
	 * WordPress looks for posts before anybody can answer. Ours need none of them.
	 *
	 * @param WP_Query $query The search.
	 */
	public static function ask_for_little( $query ) {
		if ( $query->is_main_query() && array_filter( self::asked( $query ) ) ) {
			$query->set( 'posts_per_page', 1 );
			$query->set( 'no_found_rows', true );
			$query->set( 'ignore_sticky_posts', true );
		}
	}

	/**
	 * WordPress likes to "correct" addresses it doesn't know.
	 *
	 * @param string $url Where it wants to go.
	 * @return string|false
	 */
	public static function stay_here( $url ) {
		return array_filter( self::asked() ) ? false : $url;
	}

	// ---------- answering ----------

	/**
	 * Answer a reading app.
	 */
	public static function answer() {
		list( $asked, $picture ) = self::asked();
		if ( '' === $asked . $picture ) {
			return;
		}
		$method = isset( $_SERVER['REQUEST_METHOD'] ) ? sanitize_key( wp_unslash( $_SERVER['REQUEST_METHOD'] ) ) : 'get';
		if ( 'options' === $method ) {
			header( 'Access-Control-Allow-Methods: GET, HEAD, OPTIONS' );
			self::send( 204, '' );
		}
		if ( ! in_array( $method, array( 'get', 'head' ), true ) ) {
			header( 'Allow: GET, HEAD, OPTIONS' );
			self::send( 405, "This address can only be read.\n" );
		}
		if ( '' !== $picture ) {
			self::answer_picture( $picture );
		}
		if ( ! preg_match( '~^([a-z0-9-]+)/([A-Za-z0-9._-]+)$~', $asked, $m ) ) {
			self::send( 404, "There is no such file.\n" );
		}
		list( , $slug, $file ) = $m;
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- anyone may ask.
		if ( isset( $_GET[ self::QUERY ] ) && ! Open_Serial_Novels::plain_addresses() && Open_Serial_Novels::get( $slug ) ) {
			self::common_headers();
			header( 'Cache-Control: public, max-age=60' );
			wp_safe_redirect( Open_Serial_Novels::address( $slug, $file ), 301, 'Open Serial' );
			exit;
		}
		if ( '.md' === substr( $file, -3 ) ) {
			self::answer_chapter( $slug, substr( $file, 0, -3 ) );
		}
		$found = self::file( $slug, $file );
		if ( ! $found ) {
			self::send( 404, "There is no such file.\n" );
		}
		self::send( 200, $found['body'], 'application/json', $found['changed'] );
	}

	/**
	 * Answer with a chapter. Its post is looked at again every time, so a post that is protected now is protected here.
	 *
	 * @param string $slug The novel.
	 * @param string $id   The chapter's permanent id.
	 */
	private static function answer_chapter( $slug, $id ) {
		$novel = Open_Serial_Novels::get( $slug );
		$post  = null;
		if ( $novel && empty( $novel['gone'] ) ) {
			$built = self::built( $slug );
			$post  = isset( $built['posts'][ $id ] ) ? get_post( $built['posts'][ $id ] ) : null;
		}
		if ( ! $post instanceof WP_Post || 'publish' !== $post->post_status || ! in_array( $slug, Open_Serial_Novels::of_post( $post->ID ), true ) ) {
			self::send( 404, "There is no such chapter.\n" );
		}
		if ( 'site' !== $novel['text'] ) {
			$look = Open_Serial_Chapters::look( $post, $novel );
			if ( Open_Serial_Chapters::saw( $post->ID, $look['seen'] ) ) {
				self::forget();
			}
			if ( 'free' === $look['seen']['access'] ) {
				self::send( 200, $look['text'], 'text/markdown', (int) strtotime( $post->post_modified_gmt . ' UTC' ) );
			}
		}
		self::send( 403, 'This chapter is read on the website: ' . esc_url_raw( get_permalink( $post ) ) . "\n" );
	}

	/**
	 * Answer with a picture.
	 *
	 * @param string $asked What the link says.
	 */
	private static function answer_picture( $asked ) {
		$found   = Open_Serial_Pictures::find( $asked );
		$changed = $found ? (int) filemtime( $found['file'] ) : 0;
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- it is on this computer.
		$body = $found ? Open_Serial_Pictures::clean( (string) file_get_contents( $found['file'] ) ) : null;
		if ( null === $body ) {
			self::send( 404, "There is no such picture.\n" );
		}
		self::send( 200, $body, Open_Serial_Pictures::TYPES[ $found['type'] ], $changed, DAY_IN_SECONDS );
	}

	/**
	 * Every answer needs these, also "not found": without them a browser hides the answer from the app (core 13.1.1).
	 */
	private static function common_headers() {
		foreach ( array( 'Expires', 'Pragma', 'Last-Modified', 'X-Pingback', 'Link' ) as $name ) {
			header_remove( $name );
		}
		header( 'Access-Control-Allow-Origin: *' );
		header( 'Access-Control-Expose-Headers: ETag, Last-Modified, Retry-After' );
		header( 'X-Content-Type-Options: nosniff' );
		if ( ! defined( 'DONOTCACHEPAGE' ) ) {
			define( 'DONOTCACHEPAGE', true ); // Page caches would keep the file and lose these headers.
		}
	}

	/**
	 * Send an answer and stop.
	 *
	 * @param int    $status  Such as 200 or 404.
	 * @param string $body    The file, or a sentence for people.
	 * @param string $type    What kind of file it is.
	 * @param int    $changed When it last changed.
	 * @param int    $keep    For how many seconds apps needn't ask again. One minute makes one question a minute out
	 *                        of any number of readers (core 13.1.7).
	 */
	private static function send( $status, $body, $type = 'text/plain', $changed = 0, $keep = 60 ) {
		while ( ob_get_level() ) {
			if ( ! ob_end_clean() ) {
				break;
			}
		}
		self::common_headers();
		header( "Cache-Control: public, max-age=$keep" );
		header( 'Content-Type: ' . $type . ( 0 === strpos( $type, 'image/' ) ? '' : '; charset=utf-8' ) );
		if ( 200 === $status ) {
			$tag = '"' . md5( $body ) . '"';
			header( "ETag: $tag" );
			if ( $changed ) {
				header( 'Last-Modified: ' . gmdate( 'D, d M Y H:i:s', $changed ) . ' GMT' );
			}
			if ( self::is_known( $tag, $changed ) ) {
				status_header( 304 );
				exit;
			}
		}
		status_header( $status );
		if ( ! isset( $_SERVER['REQUEST_METHOD'] ) || 'HEAD' !== $_SERVER['REQUEST_METHOD'] ) {
			echo $body; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON, Markdown, plain text or a picture, never HTML.
		}
		exit;
	}

	/**
	 * Does the app have this version already (core 12.3.1a)?
	 *
	 * @param string $tag     This version.
	 * @param int    $changed When it last changed.
	 * @return bool
	 */
	private static function is_known( $tag, $changed ) {
		if ( isset( $_SERVER['HTTP_IF_NONE_MATCH'] ) ) {
			// Web servers that compress an answer change its tag: W/"…" or "…-gzip".
			$theirs = preg_replace( '/(?:-|;)(?:gzip|br|zstd)(?=")/', '', sanitize_text_field( wp_unslash( $_SERVER['HTTP_IF_NONE_MATCH'] ) ) );
			return false !== strpos( $theirs, $tag );
		}
		if ( $changed && isset( $_SERVER['HTTP_IF_MODIFIED_SINCE'] ) ) {
			return strtotime( sanitize_text_field( wp_unslash( $_SERVER['HTTP_IF_MODIFIED_SINCE'] ) ) ) >= $changed;
		}
		return false;
	}

	// ---------- the files ----------

	/**
	 * The name a novel's files are remembered under.
	 *
	 * @param string $slug The novel.
	 * @return string
	 */
	public static function key( $slug ) {
		return 'open_serial_files_' . md5( $slug );
	}

	/**
	 * One of a novel's files, or null.
	 *
	 * @param string $slug The novel.
	 * @param string $file Which file.
	 * @return array|null body, changed.
	 */
	private static function file( $slug, $file ) {
		$built = self::built( $slug );
		if ( 'novel.json' === $file || ! in_array( $file, $built['archives'] ?? array(), true ) ) {
			return $built['files'][ $file ] ?? null;
		}
		$archive = get_transient( self::key( "$slug/$file" ) );
		return is_array( $archive ) && $archive['print'] === $built['print'] ? $archive : ( self::built( $slug, true )['files'][ $file ] ?? null );
	}

	/**
	 * All of a novel's files. They are made once an hour, or when something changed.
	 *
	 * @param string $slug  The novel.
	 * @param bool   $again Make them now, whatever is remembered.
	 * @return array files, archives (their names; each is remembered by itself), posts (the post of each chapter), print.
	 */
	private static function built( $slug, $again = false ) {
		$novel = Open_Serial_Novels::get( $slug );
		if ( ! $novel ) {
			return array();
		}
		// What was made before the last change doesn't count, not even if it was being made while something changed.
		$state = OPEN_SERIAL_VERSION . ' ' . get_option( self::CHANGED, '' );
		$built = get_transient( self::key( $slug ) );
		if ( ! $again && is_array( $built ) && ( $built['state'] ?? '' ) === $state ) {
			return $built;
		}
		$list    = empty( $novel['gone'] ) ? Open_Serial_Chapters::entries( $slug, $novel ) : array(
			'entries'  => array(),
			'upcoming' => array(),
			'posts'    => array(),
			'done'     => true,
		);
		$entries = $list['entries'];
		$before  = get_option( self::key( $slug ), array() );
		$files   = array();
		$dates   = array();
		$keep    = static function ( $name, array $data ) use ( &$files, &$dates, $before ) {
			// "updated" says when anything in the file last changed, so it only moves when something did.
			$print = md5( wp_json_encode( $data ) );
			$same  = isset( $before[ $name ] ) && $before[ $name ]['print'] === $print;
			$date  = $same ? $before[ $name ]['date'] : time();
			if ( 'novel.json' === $name ) {
				$data['updated'] = gmdate( 'Y-m-d\TH:i:s\Z', $date );
			}
			$dates[ $name ] = compact( 'print', 'date' );
			$files[ $name ] = array(
				'body'    => wp_json_encode( $data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . "\n",
				'changed' => $date,
			);
		};

		// Long novels (core §5): what is older goes into archives, so news stays small.
		$total    = count( $entries );
		$archives = array();
		$parts    = max( 0, intdiv( $total - 100, self::ARCHIVE ) );
		for ( $n = 1; $n <= $parts; $n++ ) {
			$part    = array_splice( $entries, 0, self::ARCHIVE );
			$numbers = array_column( $part, 'number' );
			if ( ! $numbers ) {
				$entries = array_merge( $part, $entries );
				break;
			}
			$name = sprintf( 'archive-%03d.json', $n );
			$keep(
				$name,
				array(
					'spec'    => '1.0',
					'kind'    => 'archive',
					'novel'   => Open_Serial_Novels::address( $slug ),
					'entries' => $part,
				)
			);
			$archives[] = array(
				'url'     => Open_Serial_Novels::link( $slug, $name ),
				'from'    => min( $numbers ),
				'to'      => max( $numbers ),
				'count'   => count( $part ),
				'updated' => gmdate( 'Y-m-d\TH:i:s\Z', $files[ $name ]['changed'] ),
				'hash'    => 'sha256-' . base64_encode( hash( 'sha256', $files[ $name ]['body'], true ) ), // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
			);
		}
		$data = self::about( $slug, $novel );
		if ( $list['upcoming'] ) {
			$data['upcoming'] = $list['upcoming'];
		}
		if ( $archives ) {
			$data['total_entries']  = $total;
			$data['total_chapters'] = count(
				array_filter(
					$list['entries'],
					static function ( $e ) {
						return isset( $e['number'] );
					}
				)
			);
			$data['archives']       = $archives;
		}
		$data['entries'] = $entries;
		$keep( 'novel.json', $data );

		if ( $dates !== $before ) {
			update_option( self::key( $slug ), $dates, false );
		}
		$print = md5( wp_json_encode( $dates ) );
		$names = array_values( array_diff( array_keys( $files ), array( 'novel.json' ) ) );
		foreach ( $names as $name ) {
			set_transient( self::key( "$slug/$name" ), $files[ $name ] + array( 'print' => $print ), DAY_IN_SECONDS );
		}
		$built = array(
			'state'    => $state,
			'print'    => $print,
			'archives' => $names,
			'files'    => array( 'novel.json' => $files['novel.json'] ),
			'posts'    => $list['posts'],
		);
		// Not every post was looked at yet: go on with the next visit.
		set_transient( self::key( $slug ), $built, $list['done'] ? HOUR_IN_SECONDS : 1 );
		return array( 'files' => $files ) + $built;
	}

	/**
	 * Everything the novel file says besides its chapters (core 2.1).
	 *
	 * @param string $slug  The novel.
	 * @param array  $novel What the author decided.
	 * @return array
	 */
	private static function about( $slug, array $novel ) {
		$data = array(
			'spec'    => '1.0',
			'kind'    => 'novel',
			'id'      => $novel['id'],
			'self'    => Open_Serial_Novels::address( $slug ),
			'title'   => $novel['title'],
			'authors' => array( array( 'name' => $novel['author'] ) ),
		);
		if ( ! empty( $novel['gone'] ) ) {
			return $data + array( 'gone' => true ); // core 13.3.
		}
		$data['page']     = Open_Serial_Novels::page( $novel );
		$data['language'] = $novel['language'];
		if ( '' !== $novel['summary'] ) {
			$data['summary'] = $novel['summary'];
		}
		$cover = $novel['cover'] ? wp_get_attachment_image_src( $novel['cover'], 'full' ) : false;
		if ( $cover && max( $cover[1], $cover[2] ) > 4096 ) {
			$cover = wp_get_attachment_image_src( $novel['cover'], 'large' ); // Apps may refuse bigger ones (core 13.1.3).
		}
		$link = $cover ? Open_Serial_Pictures::link( $cover[0] ) : false;
		if ( false !== $link ) {
			$alt               = trim( (string) get_post_meta( $novel['cover'], '_wp_attachment_image_alt', true ) );
			$data['cover']     = null === $link ? Open_Serial_Novels::secure( $cover[0] ) : Open_Serial_Novels::on_this_site( $link );
			$data['cover_alt'] = '' !== $alt ? mb_substr( $alt, 0, 1000 ) : sprintf(
				/* translators: %s: the title of a novel. */
				__( 'The cover of “%s”', 'open-serial' ),
				$novel['title']
			);
		}
		$data['status'] = $novel['status'];
		$data['rating'] = $novel['rating'];
		foreach ( array( 'tags', 'warnings' ) as $list ) {
			if ( $novel[ $list ] ) {
				$data[ $list ] = $novel[ $list ];
			}
		}
		/**
		 * Filters what the novel file says about the novel, without its chapters. For fields this plugin has no
		 * setting for: https://yashjadeja7.github.io/open-serial/spec/core/
		 *
		 * @param array  $data The fields.
		 * @param string $slug The name in the novel's address.
		 */
		return (array) apply_filters( 'open_serial_novel', $data, $slug );
	}

	// ---------- when something changes ----------

	/**
	 * Make the files again at the next visit.
	 */
	public static function forget() {
		update_option( self::CHANGED, uniqid() );
	}

	/**
	 * A post was published, edited, hidden or put back.
	 *
	 * @param string  $now    Its new state.
	 * @param string  $before Its old state.
	 * @param WP_Post $post   The post.
	 */
	public static function post_changed( $now, $before, $post ) {
		$public = array( 'publish', 'future' );
		if ( in_array( $post->post_type, Open_Serial_Chapters::post_types(), true ) && ( in_array( $now, $public, true ) || in_array( $before, $public, true ) ) ) {
			self::forget();
		}
	}

	/**
	 * The author chose something for one chapter.
	 *
	 * @param int    $meta_id Not used.
	 * @param int    $post_id Not used.
	 * @param string $key     What was changed.
	 */
	public static function meta_changed( $meta_id, $post_id, $key ) {
		if ( in_array( $key, array( Open_Serial_Chapters::TYPE, Open_Serial_Chapters::NUMBER ), true ) ) {
			self::forget();
		}
	}

	// ---------- on the website ----------

	/**
	 * The novels the page being shown is about.
	 *
	 * @return string[] Their names in the address.
	 */
	private static function here() {
		$all = array_filter(
			Open_Serial_Novels::all(),
			static function ( $novel ) {
				return empty( $novel['gone'] );
			}
		);
		if ( ! $all || is_feed() ) {
			return array();
		}
		if ( is_category() ) {
			$id = get_queried_object_id();
			return Open_Serial_Novels::of_categories( array_merge( array( $id ), get_ancestors( $id, 'category', 'taxonomy' ) ) );
		}
		$slugs = is_singular( Open_Serial_Chapters::post_types() ) ? Open_Serial_Novels::of_post( get_queried_object_id() ) : array();
		if ( is_page() ) {
			foreach ( $all as $slug => $novel ) {
				if ( is_page( $novel['page'] ? $novel['page'] : -1 ) ) {
					$slugs[] = (string) $slug;
				}
			}
		}
		if ( ! $slugs && is_front_page() ) {
			$slugs = array_map( 'strval', array_slice( array_keys( $all ), 0, 10 ) );
		}
		return $slugs;
	}

	/**
	 * People paste the address of the page they know. An app in a browser may only read that page if the website says
	 * so. It gets the page as a stranger sees it: browsers don't send a visitor's login along with this permission.
	 */
	public static function let_apps_in() {
		if ( ! headers_sent() && self::here() ) {
			header( 'Access-Control-Allow-Origin: *' );
		}
	}

	/**
	 * Tell apps where the novel is (core 12.1).
	 */
	public static function head() {
		foreach ( self::here() as $slug ) {
			printf(
				'<link rel="alternate" type="%s" href="%s" title="%s">' . "\n",
				esc_attr( self::TYPE ),
				esc_url( Open_Serial_Novels::address( $slug ) ),
				esc_attr( Open_Serial_Novels::get( $slug )['title'] )
			);
		}
	}

	/**
	 * A link that opens a novel in a reading app.
	 *
	 * @param string $slug    The novel.
	 * @param string $chapter A chapter's permanent id, to open that one.
	 * @return string
	 */
	public static function reader_link( $slug, $chapter = '' ) {
		$address = Open_Serial_Novels::address( $slug ) . ( '' !== $chapter ? "#entry=$chapter" : '' );
		/**
		 * Filters the link that opens a novel in a reading app, for authors who like another app better.
		 *
		 * @param string $link    The link.
		 * @param string $address The novel's address.
		 */
		return (string) apply_filters( 'open_serial_reader_link', self::READER . '#/open?link=' . rawurlencode( $address ), $address );
	}

	/**
	 * If the author wants it: "Read this story in an app" below each chapter.
	 *
	 * @param string $content The post.
	 * @return string
	 */
	public static function link_below( $content ) {
		if ( ! is_singular( Open_Serial_Chapters::post_types() ) || ! in_the_loop() || ! is_main_query() ) {
			return $content;
		}
		foreach ( Open_Serial_Novels::of_post( get_the_ID() ) as $slug ) {
			if ( empty( Open_Serial_Novels::get( $slug )['link'] ) ) {
				continue;
			}
			$known    = get_post_meta( get_the_ID(), Open_Serial_Chapters::META, true );
			$is_free  = 'free' === ( $known['seen']['access'] ?? '' );
			$content .= sprintf(
				'<p class="open-serial-link"><a href="%s">%s</a></p>',
				esc_url( self::reader_link( $slug, $is_free ? (string) $known['id'] : '' ) ),
				esc_html__( 'Read this story in an app', 'open-serial' )
			);
			break;
		}
		return $content;
	}
}
