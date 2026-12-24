<?php
/**
 * A post's HTML becomes chapter text (Serial Markdown, spec/2-text.md).
 *
 * Needs no WordPress functions, so it can be tested by itself.
 *
 * @package Open_Serial
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Reads HTML piece by piece and writes paragraphs, headings, scene breaks, set-apart blocks and pictures.
 */
class Open_Serial_Text {

	/** Chinese and Japanese characters: written without spaces, so each one counts as a word (text 1.1). */
	const WIDE = '\x{2E80}-\x{9FFF}\x{F900}-\x{FAFF}\x{FF00}-\x{FFEF}\x{20000}-\x{3FFFF}';

	/** Everything a trim should take away: spaces, no-break spaces, and the wide space Japanese paragraphs begin with. */
	const SPACE = '[\s\x{A0}\x{3000}]';

	/** Invisible characters that only cause trouble. */
	const JUNK = '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\x{AD}\x{200B}\x{2060}\x{FEFF}\x{E000}-\x{E003}]/u';

	/** Stand-ins while a paragraph is put together: a line break, and the three marks of a reading above characters. */
	const BR    = "\u{E000}";
	const OPEN  = "\u{E001}";
	const BAR   = "\u{E002}";
	const CLOSE = "\u{E003}";

	const BLOCKS = array( 'p', 'div', 'section', 'article', 'main', 'header', 'footer', 'aside', 'nav', 'li', 'ul', 'ol', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'pre', 'address', 'center', 'body', 'html', 'blockquote', 'details', 'summary', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'hr' );

	/** Elements whose content is never part of the story. */
	const DROP = array( 'script', 'style', 'template', 'noscript', 'iframe', 'object', 'svg', 'math', 'head', 'canvas', 'audio', 'video', 'select', 'textarea', 'button', 'form' );

	const VOID = array( 'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr' );

	/**
	 * What to know about the page the HTML comes from.
	 *
	 * @var array
	 */
	private $options;

	/**
	 * The finished blocks: type, md (what is written), plain (only the words), quote (which set-apart block),
	 * caption (does it describe the picture before it?).
	 *
	 * @var array[]
	 */
	private $blocks = array();

	/**
	 * The open elements, each with the style inside it.
	 *
	 * @var array[]
	 */
	private $stack = array();

	/**
	 * The pieces of the paragraph being read.
	 *
	 * @var array[]
	 */
	private $pieces = array();

	/**
	 * The bullet or number the next paragraph starts with.
	 *
	 * @var string
	 */
	private $marker = '';

	/**
	 * The reading above characters being read, or null.
	 *
	 * @var array|null
	 */
	private $ruby = null;

	/**
	 * The table being read, or null.
	 *
	 * @var array|null
	 */
	private $table = null;

	/**
	 * How many set-apart blocks were opened.
	 *
	 * @var int
	 */
	private $quotes = 0;

	/**
	 * Pictures from other websites, which apps would refuse to load.
	 *
	 * @var int
	 */
	private $pictures_left_out = 0;

	/**
	 * Turn HTML into chapter text.
	 *
	 * @param string $html    The post, as a web page would show it.
	 * @param array  $options titles: headings that only repeat the chapter's title. host: the site's own host.
	 *                        picture: what to call a picture nobody described. upload: gives the link to a picture in
	 *                        WordPress's uploads, false if apps can't get it, null if it isn't one of them.
	 * @return array text, words (how many), paragraphs (the plain words of each block), pictures_left_out.
	 */
	public static function from_html( $html, array $options = array() ) {
		$reader = new self( $options );
		return $reader->read( (string) $html );
	}

	/**
	 * Set up a reader for one chapter.
	 *
	 * @param array $options See from_html().
	 */
	private function __construct( array $options ) {
		$this->options = $options + array(
			'titles'  => array(),
			'host'    => '',
			'picture' => 'Picture',
			'upload'  => null,
		);
	}

	/**
	 * Read the HTML and put the chapter together.
	 *
	 * @param string $html The HTML.
	 * @return array
	 */
	private function read( $html ) {
		// A letter that isn't valid UTF-8 would stop every pattern below.
		if ( ! preg_match( '//u', $html ) ) {
			$html = mb_convert_encoding( $html, 'UTF-8', 'UTF-8' );
		}
		// What is inside these isn't HTML, so a quotation mark in there could swallow the story after it.
		$html    = preg_replace( '~<(script|style|textarea|iframe|template|noscript)\b[^>]*>.*?</\1\s*>~is', ' ', $html ) ?? $html;
		$pattern = '~<!--.*?-->|<!\[CDATA\[.*?\]\]>|<(/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"\']++|"[^"]*+"|\'[^\']*+\')*+)>|<(/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*+)>|[^<]++|<~s';
		if ( ! preg_match_all( $pattern, $html, $tokens, PREG_SET_ORDER | PREG_OFFSET_CAPTURE ) ) {
			$tokens = array();
		}
		$skip  = '';
		$depth = 0;
		foreach ( $tokens as $token ) {
			$at      = ! empty( $token[2][0] ) ? 1 : ( ! empty( $token[5][0] ) ? 4 : 0 );
			$tag     = $at ? strtolower( $token[ $at + 1 ][0] ) : '';
			$closing = $at && '/' === $token[ $at ][0];
			if ( $skip ) {
				if ( $tag === $skip ) {
					$depth += $closing ? -1 : 1;
					$skip   = $depth > 0 ? $skip : '';
				}
				continue;
			}
			if ( ! $at ) {
				if ( 0 !== strpos( $token[0][0], '<!' ) ) {
					$this->words( html_entity_decode( $token[0][0], ENT_QUOTES | ENT_HTML5, 'UTF-8' ) );
				}
				continue;
			}
			if ( in_array( $tag, self::DROP, true ) ) {
				// One that never closes would swallow the rest of the chapter, so only a pair is dropped.
				if ( ! $closing && false !== stripos( $html, '</' . $tag . '>', $token[0][1] ) ) {
					$skip  = $tag;
					$depth = 1;
				}
				continue;
			}
			if ( $closing ) {
				$this->close( $tag );
			} else {
				$this->open( $tag, $token[ $at + 2 ][0] );
			}
		}
		$this->flush();
		$this->end_table();
		return $this->finish();
	}

	/**
	 * The style that counts right now.
	 *
	 * @return array
	 */
	private function state() {
		$top = end( $this->stack );
		return $top ? $top['state'] : array(
			'b'       => false,
			'i'       => false,
			'u'       => false,
			'link'    => false,
			'hidden'  => false,
			'pre'     => false,
			'caption' => false,
			'heading' => 0,
			'quote'   => 0,
		);
	}

	/**
	 * One attribute of a tag.
	 *
	 * @param string $attributes Everything between the tag's name and its end.
	 * @param string $name       Which attribute.
	 * @return string|null
	 */
	private static function attribute( $attributes, $name ) {
		if ( ! preg_match( '/(?:^|[\s"\'\/])' . $name . '\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'>]+))/i', $attributes, $m ) ) {
			return null;
		}
		return html_entity_decode( end( $m ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
	}

	/**
	 * Is an element open, looking up to the nearest of some others?
	 *
	 * @param string   $tag  The element.
	 * @param string[] $stop Where to stop looking.
	 * @return bool
	 */
	private function is_open( $tag, array $stop = array() ) {
		for ( $i = count( $this->stack ) - 1; $i >= 0; $i-- ) {
			if ( $this->stack[ $i ]['tag'] === $tag ) {
				return true;
			}
			if ( in_array( $this->stack[ $i ]['tag'], $stop, true ) ) {
				return false;
			}
		}
		return false;
	}

	/**
	 * An opening tag.
	 *
	 * @param string $tag        Its name.
	 * @param string $attributes Its attributes.
	 */
	private function open( $tag, $attributes ) {
		$is_block = in_array( $tag, self::BLOCKS, true );
		if ( $is_block ) {
			$this->flush();
			// HTML lets these stay open; the next one closes them.
			if ( $this->is_open( 'p' ) ) {
				$this->close( 'p' );
			}
			$closes = array(
				'li' => array( 'ul', 'ol' ),
				'td' => array( 'tr' ),
				'th' => array( 'tr' ),
				'tr' => array( 'table' ),
			);
			if ( isset( $closes[ $tag ] ) && $this->is_open( $tag, $closes[ $tag ] ) ) {
				$this->close( $tag );
			}
		}
		$state = $this->state();
		if ( 'br' === $tag ) {
			$this->add( self::BR );
			return;
		}
		if ( 'hr' === $tag ) {
			if ( ! $state['hidden'] && ! $state['quote'] && ! $this->table ) {
				$this->put( 'break', '* * *', '' );
			}
			return;
		}
		if ( 'img' === $tag ) {
			$this->picture( $attributes, $state );
			return;
		}
		if ( in_array( $tag, self::VOID, true ) ) {
			return;
		}
		$style = strtolower( (string) self::attribute( $attributes, 'style' ) );
		$class = ' ' . strtolower( (string) self::attribute( $attributes, 'class' ) ) . ' ';
		if ( in_array( $tag, array( 'strong', 'b' ), true ) || preg_match( '/font-weight\s*:\s*(?:bold|[6-9]00)/', $style ) ) {
			$state['b'] = true;
		}
		if ( in_array( $tag, array( 'em', 'i', 'cite', 'var', 'dfn' ), true ) || preg_match( '/font-style\s*:\s*(?:italic|oblique)/', $style ) ) {
			$state['i'] = true;
		}
		if ( in_array( $tag, array( 'u', 'ins' ), true ) || preg_match( '/text-decoration(?:-line)?\s*:[^;]*underline/', $style ) ) {
			$state['u'] = true;
		}
		if ( preg_match( '/font-style\s*:\s*normal/', $style ) ) {
			$state['i'] = false;
		}
		if ( preg_match( '/font-weight\s*:\s*(?:normal|[1-4]00)/', $style ) ) {
			$state['b'] = false;
		}
		if ( preg_match( '/display\s*:\s*none|visibility\s*:\s*hidden/', $style ) || preg_match( '/ (?:screen-reader-text|visually-hidden) /', $class ) || preg_match( '/(?:^|\s)hidden(?:[\s=]|$)/i', preg_replace( '/"[^"]*"|\'[^\']*\'/', '', $attributes ) ) ) {
			$state['hidden'] = true;
		}
		if ( 'a' === $tag && null !== self::attribute( $attributes, 'href' ) ) {
			$state['link'] = true;
		}
		if ( 'pre' === $tag ) {
			$state['pre'] = true;
		}
		if ( 'figcaption' === $tag || false !== strpos( $class, ' wp-caption-text ' ) ) {
			$state['caption'] = true;
		}
		if ( preg_match( '/^h([1-6])$/', $tag, $m ) ) {
			$state['heading'] = min( 3, (int) $m[1] );
			$state['b']       = false;
		}
		if ( 'blockquote' === $tag && ! $state['quote'] ) {
			$state['quote'] = ++$this->quotes;
		}
		if ( 'table' === $tag && ! $this->table && ! $state['hidden'] ) {
			$this->table = array(
				'rows'  => array(),
				'depth' => count( $this->stack ),
			);
		}
		if ( 'tr' === $tag && $this->table ) {
			$this->table['rows'][] = array();
		}
		if ( ( 'td' === $tag || 'th' === $tag ) && $this->table ) {
			if ( ! $this->table['rows'] ) {
				$this->table['rows'][] = array();
			}
			$this->table['rows'][ count( $this->table['rows'] ) - 1 ][] = array();
		}
		$element = array(
			'tag'   => $tag,
			'state' => $state,
		);
		if ( 'ol' === $tag ) {
			$element['next'] = (int) ( self::attribute( $attributes, 'start' ) ?? 1 );
		}
		if ( 'li' === $tag ) {
			$this->marker = '• ';
			for ( $i = count( $this->stack ) - 1; $i >= 0; $i-- ) {
				if ( 'ul' === $this->stack[ $i ]['tag'] ) {
					break;
				}
				if ( 'ol' === $this->stack[ $i ]['tag'] ) {
					$this->marker = $this->stack[ $i ]['next'] . '. ';
					++$this->stack[ $i ]['next'];
					break;
				}
			}
		}
		if ( 'ruby' === $tag ) {
			$this->end_reading();
			$this->ruby = array(
				'base'    => '',
				'reading' => '',
				'at'      => 'base',
			);
		} elseif ( $this->ruby && 'rt' === $tag ) {
			$this->ruby['at'] = 'reading';
		} elseif ( $this->ruby && 'rp' === $tag ) {
			$this->ruby['at'] = ''; // The brackets for old browsers.
		}
		$this->stack[] = $element;
	}

	/**
	 * A closing tag.
	 *
	 * @param string $tag Its name.
	 */
	private function close( $tag ) {
		if ( in_array( $tag, self::BLOCKS, true ) ) {
			$this->flush();
		}
		if ( $this->ruby ) {
			if ( 'ruby' === $tag ) {
				$this->end_reading();
				$this->ruby = null;
			} elseif ( 'rt' === $tag ) {
				$this->end_reading();
			} elseif ( 'rp' === $tag ) {
				$this->ruby['at'] = 'base';
			}
		}
		if ( ! $this->is_open( $tag ) ) {
			return;
		}
		do {
			$element = array_pop( $this->stack );
		} while ( $element && $element['tag'] !== $tag );
		if ( 'li' === $tag ) {
			$this->marker = '';
		}
		if ( 'table' === $tag && $this->table && count( $this->stack ) <= $this->table['depth'] ) {
			$this->end_table();
		}
	}

	/**
	 * Words between tags.
	 *
	 * @param string $text The words.
	 */
	private function words( $text ) {
		$text = preg_replace( self::JUNK, '', $text );
		if ( '' === $text || null === $text ) {
			return;
		}
		if ( $this->ruby ) {
			if ( $this->ruby['at'] ) {
				$this->ruby[ $this->ruby['at'] ] .= $text;
			}
			return;
		}
		$state = $this->state();
		if ( $state['pre'] ) {
			foreach ( preg_split( '/\r\n?|\n/', $text ) as $n => $line ) {
				if ( $n ) {
					$this->add( self::BR );
				}
				$this->add( $line );
			}
			return;
		}
		$this->add( $text );
	}

	/**
	 * Add a piece to the paragraph being read, in the style that counts right now.
	 *
	 * @param string $text The piece.
	 */
	private function add( $text ) {
		$state = $this->state();
		if ( '' === $text || $state['hidden'] ) {
			return;
		}
		$plain          = self::BR === $text;
		$this->pieces[] = array(
			'text' => $text,
			'b'    => ! $plain && $state['b'],
			'i'    => ! $plain && $state['i'],
			'u'    => ! $plain && $state['u'],
			'link' => $state['link'],
		);
	}

	/**
	 * A reading above characters is complete: {漢字|かんじ}, or "characters (reading)" where the format can't hold it (text 6.5).
	 */
	private function end_reading() {
		if ( ! $this->ruby ) {
			return;
		}
		$tidy       = static function ( $s ) {
			return self::trim( preg_replace( '/\s+/u', ' ', $s ) );
		};
		$base       = $tidy( $this->ruby['base'] );
		$reading    = $tidy( $this->ruby['reading'] );
		$this->ruby = array(
			'base'    => '',
			'reading' => '',
			'at'      => 'base',
		);
		if ( '' === $base || '' === $reading ) {
			$this->add( $base . $reading );
		} elseif ( preg_match( '/[{}|\\\\]/', $base . $reading ) || ! preg_match( '/[' . self::WIDE . ']/u', $base . $reading ) ) {
			$this->add( "$base ($reading)" );
		} else {
			$this->add( self::OPEN . $base . self::BAR . $reading . self::CLOSE );
		}
	}

	/**
	 * A picture. Apps only show pictures from the same host as the chapter (text 5.3).
	 *
	 * @param string $attributes The tag's attributes.
	 * @param array  $state      The style around it.
	 */
	private function picture( $attributes, array $state ) {
		$alt   = self::trim( preg_replace( '/\s+/u', ' ', preg_replace( self::JUNK, '', (string) self::attribute( $attributes, 'alt' ) ) ) );
		$class = (string) self::attribute( $attributes, 'class' );
		if ( preg_match( '/\b(?:wp-smiley|emoji)\b/', $class ) ) {
			$this->add( $alt );
			return;
		}
		if ( $state['hidden'] || '1' === self::attribute( $attributes, 'width' ) ) {
			return; // Counts visitors; shows nothing.
		}
		$src  = trim( (string) self::attribute( $attributes, 'src' ) );
		$link = $this->options['upload'] ? call_user_func( $this->options['upload'], $src ) : null;
		$link = $link ?? $this->own_link( $src );
		if ( ! $link ) {
			++$this->pictures_left_out;
			return;
		}
		$this->flush();
		$this->put( 'picture', $link, $alt );
	}

	/**
	 * The way to a picture from any chapter: "/wp-content/uploads/bell.png". Null if it's on another website.
	 *
	 * @param string $src The picture's address.
	 * @return string|null
	 */
	private function own_link( $src ) {
		if ( ! preg_match( '~^(?:(?:https?:)?//([^/?#]+))?(/[^?#]*)(\?[^#]*)?~i', $src, $m ) || false !== strpos( $src, '\\' ) ) {
			return null;
		}
		if ( '' !== $m[1] && strtolower( $m[1] ) !== strtolower( $this->options['host'] ) ) {
			return null;
		}
		$is_file = preg_match( '/\.(?:png|jpe?g|webp|gif|avif|svg)$/i', $m[2] );
		$link    = $m[2] . ( $is_file || empty( $m[3] ) ? '' : $m[3] );
		if ( 0 === strpos( $link, '//' ) ) {
			return null;
		}
		return strtr(
			$link,
			array(
				' ' => '%20',
				'(' => '%28',
				')' => '%29',
			)
		);
	}

	/**
	 * The paragraph being read is complete.
	 */
	private function flush() {
		if ( $this->ruby ) {
			$this->end_reading();
			$this->ruby = null;
		}
		$pieces       = $this->pieces;
		$this->pieces = array();
		$state        = $this->state();
		$plain        = self::plain( $pieces );
		if ( '' === self::trim( $plain ) || self::only_links( $pieces, $plain, $state ) ) {
			return;
		}
		if ( $state['heading'] ) {
			foreach ( $pieces as $k => $piece ) {
				$pieces[ $k ]['text'] = str_replace( self::BR, ' ', $piece['text'] );
				$pieces[ $k ]['b']    = false;
			}
			$plain = self::plain( $pieces );
		} elseif ( ! $this->table && ! $state['quote'] && self::is_scene_break( $plain ) ) {
			$this->put( 'break', '* * *', '' );
			return;
		}
		$text = self::styled( $pieces );
		if ( '' === $text ) {
			return;
		}
		if ( '' !== $this->marker ) {
			$text         = $this->marker . $text;
			$plain        = $this->marker . $plain;
			$this->marker = '';
		}
		if ( $this->table ) {
			$row = count( $this->table['rows'] ) - 1;
			if ( $row >= 0 && $this->table['rows'][ $row ] ) {
				$this->table['rows'][ $row ][ count( $this->table['rows'][ $row ] ) - 1 ][] = array( $text, $plain );
				return;
			}
			$this->put( 'paragraph', $text, $plain ); // Its caption, or words that belong to no cell.
		} elseif ( $state['quote'] ) {
			$this->quote( $text, $plain, $state['quote'] );
		} elseif ( $state['heading'] ) {
			$this->put( 'heading', str_repeat( '#', $state['heading'] ) . ' ' . $text, $plain );
		} else {
			$this->put( 'paragraph', $text, $plain );
		}
	}

	/**
	 * A table becomes a set-apart block: a line for each row, or a paragraph for each one in a table used as a box.
	 */
	private function end_table() {
		$table       = $this->table;
		$this->table = null;
		if ( ! $table ) {
			return;
		}
		$rows = array_filter( $table['rows'], 'array_filter' );
		if ( ! $rows ) {
			return;
		}
		$quote = ++$this->quotes;
		if ( max( array_map( 'count', $rows ) ) < 2 ) {
			foreach ( $rows as $row ) {
				foreach ( $row[0] as list( $text, $plain ) ) {
					$this->quote( $text, $plain, $quote );
				}
			}
			return;
		}
		$lines = array( array(), array() );
		foreach ( $rows as $row ) {
			foreach ( $lines as $k => $unused ) {
				$cells = array();
				foreach ( $row as $cell ) {
					$cells[] = str_replace( array( "\\\n", "\n" ), ' ', implode( ' ', array_column( $cell, $k ) ) );
				}
				$lines[ $k ][] = trim( implode( ' | ', $cells ) );
			}
		}
		$this->quote( implode( "\\\n", $lines[0] ), implode( "\n", $lines[1] ), $quote );
	}

	/**
	 * Add a paragraph to a set-apart block.
	 *
	 * @param string $text  The paragraph.
	 * @param string $plain Its words.
	 * @param int    $quote Which block it belongs to.
	 */
	private function quote( $text, $plain, $quote ) {
		$text = '> ' . str_replace( "\n", "\n> ", $text );
		$last = count( $this->blocks ) - 1;
		if ( $last >= 0 && $this->blocks[ $last ]['quote'] === $quote ) {
			$this->blocks[ $last ]['md']    .= "\n>\n" . $text;
			$this->blocks[ $last ]['plain'] .= "\n" . $plain;
			return;
		}
		$this->put( 'quote', $text, $plain, $quote );
	}

	/**
	 * Add a finished block.
	 *
	 * @param string $type  paragraph, heading, quote, break or picture.
	 * @param string $md    What is written in the file (for a picture, its link).
	 * @param string $plain Its words.
	 * @param int    $quote Which set-apart block it is.
	 */
	private function put( $type, $md, $plain, $quote = 0 ) {
		if ( 'paragraph' === $type ) {
			$md = implode( "\n", array_map( array( __CLASS__, 'escape_line_start' ), explode( "\n", $md ) ) );
		}
		$this->blocks[] = array(
			'type'    => $type,
			'md'      => $md,
			'plain'   => $plain,
			'quote'   => $quote,
			'caption' => $this->state()['caption'],
		);
	}

	/**
	 * The last touches: no title at the top, no scene breaks that separate nothing, a description for every picture.
	 *
	 * @return array
	 */
	private function finish() {
		$titles = array_filter( array_map( array( __CLASS__, 'letters' ), $this->options['titles'] ) );
		$blocks = array();
		foreach ( $this->blocks as $k => $block ) {
			$started = (bool) $blocks;
			if ( ! $started && in_array( self::letters( $block['plain'] ), $titles, true ) ) {
				continue; // Apps show the title themselves (text 2.3).
			}
			if ( 'break' === $block['type'] && ( ! $started || 'break' === end( $blocks )['type'] ) ) {
				continue;
			}
			if ( 'picture' === $block['type'] ) {
				if ( '' === $block['plain'] ) {
					$next           = $this->blocks[ $k + 1 ] ?? null; // Its caption, if it has one.
					$block['plain'] = $next && 'paragraph' === $next['type'] && $next['caption'] ? str_replace( "\n", ' ', $next['plain'] ) : $this->options['picture'];
				}
				$block['md'] = '![' . addcslashes( $block['plain'], '\\]' ) . '](' . $block['md'] . ')';
			}
			$blocks[] = $block;
		}
		while ( $blocks && 'break' === end( $blocks )['type'] ) {
			array_pop( $blocks );
		}
		$paragraphs = array();
		foreach ( $blocks as $block ) {
			if ( ! in_array( $block['type'], array( 'break', 'picture' ), true ) ) {
				$paragraphs[] = $block['plain'];
			}
		}
		return array(
			'text'              => $blocks ? implode( "\n\n", array_column( $blocks, 'md' ) ) . "\n" : '',
			'words'             => self::count_words( implode( "\n", array_column( $blocks, 'plain' ) ) ),
			'paragraphs'        => $paragraphs,
			'pictures_left_out' => $this->pictures_left_out,
		);
	}

	/**
	 * Put styles around the words. Markers touch the words, never the spaces beside them.
	 *
	 * @param array[] $pieces The pieces of a paragraph.
	 * @return string
	 */
	private static function styled( array $pieces ) {
		$runs = array();
		foreach ( $pieces as $piece ) {
			$last = count( $runs ) - 1;
			if ( $last >= 0 && self::same_style( $runs[ $last ], $piece ) ) {
				$runs[ $last ]['text'] .= $piece['text'];
			} else {
				$runs[] = $piece;
			}
		}
		// "*one***two**" can't be told apart from "***": where two styles touch, both keep only what they share.
		for ( $k = 1; isset( $runs[ $k ] ); $k++ ) {
			$before = $runs[ $k - 1 ];
			$run    = $runs[ $k ];
			$stars  = ( $before['b'] || $before['i'] ) && ( $run['b'] || $run['i'] );
			if ( ! $stars && ! ( $before['u'] && $run['u'] ) ) {
				continue;
			}
			if ( preg_match( '/' . self::SPACE . '$/u', $before['text'] ) || preg_match( '/^' . self::SPACE . '/u', $run['text'] ) ) {
				continue;
			}
			foreach ( array( 'b', 'i', 'u' ) as $style ) {
				$run[ $style ] = $before[ $style ] && $run[ $style ];
			}
			$run['text'] = $before['text'] . $run['text'];
			array_splice( $runs, $k - 1, 2, array( $run ) );
			$k = max( 0, $k - 2 );
		}
		$out = '';
		foreach ( $runs as $run ) {
			$stars = $run['b'] && $run['i'] ? '***' : ( $run['b'] ? '**' : ( $run['i'] ? '*' : '' ) );
			$line  = $run['u'] ? '++' : '';
			$text  = self::escape( $run['text'], $run['u'] );
			if ( '' === $stars . $line || '' === self::trim( $text ) ) {
				$out .= $text;
				continue;
			}
			preg_match( '/^(' . self::SPACE . '*)(.*?)(' . self::SPACE . '*)$/su', $text, $m );
			$out .= $m[1] . $stars . $line . $m[2] . $line . $stars . $m[3];
		}
		$out   = strtr(
			preg_replace( '/[ \t\r\n]+/', ' ', $out ),
			array(
				self::OPEN  => '{',
				self::BAR   => '|',
				self::CLOSE => '}',
			)
		);
		$lines = array_map( array( __CLASS__, 'trim' ), explode( self::BR, $out ) );
		// Two line breaks in a row are how some editors write a new paragraph.
		$paragraphs = preg_split( '/\n{2,}/', trim( implode( "\n", $lines ), "\n" ) );
		return implode(
			"\n\n",
			array_map(
				static function ( $p ) {
					return str_replace( "\n", "\\\n", $p );
				},
				$paragraphs
			)
		);
	}

	/**
	 * Do two pieces look the same?
	 *
	 * @param array $a A piece.
	 * @param array $b Another one.
	 * @return bool
	 */
	private static function same_style( array $a, array $b ) {
		return $a['b'] === $b['b'] && $a['i'] === $b['i'] && $a['u'] === $b['u'];
	}

	/**
	 * Characters the format would read as styling show as they were typed (text 6.4).
	 *
	 * @param string $text       The words.
	 * @param bool   $underlined Are they underlined, so inside two plus signs.
	 * @return string
	 */
	private static function escape( $text, $underlined ) {
		$text = str_replace( array( '\\', '*' ), array( '\\\\', '\\*' ), $text );
		$text = $underlined ? str_replace( '+', '\\+', $text ) : str_replace( '++', '\\+\\+', $text );
		return preg_replace( '/\{(?=[^{}|\\\\\n]+\|[^{}|\\\\\n]+\})/u', '\\{', $text );
	}

	/**
	 * The same for the start of a line, where "#", ">", "![" and "---" mean something.
	 *
	 * @param string $line A line.
	 * @return string
	 */
	private static function escape_line_start( $line ) {
		if ( preg_match( '/^(?:#{1,3} |>|!\[)|^-(?: *-){2,} *\\\\?$/', $line ) ) {
			return '\\' . $line;
		}
		return $line;
	}

	/**
	 * A line made only of decoration (***, ~~~, ◆) separates two scenes. WordPress itself turns "---" into "—".
	 *
	 * @param string $plain The words of the paragraph.
	 * @return bool
	 */
	private static function is_scene_break( $plain ) {
		$marks = preg_replace( '/' . self::SPACE . '/u', '', $plain );
		return (bool) preg_match( '/^(?:[*#~•·◆◇♦❖⁂§=_—–\-✦✧★☆❦❧※]{3,40}|[⁂§◆◇♦❖•✦✧★☆❦❧※—–]{1,2})$/u', $marks );
	}

	/**
	 * "Previous | Contents | Next" and other lines that are nothing but links. Apps can't show links in a story,
	 * and have their own way to the next chapter.
	 *
	 * @param array[] $pieces The pieces of a paragraph.
	 * @param string  $plain  Its words.
	 * @param array   $state  The style around it.
	 * @return bool
	 */
	private static function only_links( array $pieces, $plain, array $state ) {
		if ( preg_match( '~^\s*https?://\S+\s*$~i', $plain ) ) {
			return true;
		}
		$linked = '';
		$rest   = '';
		foreach ( $pieces as $piece ) {
			if ( $piece['link'] ) {
				$linked .= $piece['text'] . ' ';
			} else {
				$rest .= $piece['text'] . ' ';
			}
		}
		if ( '' === self::letters( $linked ) || $state['heading'] || mb_strlen( $linked ) > 150 ) {
			return false;
		}
		// The newest chapter often says "Next" without a link.
		$rest = preg_replace( '/\b(?:previous|prev|next|chapters?|table|of|contents?|toc|index|home|first|last|latest)\b/i', '', $rest );
		return '' === self::letters( $rest );
	}

	/**
	 * The words of a paragraph without any styling.
	 *
	 * @param array[] $pieces The pieces.
	 * @return string
	 */
	private static function plain( array $pieces ) {
		$text = implode( '', array_column( $pieces, 'text' ) );
		$text = preg_replace( '/' . self::OPEN . '([^' . self::BAR . ']*)' . self::BAR . '[^' . self::CLOSE . ']*' . self::CLOSE . '/u', '$1', $text );
		$text = preg_replace( '/[ \t\r\n]+/', ' ', $text );
		return str_replace( self::BR, "\n", $text );
	}

	/**
	 * Trim, including no-break and wide spaces.
	 *
	 * @param string $text Some text.
	 * @return string
	 */
	public static function trim( $text ) {
		return preg_replace( '/^' . self::SPACE . '+|' . self::SPACE . '+$/u', '', $text );
	}

	/**
	 * Only the letters and digits, in lower case, to compare two texts whatever their quotation marks and spaces.
	 *
	 * @param string $text Some text.
	 * @return string
	 */
	public static function letters( $text ) {
		return mb_strtolower( (string) preg_replace( '/[^\p{L}\p{N}]+/u', '', $text ), 'UTF-8' );
	}

	/**
	 * How many words (text 1.1).
	 *
	 * @param string $plain Text without styling.
	 * @return int
	 */
	public static function count_words( $plain ) {
		$plain = preg_replace( '/[\s\x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}]+/u', ' ', $plain );
		$wide  = preg_match_all( '/[' . self::WIDE . ']/u', $plain );
		$rest  = preg_replace( '/[' . self::WIDE . ']+/u', ' ', $plain );
		return (int) $wide + (int) preg_match_all( '/[^ ]+/u', $rest );
	}
}
