<?php
/**
 * Posts become chapters.
 *
 * The rule everything here follows: an app never gets a word that a visitor who isn't logged in wouldn't get.
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The chapters of a novel.
 */
class Open_Serial_Chapters {

	/** What this plugin remembers about a post: its permanent id, its numbers, and what it looked like. */
	const META = '_open_serial';

	/** What the author chose for a post: extra, notice or skip (nothing means chapter), and a number of their own. */
	const TYPE   = '_open_serial_type';
	const NUMBER = '_open_serial_number';

	/** Posts read from the database at once. */
	const BATCH = 200;

	/** Seconds one visit may spend on looking at posts. The next one goes on from there. */
	const SECONDS = 8;

	/**
	 * The kinds of posts that can be chapters.
	 *
	 * @return string[]
	 */
	public static function post_types() {
		/**
		 * Filters which kinds of posts can be chapters, for themes that keep chapters apart from posts.
		 * They need the ordinary categories.
		 *
		 * @param string[] $types Post types.
		 */
		return (array) apply_filters( 'open_serial_post_types', array( 'post' ) );
	}

	/**
	 * Everything in a novel's category, in the order it came out, with permanent ids and numbers.
	 *
	 * @param string        $slug  The novel.
	 * @param array         $novel What the author decided about it.
	 * @param callable|null $visit Called with every post and its row while the post is still in memory. May change the row.
	 * @return array[]
	 */
	public static function rows( $slug, array $novel, $visit = null ) {
		$rows = array();
		$ids  = array();
		for ( $page = 1; ; $page++ ) {
			$query = new WP_Query(
				array(
					'post_type'              => self::post_types(),
					'post_status'            => array( 'publish', 'future' ),
					'tax_query'              => array( // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query
						array(
							'taxonomy' => 'category',
							'terms'    => array( (int) $novel['category'] ),
						),
					),
					'orderby'                => array(
						'date' => 'ASC',
						'ID'   => 'ASC',
					),
					'posts_per_page'         => self::BATCH,
					'paged'                  => $page,
					'no_found_rows'          => true,
					'ignore_sticky_posts'    => true,
					'update_post_term_cache' => false,
					'cache_results'          => false,
					// Plugins for several languages would only return the posts in the visitor's language.
					'suppress_filters'       => true,
				)
			);
			update_meta_cache( 'post', wp_list_pluck( $query->posts, 'ID' ) );
			foreach ( $query->posts as $post ) {
				$row = self::row( $post );
				if ( 'skip' === $row['type'] ) {
					continue;
				}
				// A copied post brings the original's id along. The older post keeps it.
				if ( '' === $row['id'] || isset( $ids[ $row['id'] ] ) ) {
					$row['id'] = '';
				} else {
					$ids[ $row['id'] ] = true;
				}
				$rows[] = $visit ? $visit( $post, $row ) : $row;
			}
			if ( count( $query->posts ) < self::BATCH ) {
				break;
			}
		}
		foreach ( $rows as $k => $row ) {
			if ( '' !== $row['id'] ) {
				continue;
			}
			$id = 'post-' . $row['post'];
			for ( $n = 2; isset( $ids[ $id ] ); $n++ ) {
				$id = 'post-' . $row['post'] . '-' . $n;
			}
			$ids[ $id ]       = true;
			$rows[ $k ]['id'] = $id;
		}
		$rows = self::with_numbers( $rows, $slug, $novel );
		foreach ( $rows as $row ) {
			self::remember( $row, $slug );
		}
		return $rows;
	}

	/**
	 * What to know about one post.
	 *
	 * @param WP_Post $post The post.
	 * @return array
	 */
	private static function row( WP_Post $post ) {
		$known  = get_post_meta( $post->ID, self::META, true );
		$known  = is_array( $known ) ? $known : array();
		$type   = (string) get_post_meta( $post->ID, self::TYPE, true );
		$number = get_post_meta( $post->ID, self::NUMBER, true );
		return array(
			'post'     => $post->ID,
			'id'       => (string) ( $known['id'] ?? '' ),
			'title'    => self::title( $post ),
			'type'     => in_array( $type, array( 'extra', 'notice', 'skip' ), true ) ? $type : 'chapter',
			'out'      => 'publish' === $post->post_status,
			'date'     => self::time( $post->post_date_gmt, $post->post_date ),
			'modified' => self::time( $post->post_modified_gmt, $post->post_modified ),
			'password' => '' !== $post->post_password,
			'excerpt'  => trim( $post->post_excerpt ),
			'chosen'   => is_numeric( $number ) ? (float) $number : null,
			'number'   => null,
			'seen'     => is_array( $known['seen'] ?? null ) ? $known['seen'] : null,
			'known'    => $known,
		);
	}

	/**
	 * A post's title as plain words.
	 *
	 * @param WP_Post $post The post.
	 * @return string
	 */
	public static function title( WP_Post $post ) {
		return mb_substr( Open_Serial_Text::trim( html_entity_decode( wp_strip_all_tags( $post->post_title ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) ), 0, 300 );
	}

	/**
	 * A date from the database, in seconds.
	 *
	 * @param string $gmt   In universal time.
	 * @param string $local In the website's own time, for old posts that lack the other one.
	 * @return int
	 */
	private static function time( $gmt, $local ) {
		return (int) strtotime( ( '0000-00-00 00:00:00' === $gmt ? get_gmt_from_date( $local ) : $gmt ) . ' UTC' );
	}

	/**
	 * Give every chapter that is out a number. One it already has stays.
	 *
	 * @param array[] $rows  The posts.
	 * @param string  $slug  The novel.
	 * @param array   $novel What the author decided about it.
	 * @return array[]
	 */
	private static function with_numbers( array $rows, $slug, array $novel ) {
		$names = self::names( $novel );
		$posts = array();
		foreach ( $rows as $k => $row ) {
			if ( ! $row['out'] || 'notice' === $row['type'] ) {
				continue;
			}
			$given               = $row['known']['numbers'][ $slug ] ?? null;
			$rows[ $k ]['given'] = null === $given ? null : (float) $given;
			$posts[]             = array(
				'id'     => $k,
				'title'  => $row['title'],
				'extra'  => 'extra' === $row['type'],
				'number' => $row['chosen'] ?? $rows[ $k ]['given'],
			);
		}
		foreach ( Open_Serial_Numbers::assign( $posts, $names ) as $k => $number ) {
			$rows[ $k ]['given'] = $number;
		}
		foreach ( $posts as $post ) {
			$rows[ $post['id'] ]['number'] = $post['number'] ?? $rows[ $post['id'] ]['given'];
		}
		return $rows;
	}

	/**
	 * What an author may write in front of every chapter's title.
	 *
	 * @param array $novel The novel.
	 * @return string[]
	 */
	public static function names( array $novel ) {
		$term = get_term( (int) $novel['category'], 'category' );
		return array_values( array_unique( array_filter( array( $novel['title'], $term instanceof WP_Term ? html_entity_decode( $term->name, ENT_QUOTES | ENT_HTML5, 'UTF-8' ) : '' ) ) ) );
	}

	/**
	 * Keep what is known about a post, if anything about it is new.
	 *
	 * @param array  $row  The post.
	 * @param string $slug The novel.
	 */
	private static function remember( array $row, $slug ) {
		$known       = $row['known'];
		$known['id'] = $row['id'];
		if ( isset( $row['given'] ) ) {
			$known['numbers'][ $slug ] = $row['given'];
		}
		if ( $row['seen'] ) {
			$known['seen'] = $row['seen'];
		}
		if ( $known !== $row['known'] ) {
			update_post_meta( $row['post'], self::META, $known );
		}
	}

	/**
	 * The chapters as the novel file lists them.
	 *
	 * Only call this while answering a visitor. In the dashboard, plugins that protect posts don't do their work,
	 * and a protected chapter would look open.
	 *
	 * @param string $slug  The novel.
	 * @param array  $novel What the author decided about it.
	 * @return array entries, upcoming, posts (the post of each entry), done (was there time to look at every post?).
	 */
	public static function entries( $slug, array $novel ) {
		$until    = microtime( true ) + self::SECONDS;
		$rechecks = 50; // Of posts that haven't changed, in case a plugin protects them now.
		$done     = true;
		$whole    = 'site' !== $novel['text'];
		$rows     = self::rows(
			$slug,
			$novel,
			static function ( WP_Post $post, array $row ) use ( $until, &$rechecks, &$done, $whole, $novel ) {
				if ( ! $whole || ! $row['out'] ) {
					return $row;
				}
				$fresh = $row['seen'] && self::state_of( $post ) === ( $row['seen']['state'] ?? '' );
				$old   = $fresh && ( $row['seen']['at'] ?? 0 ) < time() - DAY_IN_SECONDS;
				if ( $fresh && ( ! $old || $rechecks <= 0 ) ) {
					return $row;
				}
				if ( microtime( true ) > $until ) {
					$done = $done && $fresh;
					return $row;
				}
				$rechecks   -= $old ? 1 : 0;
				$row['seen'] = self::look( $post, $novel )['seen'];
				return $row;
			}
		);
		$names    = self::names( $novel );
		$entries  = array();
		$upcoming = array();
		$posts    = array();
		foreach ( $rows as $row ) {
			if ( ! $row['out'] ) {
				if ( $row['date'] > time() && 'notice' !== $row['type'] ) {
					$upcoming[] = array(
						'published' => gmdate( 'Y-m-d\TH:i:s\Z', $row['date'] ),
						'id'        => $row['id'],
					) + ( 'extra' === $row['type'] ? array( 'type' => 'extra' ) : array() );
				}
				continue;
			}
			$access = ! $whole || $row['password'] ? 'site' : ( $row['seen']['access'] ?? 'free' );
			if ( 'empty' === $access || ( 'notice' === $row['type'] && 'free' !== $access ) ) {
				continue;
			}
			$entries[]           = self::entry( $row, $access, $slug, $names );
			$posts[ $row['id'] ] = $row['post'];
		}
		return array(
			'entries'  => $entries,
			'upcoming' => empty( $novel['upcoming'] ) ? array() : array_slice( $upcoming, 0, 10 ),
			'posts'    => $posts,
			'done'     => $done,
		);
	}

	/**
	 * One chapter as the novel file lists it (core 3.1).
	 *
	 * @param array    $row    The post.
	 * @param string   $access free, or site when its text stays on the website.
	 * @param string   $slug   The novel.
	 * @param string[] $names  What the author may write in front of its title.
	 * @return array
	 */
	private static function entry( array $row, $access, $slug, array $names ) {
		$entry = array( 'id' => $row['id'] );
		$title = '' !== $row['title'] ? $row['title'] : __( 'Untitled', 'open-serial' );
		if ( 'notice' === $row['type'] ) {
			$entry += array(
				'type'  => 'notice',
				'title' => $title,
			);
		} else {
			$heading = Open_Serial_Numbers::heading( $title, $row['number'], $names );
			if ( 'extra' === $row['type'] ) {
				$entry['type']    = 'extra';
				$heading['label'] = '' !== $heading['label'] ? $heading['label'] : __( 'Side story', 'open-serial' );
			}
			$whole           = floor( $row['number'] ) === $row['number'];
			$entry['number'] = $whole ? (int) $row['number'] : $row['number'];
			$entry['title']  = $heading['title'];
			if ( '' !== $heading['label'] ) {
				$entry['label'] = mb_substr( $heading['label'], 0, 50 );
			}
		}
		$entry['published'] = gmdate( 'Y-m-d\TH:i:s\Z', $row['date'] );
		if ( $row['modified'] > $row['date'] + MINUTE_IN_SECONDS ) {
			$entry['updated'] = gmdate( 'Y-m-d\TH:i:s\Z', $row['modified'] );
		}
		if ( '' !== $row['excerpt'] && ! $row['password'] ) {
			$summary = Open_Serial_Text::trim( html_entity_decode( wp_strip_all_tags( $row['excerpt'] ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
			if ( '' !== $summary ) {
				$entry['summary'] = mb_substr( $summary, 0, 5000 );
			}
		}
		if ( 'free' === $access ) {
			$entry['access']  = 'free';
			$entry['content'] = Open_Serial_Novels::link( $slug, $row['id'] . '.md' );
			if ( isset( $row['seen']['words'] ) ) {
				$entry['word_count'] = $row['seen']['words'];
			}
		} else {
			// Apps say "Read it on your-site.example" (monetization 2.3).
			$entry['access'] = 'locked';
			$entry['page']   = Open_Serial_Novels::secure( get_permalink( $row['post'] ) );
		}
		return $entry;
	}

	/**
	 * Changes whenever a post has to be looked at again.
	 *
	 * @param WP_Post $post The post.
	 * @return string
	 */
	private static function state_of( WP_Post $post ) {
		return $post->post_modified_gmt . ' ' . OPEN_SERIAL_VERSION;
	}

	/**
	 * Look at a post the way a visitor who isn't logged in sees it.
	 *
	 * @param WP_Post $post  The post.
	 * @param array   $novel The novel it belongs to.
	 * @return array text (empty unless it is free), seen: access (free, site or empty), why, words, pictures, state, at.
	 */
	public static function look( WP_Post $post, array $novel ) {
		$seen = array(
			'access' => 'site',
			'why'    => '',
			'state'  => self::state_of( $post ),
			'at'     => time(),
		);
		$text = '';
		if ( '' !== $post->post_password ) {
			$seen['why'] = 'password';
		} else {
			$title   = self::title( $post );
			$options = array(
				'titles'  => array( $title, Open_Serial_Numbers::read( $title, self::names( $novel ) )['title'] ),
				'host'    => self::host(),
				'picture' => __( 'Picture', 'open-serial' ),
				'upload'  => array( 'Open_Serial_Pictures', 'link' ),
			);
			$html    = self::as_visitor( $post );
			$own     = Open_Serial_Text::from_html( $html['own'], $options );
			$options = array( 'upload' => null ) + $options; // From here on, only the words count.
			$shown   = Open_Serial_Text::from_html( $html['shown'], $options );
			$written = Open_Serial_Text::from_html( preg_replace( '/\[[^\[\]]*\]/', ' ', $post->post_content ), $options );
			if ( null === $html['shown'] ) {
				$seen['why'] = 'error';
			} elseif ( ! self::is_within( $own['paragraphs'], $shown['paragraphs'] ) || $own['words'] * 2 < $written['words'] ) {
				$seen['why'] = 'hidden';
			} elseif ( '' === $own['text'] ) {
				// Nothing to read. If the page does show something, another plugin made it from elsewhere.
				$seen['access'] = $shown['words'] ? 'site' : 'empty';
				$seen['why']    = 'empty';
			} else {
				$seen['access']   = 'free';
				$seen['words']    = $own['words'];
				$seen['pictures'] = $own['pictures_left_out'];
				$text             = $own['text'];
			}
		}
		/**
		 * Filters whether apps get the text of a post, for plugins that protect posts in a way this one doesn't notice.
		 *
		 * @param bool    $free Is it free to read for everyone?
		 * @param WP_Post $post The post.
		 */
		if ( 'free' === $seen['access'] && ! apply_filters( 'open_serial_is_free', true, $post ) ) {
			$seen['access'] = 'site';
			$seen['why']    = 'hidden';
			$text           = '';
		}
		return compact( 'text', 'seen' );
	}

	/**
	 * The post's HTML twice: only its own text ("own"), and everything the page shows a visitor ("shown"), which
	 * other plugins may have shortened or added to.
	 *
	 * @param WP_Post $post The post.
	 * @return array own, shown (null if another plugin failed).
	 */
	private static function as_visitor( WP_Post $post ) {
		global $wp_query, $wp_the_query;
		$before = array( $wp_query, $wp_the_query, $GLOBALS['post'] ?? null, get_current_user_id() );
		$html   = array(
			'own'   => '',
			'shown' => null,
		);
		$level  = ob_get_level();
		ob_start();
		// Plugins that protect posts ask "is this the page of one post?" and "who is reading?".
		$page                    = new WP_Query();
		$page->query_vars        = $page->fill_query_vars( array( 'p' => $post->ID ) );
		$page->posts             = array( $post );
		$page->post_count        = 1;
		$page->found_posts       = 1;
		$page->max_num_pages     = 1;
		$page->is_single         = true;
		$page->is_singular       = true;
		$page->queried_object    = $post;
		$page->queried_object_id = $post->ID;
		// phpcs:disable WordPress.WP.GlobalVariablesOverride.Prohibited -- both are put back below.
		$wp_query     = $page;
		$wp_the_query = $page;
		// phpcs:enable
		try {
			wp_set_current_user( 0 );
			$page->the_post();
			$html['own'] = self::own_html( $post->post_content );
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- WordPress's own.
			$html['shown'] = (string) apply_filters( 'the_content', $post->post_content );
		} catch ( Throwable $e ) {
			$html['shown'] = null;
		} finally {
			while ( ob_get_level() > $level ) {
				ob_end_clean();
			}
			// phpcs:disable WordPress.WP.GlobalVariablesOverride.Prohibited
			list( $wp_query, $wp_the_query, $GLOBALS['post'] ) = $before;
			// phpcs:enable
			if ( $GLOBALS['post'] instanceof WP_Post ) {
				setup_postdata( $GLOBALS['post'] );
			}
			wp_set_current_user( $before[3] );
		}
		return $html;
	}

	/**
	 * What WordPress itself makes of a post, without what plugins put around it (share buttons, related posts, ads).
	 *
	 * @param string $content The post as it is stored.
	 * @return string
	 */
	private static function own_html( $content ) {
		$blocks = has_blocks( $content );
		if ( $blocks ) {
			$content = do_blocks( $content );
		}
		if ( has_filter( 'the_content', 'wptexturize' ) ) {
			$content = wptexturize( $content );
		}
		if ( ! $blocks && has_filter( 'the_content', 'wpautop' ) ) {
			$content = wpautop( $content );
		}
		return do_shortcode( shortcode_unautop( $content ) );
	}

	/**
	 * Is every word of a text in another one, in the same order? The other one may have more in between.
	 *
	 * @param string[] $text  Paragraphs.
	 * @param string[] $other Paragraphs.
	 * @return bool
	 */
	private static function is_within( array $text, array $other ) {
		$words = static function ( array $paragraphs ) {
			preg_match_all( '/[' . Open_Serial_Text::WIDE . ']|[\p{L}\p{N}]+/u', implode( "\n", $paragraphs ), $m );
			return $m[0];
		};
		$other = $words( $other );
		$count = count( $other );
		$at    = 0;
		foreach ( $words( $text ) as $word ) {
			// A tooltip or a footnote's number may be stuck to a word: "gate" is there in "gate1".
			$length = strlen( $word );
			while ( $at < $count && 0 !== strpos( $other[ $at ], $word ) && substr( $other[ $at ], -$length ) !== $word ) {
				++$at;
			}
			if ( $at++ >= $count ) {
				return false;
			}
		}
		return true;
	}

	/**
	 * This website's host, as in the addresses of its files.
	 *
	 * @return string
	 */
	private static function host() {
		$parts = wp_parse_url( get_option( 'home' ) );
		return ( $parts['host'] ?? '' ) . ( isset( $parts['port'] ) ? ':' . $parts['port'] : '' );
	}

	/**
	 * Keep what a post looks like now.
	 *
	 * @param int   $post_id The post.
	 * @param array $seen    What look() found.
	 * @return bool Is it open to other people than before?
	 */
	public static function saw( $post_id, array $seen ) {
		$known         = get_post_meta( $post_id, self::META, true );
		$known         = is_array( $known ) ? $known : array();
		$before        = $known['seen']['access'] ?? null;
		$known['seen'] = $seen;
		if ( $before === $seen['access'] ) {
			return false;
		}
		update_post_meta( $post_id, self::META, $known );
		return true;
	}
}
