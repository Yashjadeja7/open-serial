'use strict';
// The plugin in a real WordPress, from the first click to the last, seen from outside the way a reading app sees it.
// Every file it answers with goes through the standard's own checker. How to run it: ../README.md.
// Long novels are in long.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { wordpress, hasWordPress } = require('./wordpress');
const { checkAddress } = require('../../tools/check-address');

const skip = hasWordPress ? false : 'set WP_DIR and WP_SQLITE to test with a real WordPress';
let wp;
let me; // the administrator's browser
let story; // the category's id

const FORM = { action: 'open_serial_save', slug: '', title: 'The Salt Lantern', author: 'Tamsin Vale', summary: 'A bell rings under the marsh.', rating: 'teen', text: 'app', status: 'ongoing', language: 'en', upcoming: '1' };
const PAGE = '/wp-admin/edit.php?page=open-serial';
const at = (file = 'novel.json', slug = 'the-salt-lantern') => `${wp.url}/open-serial/${slug}/${file}`;
const get = async (address, options) => { const r = await fetch(address, { redirect: 'manual', ...options }); return { status: r.status, headers: r.headers, text: await r.text() }; };
const novel = async (slug) => JSON.parse((await get(at('novel.json', slug))).text);
const nonce = async (action) => { const html = await (await me(PAGE)).text(); const form = html.split('<form').find((f) => f.includes(`value="${action}"`)); return /name="_wpnonce" value="([^"]+)"/.exec(form)[1]; };
const save = async (more, visit = me) => visit('/wp-admin/admin-post.php', { form: { ...FORM, category: story, _wpnonce: await nonce('open_serial_save'), ...more } });
const press = async (what, slug = 'the-salt-lantern') => me('/wp-admin/admin-post.php', { form: { action: 'open_serial_do', what, slug, _wpnonce: await nonce('open_serial_do') } });
const q = (v) => JSON.stringify(v).replace(/\$/g, '\\$');
// Add a post the way the editor does. date: days from now.
const post = (title, content, { days = 0, more = '', category = story } = {}) => wp.run(`
  $time = time() + (int) round( ${days} * 86400 );
  return wp_insert_post( array( 'post_title' => ${q(title)}, 'post_content' => ${q(content)}, 'post_status' => 'publish', 'post_category' => array( ${category} ), 'post_date_gmt' => gmdate( 'Y-m-d H:i:s', $time ), 'post_date' => gmdate( 'Y-m-d H:i:s', $time ) ${more} ) );`);
const problems = async (address, options) => (await checkAddress(address, options)).checks.filter((c) => c.level !== 'ok');
const everyFile = async (slug) => { const n = await novel(slug); const all = [JSON.stringify(n)]; for (const e of n.entries) if (e.content) all.push((await get(new URL(e.content, at('novel.json', slug)))).text); return all.join('\n'); };

test('set up a WordPress with the plugin', { skip }, async () => {
  wp = await wordpress();
  me = await wp.login();
  story = wp.run(`return wp_insert_term( 'Salt Lantern', 'category' )['term_id'];`);
});
test.after(() => wp && wp.stop());

test('before anything is chosen, the website is as it was', { skip }, async () => {
  assert.ok(!(await get(`${wp.url}/`)).text.includes('openserial'));
  assert.equal((await get(at())).status, 404);
  assert.ok((await (await me(PAGE)).text()).includes('Publish to reading apps'));
});

test('one button turns a category into a novel every app can open', { skip }, async () => {
  post('Chapter 1: Low Tide', '<!-- wp:paragraph --><p>The bell rang <em>twice</em>.</p><!-- /wp:paragraph --><!-- wp:separator --><hr class="wp-block-separator"/><!-- /wp:separator --><!-- wp:paragraph --><p>Ilse ran.</p><!-- /wp:paragraph -->', { days: -20 });
  post('Chapter 2: The Second Path', "She said \"no\" -- and meant it.\n\nThe mud held.\nBarely.\n\n[gallery ids='99']\n\n<a href='/chapter-1'>Previous</a> | Next", { days: -13, more: `, 'post_excerpt' => 'Ilse finds the posts.'` });
  post('Not a chapter', '<p>About me.</p>', { days: -5, category: 1 });
  const r = await save({});
  assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /done=new/);
  const n = await novel();
  assert.deepEqual(n.entries.map(({ number, title, access, content, word_count, summary }) => ({ number, title, access, content, word_count, summary })), [
    { number: 1, title: 'Low Tide', access: 'free', content: n.entries[0].id + '.md', word_count: 6, summary: undefined },
    { number: 2, title: 'The Second Path', access: 'free', content: n.entries[1].id + '.md', word_count: 11, summary: 'Ilse finds the posts.' },
  ]);
  assert.equal(n.self, at());
  assert.match(n.id, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.equal((await get(at(n.entries[0].content))).text, 'The bell rang *twice*.\n\n* * *\n\nIlse ran.\n');
  assert.equal((await get(at(n.entries[1].content))).text, 'She said “no” — and meant it.\n\nThe mud held.\\\nBarely.\n');
  assert.deepEqual(await problems(at()), []);
});

test('every page readers know leads to it: category, chapter, front page', { skip }, async () => {
  const first = wp.run(`return get_permalink( get_posts( array( 'category' => ${story}, 'order' => 'ASC' ) )[0] );`);
  for (const page of [`${wp.url}/category/salt-lantern/`, first, `${wp.url}/`]) assert.deepEqual(await problems(page), [], page);
  // Without the slash at the end WordPress sends people on, and that step has to let apps through as well.
  assert.deepEqual(await problems(`${wp.url}/category/salt-lantern`), []);
  const other = await get(wp.run(`return get_permalink( get_page_by_path( 'not-a-chapter', OBJECT, 'post' ) );`));
  assert.ok(!other.text.includes('openserial'));
  assert.equal(other.headers.get('access-control-allow-origin'), null);
});

test('it answers the way apps ask: unchanged, only the headers, may I?', { skip }, async () => {
  const r = await get(at());
  assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(r.headers.get('cache-control'), 'public, max-age=60');
  for (const etag of [r.headers.get('etag'), `W/${r.headers.get('etag')}`, r.headers.get('etag').replace(/"$/, '-gzip"')]) assert.equal((await get(at(), { headers: { 'if-none-match': etag } })).status, 304, etag);
  assert.equal((await get(at(), { headers: { 'if-modified-since': r.headers.get('last-modified') } })).status, 304);
  assert.equal((await get(at(), { headers: { 'if-none-match': '"old"' } })).status, 200);
  const head = await get(at(), { method: 'HEAD' });
  assert.deepEqual([head.status, head.text, head.headers.get('etag')], [200, '', r.headers.get('etag')]);
  const options = await get(at(), { method: 'OPTIONS' });
  assert.deepEqual([options.status, options.headers.get('access-control-allow-origin')], [204, '*']);
  assert.equal((await get(at(), { method: 'POST' })).status, 405);
  for (const wrong of ['nothing.json', 'post-999.md', 'novel.json.sig', 'archive-001.json']) {
    const w = await get(at(wrong));
    assert.deepEqual([wrong, w.status, w.headers.get('access-control-allow-origin')], [wrong, 404, '*']);
  }
  assert.equal((await get(at('novel.json', 'another'))).status, 404);
});

test('a planned post: only its day is known, and it comes out by itself', { skip }, async () => {
  const id = post('Chapter 3: The Secret Twist', '<p>The keeper is her father.</p>', { days: 7 });
  const n = await novel();
  assert.equal(n.entries.length, 2);
  assert.equal(n.upcoming.length, 1);
  assert.deepEqual(Object.keys(n.upcoming[0]), ['published', 'id']);
  assert.ok(!/Secret|father/.test(await everyFile()));
  assert.equal((await get(at(`${n.upcoming[0].id}.md`))).status, 404);
  assert.deepEqual(await problems(at()), []);
  // Its time comes. WordPress publishes it with its own clock.
  wp.run(`global $wpdb; $t = gmdate( 'Y-m-d H:i:s', time() - 5 ); $wpdb->update( $wpdb->posts, array( 'post_date' => $t, 'post_date_gmt' => $t ), array( 'ID' => ${id} ) ); clean_post_cache( ${id} ); check_and_publish_future_post( ${id} );`);
  const after = await novel();
  assert.deepEqual([after.entries.length, after.entries[2].title, after.entries[2].id, after.upcoming], [3, 'The Secret Twist', n.upcoming[0].id, undefined]);
  assert.deepEqual(await problems(at()), []);
});

test('an author can keep the planned days to themselves', { skip }, async () => {
  const id = post('Chapter 4', '<p>Later.</p>', { days: 7 });
  await save({ slug: 'the-salt-lantern', upcoming: '' });
  assert.equal((await novel()).upcoming, undefined);
  await save({ slug: 'the-salt-lantern' });
  assert.equal((await novel()).upcoming.length, 1);
  wp.run(`wp_delete_post( ${id}, true );`);
});

test('nobody gets a word that a visitor of the website doesn’t get', { skip }, async () => {
  const long = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i} of the story goes on for a while.</p>`).join('');
  const before = (await novel()).entries.length;
  const word = 'xyzzy';
  const password = post('With a password', `<p>${word} one</p>`, { more: `, 'post_password' => 'pw', 'post_excerpt' => '${word} teaser'` });
  const member = post('For members', `<p>A taste.</p>${long}<p>${word} two</p>`);
  const lastLine = post('Only the end is closed', `${long}[members]<p>${word} three</p>[/members]`);
  const whole = post('All of it is closed', `[members]${long}<p>${word} four</p>[/members]`);
  const breaks = post('Another plugin breaks', `<p>${word} five</p>`);
  const hidden = ['draft', 'private', 'pending'].map((s) => post(`A ${s}`, `<p>${word} six</p>`, { more: `, 'post_status' => '${s}'` }).toString());
  wp.run(`update_option( 'members_only', array( ${member} ) ); update_option( 'breaks_on', ${breaks} );`);
  const everything = await everyFile();
  assert.ok(!everything.includes(word), 'the words are in none of the files');
  const n = await novel();
  const by = Object.fromEntries(n.entries.slice(before).map((e) => [e.title, e]));
  assert.deepEqual(Object.keys(by), ['With a password', 'For members', 'Only the end is closed', 'All of it is closed', 'Another plugin breaks']);
  for (const title of ['With a password', 'For members', 'All of it is closed', 'Another plugin breaks']) {
    assert.equal(by[title].access, 'locked', title);
    assert.equal(by[title].content, undefined);
    assert.ok(by[title].page.startsWith(wp.url), 'apps can say where to read it');
    const text = await get(at(`${by[title].id}.md`));
    assert.deepEqual([text.status, text.text.includes(word)], [403, false]);
  }
  assert.equal(by['Only the end is closed'].access, 'free');
  assert.match((await get(at(by['Only the end is closed'].content))).text, /Join to read this\.\n$/);
  for (const id of hidden) assert.equal((await get(at(`post-${id}.md`))).status, 404);
  assert.deepEqual(await problems(at(), { all: true }), []);

  // Even the author's own browser gets what a stranger gets: the answer may be kept for others.
  assert.equal((await me(`/open-serial/the-salt-lantern/${by['For members'].id}.md`)).status, 403);

  // The list of posts says why.
  const list = await (await me(`/wp-admin/edit.php?cat=${story}`)).text();
  for (const why of ['it has a password', 'visitors don’t get all of its text', 'another plugin failed']) assert.ok(list.includes(why), why);
  wp.run(`foreach ( array( ${password}, ${lastLine}, ${whole}, ${breaks}, ${hidden} ) as $id ) { wp_delete_post( $id, true ); } update_option( 'breaks_on', 0 );`);
});

test('a chapter that is closed later is closed at once, and one that opens is open', { skip }, async () => {
  const n = await novel();
  const open = n.entries[0];
  const member = n.entries.find((e) => e.title === 'For members');
  assert.equal((await get(at(open.content))).status, 200);
  // The membership plugin's own setting: no post changes, so nothing tells this plugin about it.
  wp.run(`update_option( 'members_only', array( (int) ${open.id.replace('post-', '')} ) );`);
  assert.equal((await get(at(open.content))).status, 403);
  assert.equal((await novel()).entries[0].access, 'locked');
  assert.equal((await get(at(`${member.id}.md`))).status, 200);
  assert.equal((await novel()).entries.find((e) => e.id === member.id).access, 'free');
  wp.run(`update_option( 'members_only', array() ); wp_delete_post( ${member.id.replace('post-', '')}, true );`);
  assert.equal((await get(at(open.content))).status, 200);
  assert.equal((await novel()).entries[0].access, 'free');
});

test('a website that is closed to visitors is closed to apps', { skip }, async () => {
  wp.run(`update_option( 'closed_site', 1 );`);
  assert.equal((await get(at())).status, 302);
  assert.equal((await get(at('post-1.md'))).status, 302);
  wp.run(`update_option( 'closed_site', 0 );`);
  assert.equal((await get(at())).status, 200);
});

test('edits, forgotten chapters and deleted ones: ids and numbers stay', { skip }, async () => {
  const before = await novel();
  const numbers = (n) => n.entries.map((e) => [e.id, e.number]);
  const second = before.entries[1].id.replace('post-', '');
  assert.equal(before.entries[1].updated, undefined);
  wp.run(`wp_update_post( array( 'ID' => ${second}, 'post_content' => '<p>She said yes.</p>', 'post_title' => 'Chapter 2: Renamed' ) );`);
  let n = await novel();
  assert.deepEqual(numbers(n), numbers(before));
  assert.equal(n.entries[1].title, 'Renamed');
  assert.ok(Date.parse(n.entries[1].updated) > Date.parse(n.entries[1].published));
  assert.ok(Date.parse(n.updated) >= Date.parse(before.updated));
  assert.equal((await get(at(n.entries[1].content))).text, 'She said yes.\n');
  const between = post('The Gate', '<p>A gate.</p>', { days: -10 });
  n = await novel();
  assert.deepEqual(n.entries.map((e) => e.number), [1, 2, 2.5, 3]);
  wp.run(`wp_trash_post( ${second} );`);
  assert.deepEqual((await novel()).entries.map((e) => e.number), [1, 2.5, 3]);
  assert.equal((await get(at(`post-${second}.md`))).status, 404);
  wp.run(`wp_untrash_post( ${second} ); wp_publish_post( ${second} ); wp_delete_post( ${between}, true );`);
  assert.deepEqual(numbers(await novel()), numbers(before));
});

test('nothing changed, so “updated” doesn’t either', { skip }, async () => {
  const before = (await novel()).updated;
  await new Promise((r) => { setTimeout(r, 1100); });
  wp.run(`Open_Serial_Files::forget();`);
  assert.equal((await novel()).updated, before);
});

test('the box beside a post: side story, announcement, not for apps, a number of its own', { skip }, async () => {
  const id = post('Pell’s day', '<p>He slept.</p>');
  const edit = await (await me(`/wp-admin/post.php?post=${id}&action=edit`)).text();
  const box = /name="open_serial_box" value="([^"]+)"/.exec(edit)[1];
  const main = /name="_wpnonce" value="([^"]+)"/.exec(edit)[1];
  const choose = (type, number, nonces = {}) => me('/wp-admin/post.php', { form: { action: 'editpost', post_ID: id, post_type: 'post', post_title: 'Pell’s day', content: '<p>He slept.</p>', post_status: 'publish', 'post_category[]': story, _wpnonce: main, open_serial_box: box, open_serial_type: type, open_serial_number: number, ...nonces } });
  const entry = async () => (await novel()).entries.find((e) => e.id === `post-${id}`);
  assert.equal((await entry()).number, 3.5, 'the titles say their numbers and this one doesn’t');
  await choose('extra', '');
  assert.deepEqual([(await entry()).type, (await entry()).label], ['extra', 'Side story']);
  await choose('extra', '2,5');
  assert.equal((await entry()).number, 2.5);
  assert.deepEqual(await problems(at()), []);
  await choose('notice', '');
  assert.deepEqual([(await entry()).type, (await entry()).number], ['notice', undefined]);
  assert.deepEqual(await problems(at()), []);
  await choose('', '7', { open_serial_box: 'wrong' });
  assert.equal((await entry()).type, 'notice', 'a form from somewhere else changes nothing');
  await choose('skip', '');
  assert.equal(await entry(), undefined);
  assert.equal((await get(at(`post-${id}.md`))).status, 404);
  wp.run(`wp_delete_post( ${id}, true );`);
});

test('a copied post is a chapter of its own', { skip }, async () => {
  await novel();
  const id = wp.run(`$old = get_posts( array( 'category' => ${story}, 'order' => 'ASC' ) )[0];
    $new = wp_insert_post( array( 'post_title' => 'Copy', 'post_content' => 'Copied.', 'post_status' => 'publish', 'post_category' => array( ${story} ) ) );
    update_post_meta( $new, '_open_serial', array_diff_key( get_post_meta( $old->ID, '_open_serial', true ), array( 'numbers' => 1, 'seen' => 1 ) ) ); Open_Serial_Files::forget(); return $new;`);
  const n = await novel();
  assert.equal(new Set(n.entries.map((e) => e.id)).size, n.entries.length);
  assert.equal(n.entries.at(-1).id, `post-${id}`);
  assert.equal((await get(at(n.entries.at(-1).content))).text, 'Copied.\n');
  assert.notEqual((await get(at(n.entries[0].content))).text, 'Copied.\n');
  wp.run(`wp_delete_post( ${id}, true );`);
});

test('an author whose readers should come to the website', { skip }, async () => {
  await save({ slug: 'the-salt-lantern', text: 'site' });
  const n = await novel();
  assert.ok(n.entries.length >= 3 && n.entries.every((e) => e.access === 'locked' && e.page && !e.content));
  assert.equal((await get(at(`${n.entries[0].id}.md`))).status, 403);
  assert.deepEqual(await problems(at()), []);
  await save({ slug: 'the-salt-lantern' });
});

test('pictures: apps in a browser get them, without where they were taken, and only the ones they were told about', { skip }, async () => {
  const [id, secret] = wp.run(`
    $im = imagecreatetruecolor( 1200, 800 ); imagefilledrectangle( $im, 0, 0, 600, 800, imagecolorallocate( $im, 200, 30, 30 ) ); ob_start(); imagejpeg( $im ); $jpg = ob_get_clean();
    $jpg = substr( $jpg, 0, 2 ) . "\\xFF\\xFE" . pack( 'n', 13 ) . 'GPS 12.9716' . substr( $jpg, 2 );
    $add = function ( $name, $bytes ) { $f = wp_upload_bits( $name, null, $bytes ); $id = wp_insert_attachment( array( 'post_mime_type' => 'image/jpeg', 'post_status' => 'inherit', 'post_title' => $name ), $f['file'] ); require_once ABSPATH . 'wp-admin/includes/image.php'; wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $f['file'] ) ); return $id; };
    $a = $add( 'low tide (1).jpg', $jpg ); $b = $add( 'the-twist.jpg', $jpg );
    $full = wp_get_attachment_url( $a ); $small = wp_get_attachment_image_url( $a, 'medium' ); $old = str_replace( 'http://localhost', 'https://www.localhost', $full );
    $closed = wp_get_upload_dir()['basedir'] . '/shop'; mkdir( $closed ); file_put_contents( "$closed/.htaccess", 'deny from all' ); file_put_contents( "$closed/bought.jpg", $jpg );
    file_put_contents( wp_get_upload_dir()['basedir'] . '/map.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>' ); $base = wp_get_upload_dir()['baseurl'];
    $post = wp_insert_post( array( 'post_title' => 'Pictures', 'post_status' => 'publish', 'post_category' => array( ${story} ), 'post_content' => "<p>Look.</p><p><img src='$full' alt='The tide'></p><p><img src='$small'></p><p><img src='$old'></p><p><img src='$base/shop/bought.jpg'></p><p><img src='$base/map.svg'></p><p><img src='https://elsewhere.example/a.png'></p>" ) );
    return array( $post, wp_get_attachment_url( $b ) );`);
  const chapter = at(`post-${id}.md`);
  const text = (await get(chapter)).text;
  const links = [...text.matchAll(/!\[([^\]]*)\]\((\S+)\)/g)].map((m) => [m[1], m[2]]);
  assert.equal(links.length, 4, text);
  assert.deepEqual(links.map((l) => l[0]), ['The tide', 'Picture', 'Picture', 'Picture']);
  assert.equal(links[0][1], links[2][1], 'an address from before the website moved is the same picture');
  assert.equal(links[3][1], '/wp-content/uploads/shop/bought.jpg', 'a folder the web server closes stays its business');
  for (const [, link] of links.slice(0, 2)) {
    const r = await fetch(new URL(link, chapter));
    const bytes = Buffer.from(await r.arrayBuffer());
    assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('access-control-allow-origin'), r.headers.get('cache-control')], [200, 'image/jpeg', '*', 'public, max-age=86400']);
    assert.ok(bytes.length > 1000 && !bytes.includes('GPS'));
    assert.equal((await get(new URL(link, chapter), { headers: { 'if-none-match': r.headers.get('etag') } })).status, 304);
    assert.deepEqual(wp.run(`$i = getimagesizefromstring( base64_decode( '${bytes.toString('base64')}' ) ); return array( $i['mime'], imagecreatefromstring( base64_decode( '${bytes.toString('base64')}' ) ) !== false );`), ['image/jpeg', true]);
  }
  assert.ok((await fetch(wp.run(`return wp_get_attachment_url( get_page_by_path( 'low-tide-1-jpg', OBJECT, 'attachment' )->ID );`)).then(async (r) => Buffer.from(await r.arrayBuffer()))).includes('GPS'), 'the website’s own copy is as it was');
  // A picture nobody has published yet can't be asked for, nor any other file.
  const sign = links[0][1].match(/-([0-9a-f]{16})\.jpg$/)[1];
  const ask = (file, type = 'jpg') => get(`${wp.url}/?open_serial_picture=${Buffer.from(file).toString('base64url')}-${sign}.${type}`);
  for (const file of [secret.split('/uploads/')[1], '../../wp-config.php', '../../wp-config.php\0.jpg', 'map.svg']) assert.equal((await ask(file)).status, 404, file);
  assert.equal((await get(`${wp.url}/?open_serial_picture=nonsense`)).status, 404);
  assert.ok((await (await me(`/wp-admin/edit.php?cat=${story}`)).text()).includes('2 pictures are missing in apps'));
  assert.deepEqual(await problems(at(), { all: true }), []);
  wp.run(`wp_delete_post( ${id}, true );`);
});

test('everything the form can say arrives, and nothing in it can do harm', { skip }, async () => {
  const cover = wp.run(`$f = wp_upload_bits( 'cover.png', null, base64_decode( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' ) );
    $id = wp_insert_attachment( array( 'post_mime_type' => 'image/png', 'post_title' => 'x', 'post_status' => 'inherit' ), $f['file'] ); require_once ABSPATH . 'wp-admin/includes/image.php'; wp_update_attachment_metadata( $id, wp_generate_attachment_metadata( $id, $f['file'] ) ); return $id;`);
  const page = wp.run(`return wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'My book' ) );`);
  await save({ slug: 'the-salt-lantern', title: `"Salt" & <b>Lantern</b>'s \\ end`, author: '<script>alert(1)</script>Tamsin', tags: 'Slow Burn, fantasy,, Fantasy', 'warnings[]': 'death', status: 'completed', language: 'de_DE_formal', cover, page, link: '1' });
  const n = await novel();
  assert.equal(n.title, `"Salt" & Lantern's \\ end`);
  assert.equal(n.authors[0].name, 'Tamsin');
  assert.deepEqual([n.tags, n.warnings, n.status, n.language, n.rating], [['slow-burn', 'fantasy'], ['death'], 'completed', 'de-DE', 'teen']);
  assert.equal(n.page, `${wp.url}/my-book/`);
  assert.match(n.cover_alt, /Salt/);
  const picture = await fetch(n.cover);
  assert.deepEqual([picture.status, picture.headers.get('content-type'), picture.headers.get('access-control-allow-origin')], [200, 'image/png', '*']);
  assert.deepEqual(await problems(at()), []);
  assert.deepEqual(await problems(`${wp.url}/my-book/`), []);
  const settings = await (await me(PAGE)).text();
  assert.ok(settings.includes('&quot;Salt&quot; &amp; Lantern&#039;s \\ end'));
  // The link below a chapter opens that very chapter.
  const chapter = await get(wp.run(`return get_permalink( ${n.entries[0].id.replace('post-', '')} );`));
  assert.ok(chapter.text.includes(`#/open?link=${encodeURIComponent(`${at()}#entry=${n.entries[0].id}`)}`));
  assert.ok(!(await get(`${wp.url}/`)).text.includes('open-serial-link'));
  assert.ok(!(await get(at(n.entries[0].content))).text.includes('in an app'));
  await save({ slug: 'the-salt-lantern' });
});

test('what is missing is asked for, and what was typed is still there', { skip }, async () => {
  const other = wp.run(`return wp_insert_term( 'Other', 'category' )['term_id'];`);
  for (const [more, says] of [[{ rating: '' }, 'Choose who the story is for'], [{ title: ' ' }, 'needs a title'], [{ category: -1 }, 'Choose the category'], [{ category: story }, 'already is the novel']]) {
    await save({ category: other, title: 'Typed Already', ...more });
    const html = await (await me(PAGE)).text();
    assert.ok(html.includes(says), says);
    if (!more.title) assert.ok(html.includes('value="Typed Already"'));
  }
  assert.equal(wp.run(`return count( Open_Serial_Novels::all() );`), 1);
});

test('only an administrator changes a novel, and only from the dashboard', { skip }, async () => {
  wp.run(`wp_insert_user( array( 'user_login' => 'eve', 'user_pass' => 'secret', 'role' => 'editor' ) );`);
  const eve = await wp.login('eve');
  assert.equal((await eve(PAGE)).status, 403);
  const before = await novel();
  await save({ slug: 'the-salt-lantern', title: 'Mine now', _wpnonce: 'wrong' });
  await eve('/wp-admin/admin-post.php', { form: { ...FORM, category: story, slug: 'the-salt-lantern', title: 'Mine now', _wpnonce: await nonce('open_serial_save') } });
  await get(`${wp.url}/wp-admin/admin-post.php`, { method: 'POST', body: new URLSearchParams({ ...FORM, title: 'Mine now' }) });
  assert.deepEqual(await novel(), before);
});

test('a second novel, with a title no address can be made from', { skip }, async () => {
  const cat = wp.run(`return wp_insert_term( '塩の灯', 'category' )['term_id'];`);
  const child = wp.run(`return wp_insert_term( '第一部', 'category', array( 'parent' => ${cat} ) )['term_id'];`);
  post('第1話　鐘', '<p>　<ruby>鐘<rt>かね</rt></ruby>が鳴った。</p>', { category: cat, days: -3 });
  post('第2話　泥', '<p>泥の道。</p>', { category: child, days: -2 });
  await save({ category: cat, title: '塩の灯', language: 'ja' });
  const slug = `novel-${cat}`;
  const n = await novel(slug);
  assert.deepEqual(n.entries.map((e) => [e.number, e.title, e.word_count]), [[1, '鐘', 6], [2, '泥', 4]]);
  assert.equal((await get(at(n.entries[0].content, slug))).text, '{鐘|かね}が鳴った。\n');
  assert.deepEqual(await problems(at('novel.json', slug)), []);
  // A chapter of one novel can't be read at the address of another.
  assert.equal((await get(at(n.entries[0].content))).status, 404);
  assert.equal((await get(`${wp.url}/`)).text.match(/vnd\.openserial/g).length, 2);
});

test('taken out, put back, deleted', { skip }, async () => {
  const before = await novel();
  await press('gone');
  const gone = await novel();
  assert.deepEqual([gone.gone, gone.entries, gone.id], [true, [], before.id]);
  assert.deepEqual(await problems(at()), []);
  assert.equal((await get(at(before.entries[0].content))).status, 404);
  assert.ok(!(await get(`${wp.url}/category/salt-lantern/`)).text.includes('vnd.openserial'));
  await press('back');
  const back = await novel();
  assert.deepEqual([back.id, back.entries], [before.id, before.entries]);
  await press('delete', `novel-0`); // not one of ours
  assert.equal((await get(at())).status, 200);
});

test('a web host that keeps /open-serial/… for itself: the other kind of address', { skip }, async () => {
  const pretty = at();
  assert.equal((await get(`${wp.url}/?open_serial=the-salt-lantern/novel.json`)).headers.get('location'), pretty);
  await press('plain');
  const plain = `${wp.url}/?open_serial=the-salt-lantern/novel.json`;
  const n = JSON.parse((await get(plain)).text);
  assert.equal(n.self, plain);
  assert.deepEqual(await problems(plain, { all: true }), []);
  assert.deepEqual(await problems(`${wp.url}/category/salt-lantern/`), []);
  // The same without pretty addresses anywhere on the website.
  wp.run(`delete_option( 'open_serial_plain_addresses' ); global $wp_rewrite; $wp_rewrite->set_permalink_structure( '' );`);
  assert.deepEqual(await problems(plain, { all: true }), []);
  assert.deepEqual(await problems(`${wp.url}/?cat=${story}`), []);
  wp.run(`global $wp_rewrite; $wp_rewrite->set_permalink_structure( '/%postname%/' ); flush_rewrite_rules();`);
  assert.equal((await novel()).self, pretty);
});

test('addresses other plugins made WordPress forget come back', { skip }, async () => {
  wp.run(`$r = get_option( 'rewrite_rules' ); unset( $r[ Open_Serial_Files::RULE ] ); update_option( 'rewrite_rules', $r );`);
  assert.equal((await get(at())).status, 404);
  await me(PAGE);
  assert.equal((await get(at())).status, 200);
});

test('nothing it does leaves a warning in the log', { skip }, () => {
  const lines = wp.log().split('\n').filter((l) => /open-serial/.test(l.replaceAll(wp.dir, '')) || /PHP (Fatal|Parse|Deprecated|Notice)/.test(l));
  // The database plugin, and an old WordPress in a new PHP, have warnings of their own.
  assert.deepEqual(lines.filter((l) => !/sqlite-database-integration|get_class\(\) without arguments/.test(l)), []);
});

test('switched off it keeps everything, deleted it leaves nothing behind', { skip }, async () => {
  const before = await novel();
  wp.run(`require_once ABSPATH . 'wp-admin/includes/plugin.php'; deactivate_plugins( 'open-serial/open-serial.php' );`);
  assert.equal((await get(at())).status, 404);
  assert.equal((await get(`${wp.url}/`)).status, 200);
  wp.run(`require_once ABSPATH . 'wp-admin/includes/plugin.php'; activate_plugin( 'open-serial/open-serial.php' );`);
  assert.deepEqual((await novel()).entries, before.entries);
  const left = wp.run(`require_once ABSPATH . 'wp-admin/includes/plugin.php'; require_once ABSPATH . 'wp-admin/includes/file.php'; deactivate_plugins( 'open-serial/open-serial.php' ); uninstall_plugin( 'open-serial/open-serial.php' ); global $wpdb;
    return array( $wpdb->get_col( "SELECT option_name FROM $wpdb->options WHERE option_name LIKE '%open_serial%'" ), $wpdb->get_col( "SELECT DISTINCT meta_key FROM $wpdb->postmeta WHERE meta_key LIKE '%open_serial%'" ), wp_count_posts()->publish > 3 );`);
  assert.deepEqual(left, [[], [], true]);
});
