'use strict';
// A post's HTML becomes chapter text that the reference parser reads the way a visitor of the site would.
// Needs PHP (any from 7.4), but no WordPress. The tests with a real WordPress are in site.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { php, hasPhp } = require('./helpers');
const md = require('../../tools/lib/serial-markdown');

const skip = hasPhp ? false : 'PHP is not installed';
const read = (html, options = {}) => php([{ html, options: { host: 'my-site.example', ...options } }])[0];
// Block by block: a picture's description isn't one word with the paragraph after it.
const words = (text) => md.parse(text).reduce((n, block) => n + md.countWords(md.plainText([block])), 0);

// [what it is about, HTML, the text]
const CASES = [
  ['paragraphs', '<p>One.</p>\n<p>Two.</p>', 'One.\n\nTwo.'],
  ['bold, italics, underline', '<p>He <strong>ran</strong>, <em>fast</em>, <u>very</u>.</p>', 'He **ran**, *fast*, ++very++.'],
  ['the underline of the classic editor', '<p><span style="text-decoration: underline;">Note</span></p>', '++Note++'],
  ['a style inside a style', '<p><strong>He <em>said</em> no</strong></p>', '**He** ***said*** **no**'],
  ['markers stand beside the words, not the spaces', '<p>He<em> ran </em>on.</p>', 'He *ran* on.'],
  ['two styles that touch keep only what they share', '<p><em>one</em><strong>two</strong> <strong>a<em>b</em></strong></p>', 'onetwo **ab**'],
  ['signs the format would read as styling', '<p>5 * 3 *is* C:\\Users and 1++2 {a|b}</p>', '5 \\* 3 \\*is\\* C:\\\\Users and 1\\+\\+2 \\{a|b}'],
  ['signs at the start of a line', '<p># 1</p><p>&gt; no</p><p>![x](y)</p>', '\\# 1\n\n\\> no\n\n\\![x](y)'],
  ['a line break', '<p>Roses<br />Violets</p>', 'Roses\\\nViolets'],
  ['two line breaks are a new paragraph', '<p>One<br><br>Two</p>', 'One\n\nTwo'],
  ['a poem', '<pre class="wp-block-verse">One\n  two\n\nthree</pre>', 'One\\\ntwo\n\nthree'],
  ['headings', '<h1>A</h1><h2><strong>B</strong></h2><h5>C</h5>', '# A\n\n## B\n\n### C'],
  ['scene breaks, however they are written', '<p>a</p><hr class="wp-block-separator"/><p>b</p><p>***</p><p>c</p><p style="text-align:center">◆</p><p>d</p><p>~ ~ ~</p><p>e</p>', 'a\n\n* * *\n\nb\n\n* * *\n\nc\n\n* * *\n\nd\n\n* * *\n\ne'],
  ['a scene break that separates nothing', '<hr><p>a</p><hr><hr><p>b</p><hr>', 'a\n\n* * *\n\nb'],
  ['three dots are words', '<p>…</p><p>...</p>', '…\n\n...'],
  ['a quotation', '<blockquote class="wp-block-quote"><p>Dear Ada,</p><p>come home.</p><cite>Father</cite></blockquote><p>She did.</p>', '> Dear Ada,\n>\n> come home.\n>\n> *Father*\n\nShe did.'],
  ['two quotations stay two', '<blockquote><p>a</p></blockquote><blockquote><p>b</p></blockquote>', '> a\n\n> b'],
  ['lists', '<ul><li>rope</li><li>knife</li></ul><ol start="3"><li>go</li><li>return</li></ol>', '• rope\n\n• knife\n\n3. go\n\n4. return'],
  ['a status window made with a table', '<figure class="wp-block-table"><table><tbody><tr><td>Strength</td><td><strong>12</strong></td></tr><tr><td>Luck</td><td>3</td></tr></tbody></table></figure>', '> Strength | **12**\\\n> Luck | 3'],
  ['a table with one cell is a box', '<table><tr><td><p>[Level up!]</p><p>You are level 2.</p></td></tr></table>', '> [Level up!]\n>\n> You are level 2.'],
  ['links are only words', '<p>He read <a href="https://x.example">the letter</a> again.</p>', 'He read the letter again.'],
  ['lines that are only links', '<p><a href="/12">← Previous</a> | <a href="/toc">Table of Contents</a> | <a href="/14">Next →</a></p><p>Text.</p><p><a href="/12">Previous Chapter</a> | Next Chapter</p><p>https://video.example/watch</p><div class="wp-block-buttons"><div class="wp-block-button"><a class="wp-block-button__link" href="https://shop.example">Support me</a></div></div>', 'Text.'],
  ['a picture from the site', '<figure class="wp-block-image"><img src="https://my-site.example/wp-content/uploads/bell (1).png" alt="A [green] bell"/></figure>', '![A [green\\] bell](/wp-content/uploads/bell%20%281%29.png)'],
  ['a picture inside a link and a sentence', '<p>See <a href="/big.jpg"><img src="/small.jpg?w=300" alt="A map"></a> here.</p>', 'See\n\n![A map](/small.jpg)\n\nhere.'],
  ['a caption says what a picture shows', '<figure><img src="/a.png" alt=""><figcaption>The <em>old</em> gate</figcaption></figure>', '![The old gate](/a.png)\n\nThe *old* gate'],
  ['the captions of the classic editor', '<div class="wp-caption"><img src="/a.png"><p class="wp-caption-text">The gate</p></div>', '![The gate](/a.png)\n\nThe gate'],
  ['a picture nobody described', '<p><img src="/a.png"></p>', '![Picture](/a.png)'],
  ['pictures from elsewhere', '<p><img src="https://cdn.example/a.png" alt="x"><img src="//cdn.example/a.png"><img src="data:image/png;base64,AA"><img src="/\\evil.example/a.png">b</p>', 'b'],
  ['smileys', '<p>Hi <img class="wp-smiley" src="https://s.w.org/x.png" alt="🙂"></p>', 'Hi 🙂'],
  ['what is not the story', '<style>p{}</style><p>a</p><script>document.write("<p>no</p>" + \'<b class="\')</script><p>b "c"</p><form><p>Mail</p></form><!-- <p>x</p> --><iframe src="x">y</iframe>', 'a\n\nb "c"'],
  ['hidden words', '<p>a<span style="display:none">stolen from my-site</span></p><div class="screen-reader-text">skip</div><p hidden>x</p><p class="hidden-door">b</p>', 'a\n\nb'],
  ['something that is never closed', '<object data="x"><p>The story goes on.</p>', 'The story goes on.'],
  ['tags left open or closed twice', '<p>a<p>b</em></p></div><ul><li>c<li>d</ul>', 'a\n\nb\n\n• c\n\n• d'],
  ['the title again at the top', '<h2>Chapter 3: The Bell</h2><p>It rang.</p><h2>The Bell</h2>', 'It rang.\n\n## The Bell', { titles: ['Chapter 3: The Bell', 'The Bell'] }],
  ['readings above characters', '<p><ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby>を<ruby>HP<rt>MP</rt></ruby></p>', '{漢字|かんじ}をHP (MP)'],
  ['the wide space Japanese paragraphs begin with', '<p>　雨が降る。</p>', '雨が降る。'],
  ['named and numbered letters', '<p>&#8220;Caf&eacute;&#8221;&nbsp;&mdash; &amp;amp; &lt;b&gt;</p><p>&nbsp;</p>', '“Café”\u00a0— &amp; <b>'],
  ['invisible characters', '<p>in\u00ADvis\u200Bible\uFEFF</p>', 'invisible'],
  ['nothing at all', '', ''],
];

for (const [name, html, text, options] of CASES) {
  test(`text: ${name}`, { skip }, () => {
    const got = read(html, options);
    assert.equal(got.text, text && `${text}\n`);
    assert.equal(got.words, words(got.text), 'counts words like the standard');
    const bad = md.lint(got.text).filter((p) => p.level === 'error' || /Unmatched|Scene break|invisible/.test(p.message));
    assert.deepEqual(bad, []);
  });
}

test('text: letters that are not valid UTF-8 never stop a chapter', { skip }, () => {
  const { execFileSync } = require('node:child_process');
  const code = 'define("ABSPATH",1); require $argv[1]; echo Open_Serial_Text::from_html("<p>a\\xE9b</p><p>c</p>")["text"];';
  assert.match(execFileSync('php', ['-r', code, require.resolve('../open-serial/includes/class-open-serial-text.php')], { encoding: 'utf8' }), /^a.?b\n\nc\n$/);
});

test('text: pictures that were left out are counted', { skip }, () => {
  assert.equal(read('<img src="https://cdn.example/a.png"><img src="/b.png"><img src="http://other.example/c.png">').pictures_left_out, 2);
});

// Whatever tags are thrown together, in whatever order: the words come out, and only the words.
test('text: a thousand random posts keep their words, and nothing is styled by accident', { skip }, () => {
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const pieces = ['bell', 'a*b', '**', '++', '\\', '{x|y}', '#', 'fox.', '“No”', '漢字', '-', '>', '![', '1.', '***'];
  const inline = ['em', 'strong', 'u', 'span', 'b', 'i'];
  const block = ['p', 'h2', 'blockquote', 'div', 'li'];
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cases = [];
  const wanted = [];
  for (let n = 0; n < 1000; n++) {
    let html = '';
    const letters = [];
    for (let b = 0; b < 1 + random(4); b++) {
      const tag = block[random(block.length)];
      html += `<${tag}>`;
      const open = [];
      for (let k = 0; k < 2 + random(9); k++) {
        const what = random(4);
        if (what === 0) { open.push(inline[random(inline.length)]); html += `<${open.at(-1)}>`; }
        else if (what === 1 && open.length) html += `</${open.pop()}>`;
        else { const w = pieces[random(pieces.length)]; letters.push(w); html += esc(w) + (random(2) ? ' ' : ''); }
      }
      while (open.length) html += `</${open.pop()}>`;
      html += `</${tag}>`;
    }
    cases.push({ html });
    wanted.push(letters.join(''));
  }
  // Signs that are only decoration may become a scene break, so they are compared without them.
  const bare = (s) => s.replace(/[\s•*#>\-!.[\]\\+]/g, '').replace(/\{x\|y\}/g, 'xy');
  php(cases).forEach((got, n) => {
    const ctx = { unmatched: [] };
    const blocks = md.parse(got.text, ctx);
    assert.deepEqual(ctx.unmatched, [], cases[n].html);
    assert.equal(bare(md.plainText(blocks)), bare(wanted[n]), `${cases[n].html}\n${got.text}`);
    assert.equal(got.words, words(got.text), cases[n].html);
  });
});

test('text: a chapter of a megabyte takes less than two seconds', { skip }, () => {
  const html = '<p>She went past the posts, and the <em>mud</em> held firm under her boots.</p>\n'.repeat(13000);
  const start = Date.now();
  assert.equal(read(html).words, 13000 * 13);
  assert.ok(Date.now() - start < 2000);
});
