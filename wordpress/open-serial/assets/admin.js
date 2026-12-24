/* Posts → Reading apps: asks for each novel the way an app would, and says in plain words what comes back. */
( function () {
	'use strict';
	const { __, _n, sprintf } = wp.i18n;

	// ---------- can apps open it? ----------

	// One line with a sign in front, and a list under it if there is one.
	function line( box, sign, text, list ) {
		const p = document.createElement( 'p' );
		const icon = document.createElement( 'span' );
		icon.className = 'dashicons dashicons-' + sign;
		icon.setAttribute( 'aria-hidden', 'true' );
		p.append( icon, ' ', ...[].concat( text ) );
		box.append( p );
		if ( list && list.length ) {
			const ul = document.createElement( 'ul' );
			for ( const item of list ) {
				const li = document.createElement( 'li' );
				li.textContent = item;
				ul.append( li );
			}
			box.append( ul );
		}
	}

	function names( entries ) {
		const shown = entries.slice( 0, 5 ).map( ( e ) => e.title );
		if ( entries.length > shown.length ) {
			/* translators: %d: how many more chapters. */
			shown.push( sprintf( _n( 'and %d more', 'and %d more', entries.length - shown.length, 'open-serial' ), entries.length - shown.length ) );
		}
		return shown;
	}

	function link( address, text ) {
		const a = document.createElement( 'a' );
		a.href = address;
		a.textContent = text;
		return a;
	}

	async function check( box ) {
		const address = box.dataset.address;
		const bad = ( ...text ) => { box.replaceChildren(); line( box, 'dismiss', text ); };
		if ( ! /^https:/.test( address ) && ! /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test( address ) ) {
			return bad( __( 'Your website has no secure address (https) yet, and apps only open those. Most web hosts turn it on for free.', 'open-serial' ) );
		}
		let answer;
		let novel;
		try {
			// Without the login, so this sees what a stranger sees.
			answer = await fetch( address, { credentials: 'omit', cache: 'no-cache' } );
		} catch ( e ) {
			return bad( 'http:' === location.protocol && /^https:/.test( address )
				? __( 'Your website didn’t answer at its secure address (https), and apps only open those. Most web hosts turn it on for free.', 'open-serial' )
				: __( 'Your website didn’t answer at the address below. Try again in a minute.', 'open-serial' ) );
		}
		try {
			novel = JSON.parse( await answer.text() );
		} catch ( e ) {
			novel = null;
		}
		if ( ! novel || 'novel' !== novel.kind ) {
			const other = box.parentNode.querySelector( '.open-serial-other-address' );
			if ( 404 === answer.status && other ) {
				other.hidden = false;
				return bad( __( 'Your web host keeps this kind of address for itself, so apps find nothing. Another kind works on every host. Nobody can have followed your novel yet, so nothing is lost.', 'open-serial' ) );
			}
			return bad( answer.ok
				? __( 'Apps get a web page instead of your novel. Is your website closed to visitors, with a login or a “coming soon” page?', 'open-serial' )
				/* translators: %d: an error number, such as 500. */
				: sprintf( __( 'Your website answers with error %d, so apps can’t open the novel. A security plugin may be in the way.', 'open-serial' ), answer.status ) );
		}
		box.replaceChildren();
		if ( '*' !== answer.headers.get( 'access-control-allow-origin' ) ) {
			line( box, 'dismiss', __( 'Your web host takes away the permission apps need to read the novel (the header “Access-Control-Allow-Origin: *”). Ask it to leave that header in place for addresses with “open-serial” in them.', 'open-serial' ) );
			return;
		}

		const chapters = novel.entries.filter( ( e ) => 'number' in e );
		const count = novel.total_chapters || chapters.length;
		if ( ! count ) {
			line( box, 'warning', __( 'Apps can open it, but it has no chapters yet. The first post in its category will be one.', 'open-serial' ) );
			return;
		}
		/* translators: %s: how many chapters. */
		line( box, 'yes-alt', sprintf( _n( 'Apps can open it. It has %s chapter.', 'Apps can open it. It has %s chapters.', count, 'open-serial' ), count.toLocaleString() ) );
		const closed = chapters.filter( ( e ) => 'locked' === e.access );
		if ( closed.length && 'app' === box.dataset.text ) {
			line( box, 'warning', [
				/* translators: %d: how many chapters. */
				sprintf( _n( '%d chapter can only be read on your website, because visitors don’t get its text there:', '%d chapters can only be read on your website, because visitors don’t get their text there:', closed.length, 'open-serial' ), closed.length ),
			], names( closed ) );
			box.append( link( box.dataset.posts, __( 'See why, in the list of posts', 'open-serial' ) ) );
		}
		const seen = new Map();
		const twice = [];
		for ( const e of chapters ) {
			if ( seen.has( e.number ) ) {
				twice.push( { title: e.number + ': ' + seen.get( e.number ) + ' / ' + e.title } );
			}
			seen.set( e.number, e.title );
		}
		if ( twice.length ) {
			line( box, 'warning', __( 'Some chapters have the same number. You can change it beside each post:', 'open-serial' ), names( twice ) );
		}
	}
	document.querySelectorAll( '.open-serial-state' ).forEach( check );

	// ---------- the form ----------

	document.addEventListener( 'click', ( event ) => {
		const copy = event.target.closest( '.open-serial [data-copy]' );
		if ( copy ) {
			const field = document.getElementById( copy.dataset.copy );
			field.select();
			// Browsers only offer the clipboard on secure addresses.
			const done = navigator.clipboard ? navigator.clipboard.writeText( field.value ) : Promise.resolve( document.execCommand( 'copy' ) );
			done.then( () => { copy.textContent = __( 'Copied', 'open-serial' ); }, () => {} );
			return;
		}
		const cover = event.target.closest( '.open-serial-cover' );
		if ( ! cover || ! event.target.closest( 'button' ) ) {
			return;
		}
		const show = ( id, address ) => {
			cover.querySelector( 'input' ).value = id;
			const img = cover.querySelector( 'img' );
			img.hidden = ! id;
			img.toggleAttribute( 'src', !! id );
			if ( id ) {
				img.src = address;
			}
			cover.querySelector( '[data-remove]' ).hidden = ! id;
		};
		if ( event.target.closest( '[data-remove]' ) ) {
			show( 0, '' );
			cover.querySelector( '[data-choose]' ).focus();
			return;
		}
		const frame = wp.media( { title: __( 'Choose a cover', 'open-serial' ), library: { type: [ 'image/jpeg', 'image/png', 'image/webp', 'image/gif' ] }, multiple: false, button: { text: __( 'Use this picture', 'open-serial' ) } } );
		frame.on( 'select', () => {
			const picture = frame.state().get( 'selection' ).first().toJSON();
			show( picture.id, ( picture.sizes && picture.sizes.medium || picture ).url );
		} );
		frame.open();
	} );

	document.addEventListener( 'submit', ( event ) => {
		const sure = event.target.dataset.sure;
		if ( sure && ! window.confirm( sure ) ) { // eslint-disable-line no-alert
			event.preventDefault();
		}
	} );

	// A category's name is a good first title.
	document.querySelectorAll( '.open-serial select[name="category"]' ).forEach( ( select ) => {
		const title = select.form.querySelector( 'input[name="title"]' );
		const suggest = () => {
			if ( ! title.value || title.value === title.dataset.suggested ) {
				const name = Number( select.value ) > 0 ? select.selectedOptions[ 0 ].text.replace( /\s*\(\d[\d.,]*\)\s*$/, '' ).trim() : '';
				title.value = name;
				title.dataset.suggested = name;
			}
		};
		if ( ! select.form.querySelector( 'input[name="slug"]' ).value ) {
			suggest();
			select.addEventListener( 'change', suggest );
		}
	} );
} )();
