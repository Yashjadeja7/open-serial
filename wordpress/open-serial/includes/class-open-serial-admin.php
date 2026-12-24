<?php
/**
 * The dashboard: Posts → Reading apps, a box beside each post, and a column in the list of posts.
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Everything the author sees.
 */
class Open_Serial_Admin {

	const PAGE    = 'open-serial';
	const CHECKER = 'https://yashjadeja7.github.io/open-serial/check/';

	/**
	 * Connect to WordPress.
	 */
	public static function hooks() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'repair_addresses' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'scripts' ) );
		add_action( 'admin_post_open_serial_save', array( __CLASS__, 'save_novel' ) );
		add_action( 'admin_post_open_serial_do', array( __CLASS__, 'do_something' ) );
		add_action( 'add_meta_boxes', array( __CLASS__, 'add_box' ) );
		add_action( 'save_post', array( __CLASS__, 'save_box' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( OPEN_SERIAL_FILE ), array( __CLASS__, 'plugin_links' ) );
		foreach ( Open_Serial_Chapters::post_types() as $type ) {
			add_filter( "manage_{$type}_posts_columns", array( __CLASS__, 'columns' ) );
			add_action( "manage_{$type}_posts_custom_column", array( __CLASS__, 'column' ), 10, 2 );
		}
	}

	/**
	 * The page's place in the menu.
	 */
	public static function menu() {
		add_posts_page( __( 'Reading apps', 'open-serial' ), __( 'Reading apps', 'open-serial' ), 'manage_options', self::PAGE, array( __CLASS__, 'page' ) );
	}

	/**
	 * A way to the page from the list of plugins.
	 *
	 * @param string[] $links The links that are there.
	 * @return string[]
	 */
	public static function plugin_links( $links ) {
		array_unshift( $links, sprintf( '<a href="%s">%s</a>', esc_url( self::url() ), esc_html__( 'Settings', 'open-serial' ) ) );
		return $links;
	}

	/**
	 * Other plugins sometimes make WordPress forget our addresses.
	 */
	public static function repair_addresses() {
		$rules = get_option( 'rewrite_rules' );
		if ( Open_Serial_Novels::all() && is_array( $rules ) && ! isset( $rules[ Open_Serial_Files::RULE ] ) ) {
			flush_rewrite_rules( false );
		}
	}

	/**
	 * The page's address.
	 *
	 * @param array $more What to add to it.
	 * @return string
	 */
	private static function url( array $more = array() ) {
		return add_query_arg( array( 'page' => self::PAGE ) + $more, admin_url( 'edit.php' ) );
	}

	/**
	 * Load the page's script and style.
	 *
	 * @param string $screen Which page this is.
	 */
	public static function scripts( $screen ) {
		if ( 'posts_page_' . self::PAGE !== $screen ) {
			return;
		}
		wp_enqueue_media();
		wp_enqueue_style( 'open-serial', plugins_url( 'assets/admin.css', OPEN_SERIAL_FILE ), array(), OPEN_SERIAL_VERSION );
		wp_enqueue_script( 'open-serial', plugins_url( 'assets/admin.js', OPEN_SERIAL_FILE ), array( 'wp-i18n' ), OPEN_SERIAL_VERSION, true );
		wp_set_script_translations( 'open-serial', 'open-serial' );
	}

	// ---------- the page ----------

	/**
	 * Posts → Reading apps.
	 */
	public static function page() {
		$novels = Open_Serial_Novels::all();
		$draft  = self::draft();
		echo '<div class="wrap open-serial">';
		echo '<h1>' . esc_html__( 'Reading apps', 'open-serial' ) . '</h1>';
		self::messages( $draft );
		if ( ! $novels ) {
			echo '<p class="open-serial-lead">' . esc_html__( 'Choose the category your chapters are in. Its posts become a novel that people can follow in any reading app that uses Open Serial. Your website looks the same as before, and new posts arrive in the apps by themselves.', 'open-serial' ) . '</p>';
			self::form( '', $draft && '' === $draft['slug'] ? $draft['input'] : array() );
		} else {
			foreach ( $novels as $slug => $novel ) {
				self::novel( (string) $slug, $novel, $draft && $draft['slug'] === (string) $slug ? $draft['input'] : null );
			}
			$open = $draft && '' === $draft['slug'];
			echo '<details class="open-serial-new"' . ( $open ? ' open' : '' ) . '><summary>' . esc_html__( 'Add another novel', 'open-serial' ) . '</summary>';
			self::form( '', $open ? $draft['input'] : array() );
			echo '</details>';
		}
		echo '</div>';
	}

	/**
	 * What the author typed when something was missing, so nobody has to type it again.
	 *
	 * @return array|null slug, input, error.
	 */
	private static function draft() {
		$key   = 'open_serial_draft_' . get_current_user_id();
		$draft = get_transient( $key );
		delete_transient( $key );
		return is_array( $draft ) ? $draft : null;
	}

	/**
	 * What just happened.
	 *
	 * @param array|null $draft See draft().
	 */
	private static function messages( $draft ) {
		$done = array(
			'new'    => __( 'Your novel can be read in reading apps now.', 'open-serial' ),
			'saved'  => __( 'Saved. Apps see it within a minute or two.', 'open-serial' ),
			'gone'   => __( 'Taken out of reading apps. Your posts are still on your website.', 'open-serial' ),
			'back'   => __( 'Back in reading apps, at the same address as before.', 'open-serial' ),
			'delete' => __( 'Deleted. Your posts are still on your website.', 'open-serial' ),
			'plain'  => __( 'Your novels have a new kind of address now.', 'open-serial' ),
		);
		if ( $draft ) {
			printf( '<div class="notice notice-error" role="alert"><p>%s</p></div>', esc_html( $draft['error'] ) );
			return;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only chooses a sentence.
		$what = isset( $_GET['done'] ) ? sanitize_key( $_GET['done'] ) : '';
		if ( isset( $done[ $what ] ) ) {
			printf( '<div class="notice notice-success is-dismissible" role="status"><p>%s</p></div>', esc_html( $done[ $what ] ) );
		}
	}

	/**
	 * One novel: is it working, its address, and its settings.
	 *
	 * @param string     $slug  The name in its address.
	 * @param array      $novel What the author decided.
	 * @param array|null $input What the author typed, if something was missing.
	 */
	private static function novel( $slug, array $novel, $input ) {
		$address = Open_Serial_Novels::address( $slug );
		echo '<section class="open-serial-novel">';
		echo '<h2>' . esc_html( $novel['title'] ) . '</h2>';
		if ( ! empty( $novel['gone'] ) ) {
			echo '<p>' . esc_html__( 'You took this novel out of reading apps. They tell its followers that it is gone.', 'open-serial' ) . '</p>';
			self::button( 'back', $slug, __( 'Put it back', 'open-serial' ), 'button-primary' );
			self::button( 'delete', $slug, __( 'Delete its settings', 'open-serial' ), '', __( 'If you delete these settings, this novel can never come back at the same address, and its followers lose it. Your posts stay. Delete them?', 'open-serial' ) );
			echo '</section>';
			return;
		}
		printf(
			'<div class="open-serial-state" data-address="%1$s" data-text="%2$s" data-posts="%3$s" aria-live="polite"><p>%4$s</p></div>',
			esc_url( $address ),
			esc_attr( $novel['text'] ),
			esc_url( admin_url( 'edit.php?cat=' . (int) $novel['category'] ) ),
			esc_html__( 'Checking whether apps can open it…', 'open-serial' )
		);
		if ( ! Open_Serial_Novels::plain_addresses() ) {
			echo '<div class="open-serial-other-address" hidden>';
			self::button( 'plain', $slug, __( 'Use another kind of address', 'open-serial' ), 'button-primary' );
			echo '</div>';
		}
		printf(
			'<p class="open-serial-address"><label for="address-%1$s">%2$s</label> <input type="text" readonly class="code" id="address-%1$s" value="%3$s"> <button type="button" class="button" data-copy="address-%1$s">%4$s</button></p>',
			esc_attr( $slug ),
			esc_html__( 'Its address, for readers and lists:', 'open-serial' ),
			esc_url( $address ),
			esc_html__( 'Copy', 'open-serial' )
		);
		printf(
			'<p><a class="button" href="%1$s" target="_blank" rel="noopener">%2$s</a> <a class="button" href="%3$s" target="_blank" rel="noopener">%4$s</a></p>',
			esc_url( Open_Serial_Files::reader_link( $slug ) ),
			esc_html__( 'Open it in Serial Reader', 'open-serial' ),
			esc_url( self::CHECKER . '#' . rawurlencode( $address ) ),
			esc_html__( 'Check every detail', 'open-serial' )
		);
		echo '<details' . ( null !== $input ? ' open' : '' ) . '><summary>' . esc_html__( 'Title, rating and settings', 'open-serial' ) . '</summary>';
		self::form( $slug, $input ?? array( 'tags' => implode( ', ', $novel['tags'] ) ) + $novel );
		self::button( 'gone', $slug, __( 'Take it out of reading apps', 'open-serial' ), 'button-link-delete', __( 'Apps will tell this novel’s followers that it is gone. Your posts stay on your website, and you can put the novel back later. Take it out?', 'open-serial' ) );
		echo '</details></section>';
	}

	/**
	 * A button that does one thing.
	 *
	 * @param string $what  See do_something().
	 * @param string $slug  The novel.
	 * @param string $label What is on it.
	 * @param string $style The button's class.
	 * @param string $sure  A question to ask first.
	 */
	private static function button( $what, $slug, $label, $style = '', $sure = '' ) {
		printf( '<form class="open-serial-do" method="post" action="%s"%s>', esc_url( admin_url( 'admin-post.php' ) ), $sure ? ' data-sure="' . esc_attr( $sure ) . '"' : '' );
		wp_nonce_field( 'open_serial_do' );
		printf(
			'<input type="hidden" name="action" value="open_serial_do"><input type="hidden" name="slug" value="%s"><button class="button %s" name="what" value="%s">%s</button></form>',
			esc_attr( $slug ),
			esc_attr( $style ),
			esc_attr( $what ),
			esc_html( $label )
		);
	}

	/**
	 * The words for each rating, warning and state.
	 *
	 * @return array[]
	 */
	private static function words() {
		return array(
			'rating'   => array(
				'all'    => __( 'Everyone', 'open-serial' ),
				'teen'   => __( 'Teens (13 and up)', 'open-serial' ),
				'mature' => __( 'Mature (16 and up)', 'open-serial' ),
				'adult'  => __( 'Adults only (18 and up)', 'open-serial' ),
			),
			'status'   => array(
				'ongoing'   => __( 'New chapters are coming', 'open-serial' ),
				'completed' => __( 'Finished', 'open-serial' ),
				'hiatus'    => __( 'On a break', 'open-serial' ),
			),
			'warnings' => array(
				'violence'       => __( 'Violence', 'open-serial' ),
				'gore'           => __( 'Gore', 'open-serial' ),
				'death'          => __( 'Death', 'open-serial' ),
				'peril'          => __( 'Peril', 'open-serial' ),
				'abuse'          => __( 'Abuse', 'open-serial' ),
				'self-harm'      => __( 'Self-harm', 'open-serial' ),
				'suicide'        => __( 'Suicide', 'open-serial' ),
				'sexual-content' => __( 'Sexual content', 'open-serial' ),
				'drugs'          => __( 'Drugs', 'open-serial' ),
				'language'       => __( 'Strong language', 'open-serial' ),
				'discrimination' => __( 'Discrimination', 'open-serial' ),
			),
		);
	}

	/**
	 * The settings of a novel.
	 *
	 * @param string $slug  The novel, or an empty string for a new one.
	 * @param array  $value What is filled in.
	 */
	private static function form( $slug, array $value ) {
		$new    = '' === $slug;
		$words  = self::words();
		$value += array(
			'category' => $new ? self::likely_category() : 0,
			'title'    => '',
			'author'   => $new ? wp_get_current_user()->display_name : '',
			'summary'  => '',
			'rating'   => '',
			'warnings' => array(),
			'status'   => 'ongoing',
			'tags'     => '',
			'language' => Open_Serial_Novels::language(),
			'cover'    => 0,
			'page'     => 0,
			'text'     => 'app',
			'upcoming' => $new && ! isset( $value['title'] ),
			'link'     => false,
		);
		$id     = 'open-serial-' . ( $new ? 'new' : $slug ) . '-';
		$row    = static function ( $name, $label, $field, $help = '', $group = false ) use ( $id ) {
			// A group of choices has no single field its name could belong to.
			$label = $group ? sprintf( '<span id="%s">%s</span>', esc_attr( $id . $name ), esc_html( $label ) ) : sprintf( '<label for="%s">%s</label>', esc_attr( $id . $name ), esc_html( $label ) );
			$field = $group ? sprintf( '<div role="group" aria-labelledby="%s">%s</div>', esc_attr( $id . $name ), $field ) : $field;
			$help  = $help ? '<p class="description">' . esc_html( $help ) . '</p>' : '';
			// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- every part is escaped where it is made.
			echo "<tr><th scope=\"row\">$label</th><td>$field$help</td></tr>";
		};
		$input  = static function ( $name, $more = 'class="regular-text"' ) use ( $id, $value ) {
			return sprintf( '<input type="text" id="%s" name="%s" value="%s" %s>', esc_attr( $id . $name ), esc_attr( $name ), esc_attr( $value[ $name ] ), $more );
		};
		$choice = static function ( $type, $name, $key, $label, $checked, $more = '' ) {
			return sprintf( '<label class="open-serial-choice"><input type="%s" name="%s" value="%s"%s%s> %s</label>', esc_attr( $type ), esc_attr( $name ), esc_attr( $key ), $checked ? ' checked' : '', $more, esc_html( $label ) );
		};

		printf( '<form method="post" action="%s">', esc_url( admin_url( 'admin-post.php' ) ) );
		wp_nonce_field( 'open_serial_save' );
		printf( '<input type="hidden" name="action" value="open_serial_save"><input type="hidden" name="slug" value="%s">', esc_attr( $slug ) );
		echo '<table class="form-table" role="presentation">';
		$row(
			'category',
			__( 'Category', 'open-serial' ),
			wp_dropdown_categories(
				array(
					'echo'             => 0,
					'id'               => $id . 'category',
					'name'             => 'category',
					'selected'         => (int) $value['category'],
					'hierarchical'     => true,
					'show_count'       => true,
					'hide_empty'       => false,
					'orderby'          => 'name',
					'show_option_none' => __( 'Choose a category', 'open-serial' ),
				)
			),
			__( 'Every post in it is a chapter, in the order they came out. Beside each post you can say if it is a side story, an announcement, or not for apps.', 'open-serial' )
		);
		$row( 'title', __( 'Title of the novel', 'open-serial' ), $input( 'title', 'class="regular-text" required maxlength="300"' ) );
		$row( 'author', __( 'Author', 'open-serial' ), $input( 'author', 'class="regular-text" required maxlength="200"' ), __( 'The name readers see. A pen name is fine.', 'open-serial' ) );
		$row( 'summary', __( 'What it is about', 'open-serial' ), sprintf( '<textarea id="%s" name="summary" rows="4" class="large-text" maxlength="5000">%s</textarea>', esc_attr( $id . 'summary' ), esc_textarea( $value['summary'] ) ), __( 'Two sentences that make someone want to read it.', 'open-serial' ) );
		$ratings = '';
		foreach ( $words['rating'] as $key => $label ) {
			$ratings .= $choice( 'radio', 'rating', $key, $label, $value['rating'] === $key, ' required' );
		}
		$row( 'rating', __( 'Who it is for', 'open-serial' ), $ratings, __( 'Many apps hide a story that doesn’t say.', 'open-serial' ), true );
		$row(
			'text',
			__( 'Where people read', 'open-serial' ),
			$choice( 'radio', 'text', 'app', __( 'In their reading app', 'open-serial' ), 'site' !== $value['text'] )
				. $choice( 'radio', 'text', 'site', __( 'On my website. Apps show the list of chapters and open my page', 'open-serial' ), 'site' === $value['text'] ),
			__( 'Posts with a password, and posts a membership plugin closes to visitors, always stay on your website.', 'open-serial' ),
			true
		);
		echo '</table>';

		echo '<details class="open-serial-more"><summary>' . esc_html__( 'Cover, genres and more', 'open-serial' ) . '</summary><table class="form-table" role="presentation">';
		$cover = $value['cover'] ? wp_get_attachment_image_url( (int) $value['cover'], 'medium' ) : '';
		$row(
			'cover',
			__( 'Cover', 'open-serial' ),
			sprintf(
				'<span class="open-serial-cover"><img%s alt=""%s><input type="hidden" name="cover" value="%d"><button type="button" class="button" id="%s" data-choose>%s</button> <button type="button" class="button" data-remove%s>%s</button></span>',
				$cover ? ' src="' . esc_url( $cover ) . '"' : '',
				$cover ? '' : ' hidden',
				(int) $value['cover'],
				esc_attr( $id . 'cover' ),
				esc_html__( 'Choose a picture', 'open-serial' ),
				$cover ? '' : ' hidden',
				esc_html__( 'Remove', 'open-serial' )
			),
			__( 'An upright picture, about 800 by 1200 pixels.', 'open-serial' )
		);
		$row( 'tags', __( 'Genres', 'open-serial' ), $input( 'tags' ), __( 'With commas between them: fantasy, slow burn, found family', 'open-serial' ) );
		$boxes = '';
		foreach ( $words['warnings'] as $key => $label ) {
			$boxes .= $choice( 'checkbox', 'warnings[]', $key, $label, in_array( $key, (array) $value['warnings'], true ) );
		}
		$row( 'warnings', __( 'It contains', 'open-serial' ), '<div class="open-serial-columns">' . $boxes . '</div>', '', true );
		$options = '';
		foreach ( $words['status'] as $key => $label ) {
			$options .= sprintf( '<option value="%s"%s>%s</option>', esc_attr( $key ), selected( $value['status'], $key, false ), esc_html( $label ) );
		}
		$row( 'status', __( 'Is it finished?', 'open-serial' ), sprintf( '<select id="%s" name="status">%s</select>', esc_attr( $id . 'status' ), $options ) );
		$row( 'language', __( 'Language', 'open-serial' ), $input( 'language', 'size="8" maxlength="35"' ), __( 'A code such as en, pt-BR or ja.', 'open-serial' ) );
		$pages = wp_dropdown_pages(
			array(
				'echo'              => 0,
				'id'                => esc_attr( $id . 'page' ),
				'name'              => 'page',
				'selected'          => (int) $value['page'],
				'show_option_none'  => esc_html__( 'The page of its category', 'open-serial' ),
				'option_none_value' => 0,
			)
		);
		$row(
			'page',
			__( 'Its page', 'open-serial' ),
			$pages ? $pages : esc_html__( 'The page of its category', 'open-serial' ), // A website without any pages.
			__( 'Where people land who want to know more. Readers can also paste its address into an app.', 'open-serial' )
		);
		$row( 'upcoming', __( 'Planned posts', 'open-serial' ), $choice( 'checkbox', 'upcoming', '1', __( 'Tell readers the day of the next chapter', 'open-serial' ), ! empty( $value['upcoming'] ) ), __( 'Only the day and time. Never the title, never the text.', 'open-serial' ), true );
		$row( 'link', __( 'On your website', 'open-serial' ), $choice( 'checkbox', 'link', '1', __( 'Add a link below each chapter: “Read this story in an app”', 'open-serial' ), ! empty( $value['link'] ) ), __( 'It opens Serial Reader, a free reading app, in the browser.', 'open-serial' ), true );
		echo '</table></details>';
		submit_button( $new ? __( 'Publish to reading apps', 'open-serial' ) : __( 'Save', 'open-serial' ) );
		echo '</form>';
	}

	/**
	 * The category with the most posts that isn't a novel yet: most often the right one.
	 *
	 * @return int
	 */
	private static function likely_category() {
		$used  = array_column( Open_Serial_Novels::all(), 'category' );
		$terms = get_terms(
			array(
				'taxonomy' => 'category',
				'orderby'  => 'count',
				'order'    => 'DESC',
				'number'   => 1,
				'exclude'  => array_merge( $used, array( (int) get_option( 'default_category' ) ) ), // phpcs:ignore WordPressVIPMinimum.Performance.WPQueryParams.PostNotIn_exclude
			)
		);
		return is_array( $terms ) && $terms ? $terms[0]->term_id : 0;
	}

	// ---------- what the buttons do ----------

	/**
	 * "Publish to reading apps" and "Save".
	 */
	public static function save_novel() {
		check_admin_referer( 'open_serial_save' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Only an administrator can change this.', 'open-serial' ) );
		}
		$input = wp_unslash( $_POST );
		$slug  = isset( $input['slug'] ) ? sanitize_key( $input['slug'] ) : '';
		$slug  = Open_Serial_Novels::get( $slug ) ? $slug : '';
		$novel = Open_Serial_Novels::from_form( $input, $slug );
		if ( is_wp_error( $novel ) ) {
			$typed = array_map(
				static function ( $v ) {
					return is_array( $v ) ? array_map( 'sanitize_text_field', $v ) : sanitize_textarea_field( $v );
				},
				array_intersect_key( $input, array_flip( array( 'category', 'title', 'author', 'summary', 'rating', 'warnings', 'status', 'tags', 'language', 'cover', 'page', 'text', 'upcoming', 'link' ) ) )
			);
			set_transient(
				'open_serial_draft_' . get_current_user_id(),
				array(
					'slug'  => $slug,
					'input' => $typed,
					'error' => $novel->get_error_message(),
				),
				HOUR_IN_SECONDS
			);
			self::go();
		}
		$new = '' === $slug;
		if ( $new ) {
			$slug = Open_Serial_Novels::new_slug( $novel['title'], $novel['category'] );
			flush_rewrite_rules( false );
		}
		Open_Serial_Novels::save( $slug, $novel );
		self::go( $new ? 'new' : 'saved' );
	}

	/**
	 * The buttons that do one thing.
	 */
	public static function do_something() {
		check_admin_referer( 'open_serial_do' );
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Only an administrator can change this.', 'open-serial' ) );
		}
		$slug  = isset( $_POST['slug'] ) ? sanitize_key( $_POST['slug'] ) : '';
		$what  = isset( $_POST['what'] ) ? sanitize_key( $_POST['what'] ) : '';
		$novel = Open_Serial_Novels::get( $slug );
		if ( ! $novel ) {
			self::go();
		}
		if ( 'gone' === $what || 'back' === $what ) {
			$novel['gone'] = 'gone' === $what;
			Open_Serial_Novels::save( $slug, $novel );
		} elseif ( 'delete' === $what ) {
			Open_Serial_Novels::delete( $slug );
		} elseif ( 'plain' === $what ) {
			update_option( Open_Serial_Novels::PLAIN, 1 );
		}
		self::go( $what );
	}

	/**
	 * Back to the page.
	 *
	 * @param string $done What to say there.
	 */
	private static function go( $done = '' ) {
		wp_safe_redirect( self::url( $done ? array( 'done' => $done ) : array() ) );
		exit;
	}

	// ---------- beside a post, and in the list of posts ----------

	/**
	 * Show the box beside a post.
	 */
	public static function add_box() {
		if ( Open_Serial_Novels::all() ) {
			add_meta_box( 'open-serial', __( 'Reading apps', 'open-serial' ), array( __CLASS__, 'box' ), Open_Serial_Chapters::post_types(), 'side' );
		}
	}

	/**
	 * What kinds of chapters there are.
	 *
	 * @return string[]
	 */
	private static function types() {
		return array(
			''       => __( 'A chapter', 'open-serial' ),
			'extra'  => __( 'A side story', 'open-serial' ),
			'notice' => __( 'An announcement', 'open-serial' ),
			'skip'   => __( 'Not for apps', 'open-serial' ),
		);
	}

	/**
	 * The box beside a post.
	 *
	 * @param WP_Post $post The post.
	 */
	public static function box( $post ) {
		wp_nonce_field( 'open_serial_box', 'open_serial_box' );
		$type   = (string) get_post_meta( $post->ID, Open_Serial_Chapters::TYPE, true );
		$number = (string) get_post_meta( $post->ID, Open_Serial_Chapters::NUMBER, true );
		$known  = get_post_meta( $post->ID, Open_Serial_Chapters::META, true );
		$given  = is_array( $known ) && ! empty( $known['numbers'] ) ? (string) reset( $known['numbers'] ) : '';
		echo '<p><label for="open-serial-type">' . esc_html__( 'If this post is in the category of a novel, it is:', 'open-serial' ) . '</label><br><select id="open-serial-type" name="open_serial_type">';
		foreach ( self::types() as $key => $label ) {
			printf( '<option value="%s"%s>%s</option>', esc_attr( $key ), selected( $type, $key, false ), esc_html( $label ) );
		}
		echo '</select></p>';
		printf(
			'<p><label for="open-serial-number">%s</label><br><input type="text" inputmode="decimal" class="small-text" id="open-serial-number" name="open_serial_number" value="%s" placeholder="%s"></p><p class="description">%s</p>',
			esc_html__( 'Chapter number', 'open-serial' ),
			esc_attr( $number ),
			esc_attr( $given ),
			esc_html__( 'Leave it empty to let it count by itself. A chapter that goes between 3 and 4 is 3.5.', 'open-serial' )
		);
	}

	/**
	 * Keep what was chosen in the box.
	 *
	 * @param int $post_id The post.
	 */
	public static function save_box( $post_id ) {
		if ( ! isset( $_POST['open_serial_box'] ) || ! wp_verify_nonce( sanitize_key( $_POST['open_serial_box'] ), 'open_serial_box' ) ) {
			return;
		}
		if ( wp_is_post_autosave( $post_id ) || wp_is_post_revision( $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
			return;
		}
		$type   = isset( $_POST['open_serial_type'] ) ? sanitize_key( $_POST['open_serial_type'] ) : '';
		$number = isset( $_POST['open_serial_number'] ) ? str_replace( ',', '.', sanitize_text_field( wp_unslash( $_POST['open_serial_number'] ) ) ) : '';
		$keep   = array(
			Open_Serial_Chapters::TYPE   => isset( self::types()[ $type ] ) ? $type : '',
			Open_Serial_Chapters::NUMBER => preg_match( '/^\d{1,5}(\.\d{1,4})?$/', $number ) ? $number : '',
		);
		foreach ( $keep as $key => $value ) {
			if ( '' === $value ) {
				delete_post_meta( $post_id, $key );
			} else {
				update_post_meta( $post_id, $key, $value );
			}
		}
	}

	/**
	 * A column in the list of posts.
	 *
	 * @param string[] $columns The columns that are there.
	 * @return string[]
	 */
	public static function columns( $columns ) {
		if ( Open_Serial_Novels::all() ) {
			$columns['open_serial'] = __( 'Reading apps', 'open-serial' );
		}
		return $columns;
	}

	/**
	 * What apps get of a post, and why if it isn't all of it.
	 *
	 * @param string $column  Which column.
	 * @param int    $post_id The post.
	 */
	public static function column( $column, $post_id ) {
		if ( 'open_serial' !== $column ) {
			return;
		}
		$slugs = Open_Serial_Novels::of_post( $post_id );
		$post  = get_post( $post_id );
		if ( ! $slugs || ! in_array( $post->post_status, array( 'publish', 'future' ), true ) ) {
			return;
		}
		$type = (string) get_post_meta( $post_id, Open_Serial_Chapters::TYPE, true );
		if ( 'skip' === $type ) {
			esc_html_e( 'Not for apps', 'open-serial' );
			return;
		}
		$known  = get_post_meta( $post_id, Open_Serial_Chapters::META, true );
		$known  = is_array( $known ) ? $known : array();
		$novel  = Open_Serial_Novels::get( $slugs[0] );
		$number = get_post_meta( $post_id, Open_Serial_Chapters::NUMBER, true );
		$number = is_numeric( $number ) ? $number : ( $known['numbers'][ $slugs[0] ] ?? '' );
		if ( 'notice' === $type ) {
			esc_html_e( 'Announcement', 'open-serial' );
		} elseif ( 'extra' === $type ) {
			esc_html_e( 'Side story', 'open-serial' );
		} elseif ( 'publish' === $post->post_status && '' !== $number ) {
			$name = Open_Serial_Numbers::read( Open_Serial_Chapters::title( $post ), Open_Serial_Chapters::names( $novel ) )['name'];
			/* translators: %s: a number, such as 12 or 3.5. */
			echo esc_html( '' !== $name ? $name : sprintf( __( 'Chapter %s', 'open-serial' ), (float) $number ) );
		} else {
			esc_html_e( 'Chapter', 'open-serial' );
		}
		$note = self::note( $post, $known['seen'] ?? array(), $novel, $type );
		if ( $note ) {
			echo '<br><span class="description">' . esc_html( $note ) . '</span>';
		}
	}

	/**
	 * What an author should know about a post.
	 *
	 * @param WP_Post $post  The post.
	 * @param array   $seen  What it looked like to a visitor.
	 * @param array   $novel The novel it belongs to.
	 * @param string  $type  chapter (empty), extra or notice.
	 * @return string
	 */
	private static function note( WP_Post $post, $seen, array $novel, $type ) {
		if ( 'future' === $post->post_status ) {
			return __( 'Comes out on its day', 'open-serial' );
		}
		if ( 'site' === $novel['text'] ) {
			return '';
		}
		$why = '' !== $post->post_password ? 'password' : ( $seen['why'] ?? '' );
		if ( 'notice' === $type && $why ) {
			return __( 'Left out: visitors can’t read it', 'open-serial' );
		}
		if ( 'password' === $why ) {
			return __( 'Only on your website: it has a password', 'open-serial' );
		}
		if ( 'hidden' === $why ) {
			return __( 'Only on your website: visitors don’t get all of its text', 'open-serial' );
		}
		if ( 'error' === $why ) {
			return __( 'Only on your website: another plugin failed while showing it', 'open-serial' );
		}
		if ( 'empty' === $why ) {
			return 'site' === $seen['access'] ? __( 'Only on your website: its text isn’t in the post itself', 'open-serial' ) : __( 'Left out: it has no text', 'open-serial' );
		}
		if ( ! empty( $seen['pictures'] ) ) {
			/* translators: %d: how many pictures. */
			return sprintf( _n( '%d picture is missing in apps: it isn’t in your media library as JPEG, PNG, WebP or GIF', '%d pictures are missing in apps: they aren’t in your media library as JPEG, PNG, WebP or GIF', $seen['pictures'], 'open-serial' ), $seen['pictures'] );
		}
		return '';
	}
}
