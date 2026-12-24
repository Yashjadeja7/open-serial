<?php
/**
 * Which number a post has as a chapter, and what its title is without that number.
 *
 * Needs no WordPress functions, so it can be tested by itself.
 *
 * Once a chapter is out, its number stays (core 3.2.2): a reader's Library says "finished up to 40". So this
 * only ever answers for posts that have no number yet, and a post that is slipped in later gets a decimal.
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Chapter numbers and titles.
 */
class Open_Serial_Numbers {

	const CHAPTER = '(?:chapter|chap\.?|ch\.?|episode|ep\.?|chapitre|cap[ií]tulo|kapitel|capitolo|hoofdstuk|rozdział|глава)';

	/** Parts that have a name of their own instead of a number. */
	const NAMED = '(?:prologue|epilogue|interlude|intermission|foreword|afterword|preface|prólogo|epílogo|prolog|epilog|пролог|эпилог)';

	/** How far a title may jump ahead of the chapter before it. More than this is a typing mistake. */
	const JUMP = 20;

	/**
	 * Read "Chapter 12: The Bell".
	 *
	 * @param string   $title A post's title.
	 * @param string[] $names The novel's title and its category: many authors put it in front of every chapter.
	 * @return array number (or null), title (the rest, may be empty), name ("Prologue", or empty), whole (everything but the novel's name).
	 */
	public static function read( $title, array $names = array() ) {
		$title = trim( preg_replace( '/[\s\x{A0}]+/u', ' ', $title ) );
		foreach ( $names as $name ) {
			$pattern = '/^' . preg_quote( $name, '/' ) . '\s*[-–—:|,.]*\s*(?=(?:' . self::CHAPTER . '\s*\d|' . self::NAMED . '(?!\p{L})|第\d))/iu';
			if ( '' !== $name && preg_match( $pattern, $title, $m ) ) {
				$title = substr( $title, strlen( $m[0] ) );
				break;
			}
		}
		$number = '(\d{1,5}(?:\.\d{1,3})?)';
		if ( preg_match( '/^' . self::CHAPTER . '\s*#?' . $number . '(?![\d.]*\d|\s*[-–—]\s*\d)\s*(?:[-–—:|.,]+\s*|(?=\s)|(?=\()|$)(.*)$/iu', $title, $m )
			|| preg_match( '/^第\s*' . $number . '\s*[章話话回節节]\s*[-–—:：|.]*\s*(.*)$/u', $title, $m )
			|| preg_match( '/^#?' . $number . '(?:\s*[-–—:|.]+\s+(.+)|\.?)$/u', $title, $m ) ) {
			return array(
				'number' => (float) $m[1],
				'title'  => trim( $m[2] ?? '' ),
				'name'   => '',
				'whole'  => $title,
			);
		}
		if ( preg_match( '/^(' . self::NAMED . ')(?!\p{L})(?:\s*[-–—:|.]+\s*(.*)|\s+(?:\d{1,3}|[ivx]+))?$/iu', $title, $m ) ) {
			return array(
				'number' => null,
				'title'  => trim( $m[2] ?? '' ),
				'name'   => $m[1],
				'whole'  => $title,
			);
		}
		return array(
			'number' => null,
			'title'  => $title,
			'name'   => '',
			'whole'  => $title,
		);
	}

	/**
	 * What apps show for a chapter. They put its number above the title, so the title doesn't repeat it.
	 *
	 * @param string   $title  The post's title.
	 * @param float    $number The chapter's number.
	 * @param string[] $names  See read().
	 * @return array title, label (instead of "Chapter 12", or empty).
	 */
	public static function heading( $title, $number, array $names = array() ) {
		$read = self::read( $title, $names );
		// "Chapter 12" is only taken off the title when apps will say the same above it.
		$said = '' !== $read['name'] || ( null !== $read['number'] && abs( $read['number'] - $number ) < 0.0001 );
		return array(
			'title' => $said && '' !== $read['title'] ? $read['title'] : $read['whole'],
			'label' => $read['name'],
		);
	}

	/**
	 * Numbers for the posts that have none yet.
	 *
	 * @param array[]  $posts In the order they came out: id, title, extra (a side story?), number (or null).
	 * @param string[] $names See read().
	 * @return float[] The new numbers, by id.
	 */
	public static function assign( array $posts, array $names = array() ) {
		$posts = array_values( $posts );
		$count = count( $posts );
		$fixed = array();
		$said  = array();
		foreach ( $posts as $k => $post ) {
			$fixed[ $k ] = $post['number'];
			$said[ $k ]  = $post['extra'] ? array(
				'number' => null,
				'name'   => '',
			) : self::read( $post['title'], $names );
		}

		// First, the titles that say their number, as long as the numbers go up.
		$last  = null;
		$trust = true;
		for ( $k = 0; $k < $count; $k++ ) {
			if ( null !== $fixed[ $k ] ) {
				$last = max( $last ?? $fixed[ $k ], $fixed[ $k ] );
				continue;
			}
			$number = $said[ $k ]['number'];
			if ( null === $number || ! $trust ) {
				continue;
			}
			if ( null !== $last && $number <= $last ) {
				// "Chapter 1" again: a second volume. From here on the titles count something else.
				$trust = $last - $number <= 5 && ( $number > 1 || $last <= 1 );
				continue;
			}
			$next    = null; // What the next title says.
			$ceiling = null; // The next number that is already given out.
			for ( $j = $k + 1; $j < $count && null === $ceiling; $j++ ) {
				$ceiling = $posts[ $j ]['number'];
				$next    = $next ?? $said[ $j ]['number'];
			}
			$too_far  = null !== $last && $number > $last + self::JUMP;
			$mistyped = null !== $last && null !== $next && $next > $last && $next < $number && $number > $last + 1;
			$taken    = null !== $ceiling && $number >= $ceiling;
			if ( $too_far || $mistyped || $taken ) {
				continue;
			}
			$fixed[ $k ] = $number;
			$last        = $number;
		}

		// Then the rest, between their neighbours.
		$out     = array();
		$highest = $fixed && array_filter( $fixed, 'is_float' ) ? max( array_filter( $fixed, 'is_float' ) ) : 0;
		$before  = null;
		$counted = false; // Do this author's titles say their numbers? Then one that doesn't isn't the next whole number.
		$silent  = 0;     // How many in a row don't say it. After three, the author has stopped counting in titles.
		foreach ( $posts as $k => $post ) {
			$plain  = ! $post['extra'] && '' === $said[ $k ]['name'];
			$silent = $plain && null === $said[ $k ]['number'] ? $silent + 1 : ( $plain ? 0 : $silent );
			if ( null === $fixed[ $k ] ) {
				$after = null;
				$alike = 0; // Posts like this one until then.
				for ( $j = $k; $j < $count && null === $after; $j++ ) {
					$after  = $fixed[ $j ];
					$alike += null === $after && ! $posts[ $j ]['extra'] && '' === $said[ $j ]['name'] ? 1 : 0;
				}
				// Chapter 2, "The Duel", Chapter 4: that one is Chapter 3.
				$fits        = null !== $after && null !== $before && floor( $before ) + $alike < $after;
				$beside      = ! $plain || ( $counted && null === $said[ $k ]['number'] && ! $fits && ( null !== $after || $silent < 3 ) );
				$fixed[ $k ] = self::between( $before, $after, $beside, $highest );
				$highest     = max( $highest, $fixed[ $k ] );
			}
			if ( null === $post['number'] ) {
				$out[ $post['id'] ] = $fixed[ $k ];
			}
			if ( $plain && floor( $fixed[ $k ] ) === $fixed[ $k ] && $fixed[ $k ] > 0 ) {
				$counted = $said[ $k ]['number'] === $fixed[ $k ];
			}
			$before = $fixed[ $k ];
		}
		return $out;
	}

	/**
	 * A number between two others.
	 *
	 * @param float|null $before  The one before, if there is one.
	 * @param float|null $after   The one after, if there is one.
	 * @param bool       $beside  Does it stand beside the numbered chapters, like a prologue or a side story.
	 * @param float      $highest The highest number so far, for when the two are the wrong way round.
	 * @return float
	 */
	private static function between( $before, $after, $beside, $highest ) {
		if ( null === $before ) {
			if ( null === $after ) {
				return $beside ? 0.0 : 1.0;
			}
			return $after >= 1 ? ceil( $after ) - 1 : round( $after / 2, 4 );
		}
		if ( null !== $after && $after <= $before ) {
			$before = $highest;
			$after  = null;
		}
		$next = floor( $before ) + 1;
		if ( ! $beside && ( null === $after || $next < $after ) ) {
			return $next;
		}
		// 3.5, and after it 3.6, 3.7 … 3.9, 3.91: numbers people can read.
		$limit = min( $next, $after ?? $next );
		if ( floor( $before ) === $before && $before + 0.5 < $limit ) {
			return $before + 0.5;
		}
		foreach ( array( 1, 2, 3 ) as $places ) {
			$number = round( floor( round( $before * 10 ** $places, 4 ) ) / 10 ** $places + 0.1 ** $places, $places );
			if ( $number > $before && $number < $limit ) {
				return $number;
			}
		}
		return round( ( $before + $limit ) / 2, 6 );
	}
}
