'use strict';
// A novel of 700 chapters in a real WordPress: small files, fast answers, archives that stay as they are.
const test = require('node:test');
const assert = require('node:assert/strict');
const { wordpress, hasWordPress } = require('./wordpress');
const { checkAddress } = require('../../tools/check-address');
const { validate } = require('../../tools/lib/schemas');
const rules = require('../../tools/lib/rules');

const skip = hasWordPress ? false : 'set WP_DIR and WP_SQLITE to test with a real WordPress';
let wp;
let long;
const read = async (address = long) => { const start = Date.now(); const r = await fetch(address); const file = JSON.parse(await r.text()); return { file, took: Date.now() - start }; };
const pause = () => new Promise((r) => { setTimeout(r, 1100); });
test.after(() => wp && wp.stop());

test('set up a WordPress with 700 posts', { skip }, async () => {
  wp = await wordpress();
  long = `${wp.url}/open-serial/long/novel.json`;
  // Straight into the database: this is about reading them.
  wp.run(`$cat = wp_insert_term( 'Long', 'category' ); global $wpdb; $wpdb->query( 'BEGIN' );
    $text = str_repeat( "<!-- wp:paragraph -->\\n<p>She went past the posts, and the <em>mud</em> held firm under her boots.</p>\\n<!-- /wp:paragraph -->\\n", 120 );
    for ( $i = 1; $i <= 700; $i++ ) {
      $t = gmdate( 'Y-m-d H:i:s', time() - ( 800 - $i ) * 86400 );
      $wpdb->insert( $wpdb->posts, array( 'post_title' => "Chapter $i: Mud $i", 'post_name' => "chapter-$i", 'post_content' => $text, 'post_status' => 'publish', 'post_type' => 'post', 'post_author' => 1, 'post_date' => $t, 'post_date_gmt' => $t, 'post_modified' => $t, 'post_modified_gmt' => $t, 'post_excerpt' => '', 'to_ping' => '', 'pinged' => '', 'post_content_filtered' => '' ) );
      $wpdb->insert( $wpdb->term_relationships, array( 'object_id' => $wpdb->insert_id, 'term_taxonomy_id' => $cat['term_taxonomy_id'], 'term_order' => 0 ) );
    }
    $wpdb->query( 'COMMIT' );
    Open_Serial_Novels::save( 'long', Open_Serial_Novels::from_form( array( 'category' => $cat['term_id'], 'title' => 'Long', 'author' => 'Tamsin Vale', 'rating' => 'teen', 'language' => 'en' ) ) );`);
});

test('the first visits look at every post, each stops in time, and every answer is complete', { skip }, async () => {
  for (let i = 0; ; i++) {
    const { file, took } = await read();
    assert.equal(file.total_chapters, 700);
    assert.ok(took < 20000, `one visit took ${took} ms, longer than some web hosts allow`);
    if (file.entries.every((e) => e.word_count)) break;
    assert.ok(i < 10, 'it gets there');
    await pause();
  }
});

test('the newest hundred are in the novel file and the rest in archives', { skip }, async () => {
  const { file } = await read();
  assert.deepEqual([file.archives.length, file.archives.map((a) => a.count), file.entries.length, file.total_entries], [3, [200, 200, 200], 100, 700]);
  assert.ok(file.entries.every((e) => e.word_count === 1560));
  assert.deepEqual((await checkAddress(long)).checks.filter((c) => c.level !== 'ok'), []);
  const archives = new Map();
  for (const a of file.archives) {
    const address = new URL(a.url, long).href;
    const archive = (await read(address)).file;
    assert.deepEqual(validate(archive, 'archive'), []);
    assert.ok(archive.entries.every((e) => e.word_count === 1560), 'every chapter was looked at');
    archives.set(address, archive);
  }
  assert.deepEqual(rules.checkNovel(file, { archives, requireArchives: true, now: new Date().toISOString() }).problems, []);
});

test('a new chapter: only that one is looked at, and the archives stay as they were', { skip }, async () => {
  const before = (await read()).file;
  await pause();
  wp.run(`wp_insert_post( array( 'post_title' => 'Chapter 701: More mud', 'post_content' => '<p>Mud.</p>', 'post_status' => 'publish', 'post_category' => array( get_term_by( 'name', 'Long', 'category' )->term_id ) ) );`);
  const { file, took } = await read();
  assert.equal(file.entries.at(-1).number, 701);
  assert.deepEqual(file.archives, before.archives);
  assert.ok(took < 5000, `the first visit after a new chapter took ${took} ms`);
  const again = (await read()).took;
  assert.ok(again < 1000, `after that nothing is made twice, and it still took ${again} ms`);
  console.log(`  (after a new chapter ${took} ms, then ${again} ms)`);
});

test('deleted, it leaves none of its files behind', { skip }, async () => {
  const left = () => wp.run(`global $wpdb; return (int) $wpdb->get_var( "SELECT COUNT(*) FROM $wpdb->options WHERE option_name LIKE '%open_serial_files%'" );`);
  assert.ok(left() > 8, 'the novel and three archives, each with its time');
  wp.run(`Open_Serial_Novels::delete( 'long' );`);
  assert.equal(left(), 0);
});
