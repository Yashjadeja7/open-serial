'use strict';
// Sets up a real WordPress with this plugin, in a new temporary folder, and serves it on this computer.
//
//   WP_DIR       an unpacked WordPress (https://wordpress.org/download/)
//   WP_SQLITE    its "SQLite Database Integration" plugin, unpacked, so no database server is needed
//
// Nothing outside the temporary folder is changed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const PLUGIN = path.resolve(__dirname, '../open-serial');
const { WP_DIR, WP_SQLITE } = process.env;

const freePort = () => new Promise((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });

// Everything that isn't a file goes to WordPress, as Apache and nginx do it.
const ROUTER = `<?php
$path = parse_url( $_SERVER['REQUEST_URI'], PHP_URL_PATH );
$file = __DIR__ . rawurldecode( $path );
if ( is_dir( $file ) && is_file( rtrim( $file, '/' ) . '/index.php' ) ) { $file = rtrim( $file, '/' ) . '/index.php'; }
if ( is_file( $file ) ) {
	if ( '.php' !== substr( $file, -4 ) ) { return false; }
	chdir( dirname( $file ) );
	$_SERVER['SCRIPT_FILENAME'] = $file;
	$_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = substr( $file, strlen( __DIR__ ) );
	require $file;
	return true;
}
$_SERVER['SCRIPT_FILENAME'] = __DIR__ . '/index.php';
$_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = '/index.php';
chdir( __DIR__ );
require __DIR__ . '/index.php';
`;

// Stand-ins for what real websites have installed:
// - a membership plugin that shows visitors the first paragraph of some posts, and only on the post's own page
// - one that closes part of a post with a shortcode, and one that hides everything behind a shortcode
// - share buttons and related posts around every text
// - a plugin that breaks on one post
const NEIGHBOURS = `<?php
add_filter( 'the_content', function ( $html ) {
	if ( is_user_logged_in() || ! is_singular() || ! in_the_loop() || ! is_main_query() ) { return $html; }
	if ( ! in_array( get_the_ID(), (array) get_option( 'members_only', array() ), true ) ) { return $html; }
	return substr( $html, 0, strpos( $html, '</p>' ) + 4 ) . '<p>Join to read on.</p>';
}, 20 );
add_shortcode( 'members', function ( $a, $inner = '' ) { return is_user_logged_in() ? $inner : 'Join to read this.'; } );
add_filter( 'the_content', function ( $html ) {
	if ( (int) get_option( 'breaks_on' ) === get_the_ID() ) { throw new Error( 'broken plugin' ); }
	return '<div class="share">Share this!</div>' . str_replace( '</p>', '<span class="tip">A tooltip.</span></p>', $html ) . '<h3>Related posts</h3><p><a href="/x">Another story</a></p>';
}, 25 );
add_filter( 'wp_mail', function ( $mail ) { $mail['to'] = ''; return $mail; } );
if ( get_option( 'closed_site' ) ) { add_action( 'template_redirect', function () { if ( ! is_user_logged_in() ) { wp_redirect( wp_login_url() ); exit; } } ); }
`;

async function wordpress() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-serial-wp-'));
  try { return await setUp(dir); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
}

async function setUp(dir) {
  const port = await freePort();
  const url = `http://localhost:${port}`;
  fs.cpSync(WP_DIR, dir, { recursive: true });
  const content = path.join(dir, 'wp-content');
  const sqlite = path.join(content, 'plugins/sqlite-database-integration');
  fs.cpSync(WP_SQLITE, sqlite, { recursive: true });
  fs.writeFileSync(path.join(content, 'db.php'), fs.readFileSync(path.join(sqlite, 'db.copy'), 'utf8').replace(/\{SQLITE_IMPLEMENTATION_FOLDER_PATH\}/g, sqlite).replace(/\{SQLITE_PLUGIN\}/g, 'sqlite-database-integration/load.php'));
  fs.rmSync(path.join(content, 'database'), { recursive: true, force: true }); // some copies come with a website in it
  fs.mkdirSync(path.join(content, 'database'));
  fs.mkdirSync(path.join(content, 'mu-plugins'), { recursive: true });
  fs.writeFileSync(path.join(content, 'mu-plugins/neighbours.php'), NEIGHBOURS);
  fs.cpSync(PLUGIN, path.join(content, 'plugins/open-serial'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'router.php'), ROUTER);
  fs.writeFileSync(path.join(dir, 'wp-config.php'), `<?php
define( 'DB_NAME', 'wp' ); define( 'DB_USER', '' ); define( 'DB_PASSWORD', '' ); define( 'DB_HOST', '' ); define( 'DB_CHARSET', 'utf8mb4' ); define( 'DB_COLLATE', '' );
define( 'AUTH_KEY', 'a' ); define( 'SECURE_AUTH_KEY', 'b' ); define( 'LOGGED_IN_KEY', 'c' ); define( 'NONCE_KEY', 'd' ); define( 'AUTH_SALT', 'e' ); define( 'SECURE_AUTH_SALT', 'f' ); define( 'LOGGED_IN_SALT', 'g' ); define( 'NONCE_SALT', 'h' );
define( 'WP_HOME', '${url}' ); define( 'WP_SITEURL', '${url}' );
define( 'WP_DEBUG', true ); define( 'WP_DEBUG_LOG', '${dir}/debug.log' ); define( 'WP_DEBUG_DISPLAY', false );
define( 'WP_HTTP_BLOCK_EXTERNAL', true ); define( 'AUTOMATIC_UPDATER_DISABLED', true ); define( 'DISABLE_WP_CRON', true );
$table_prefix = 'wp_';
if ( ! defined( 'ABSPATH' ) ) { define( 'ABSPATH', __DIR__ . '/' ); }
require_once ABSPATH . 'wp-settings.php';
`);

  // Run PHP inside this WordPress. What the code returns comes back as JSON.
  const run = (code, { installing = false } = {}) => {
    const script = `<?php ${installing ? "define( 'WP_INSTALLING', true );" : ''} $_SERVER['HTTP_HOST'] = 'localhost:${port}'; $_SERVER['REQUEST_URI'] = '/'; $_SERVER['SERVER_PROTOCOL'] = 'HTTP/1.1';
require '${dir}/wp-load.php'; ${installing ? '' : 'wp_set_current_user( 1 );'} $answer = ( function () { ${code} } )(); echo "\\n--answer--" . json_encode( $answer );`;
    const r = spawnSync('php', ['-d', 'memory_limit=512M'], { input: script, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, cwd: dir });
    const at = r.stdout.lastIndexOf('\n--answer--');
    if (r.status !== 0 || at < 0) throw new Error(`PHP in WordPress failed: ${r.stderr}\n${r.stdout.slice(-2000)}`);
    return JSON.parse(r.stdout.slice(at + 11));
  };
  run(`require_once ABSPATH . 'wp-admin/includes/upgrade.php'; wp_install( 'My Site', 'admin', 'admin@site.example', true, '', 'secret' );`, { installing: true });
  run(`require_once ABSPATH . 'wp-admin/includes/plugin.php'; global $wp_rewrite; $wp_rewrite->set_permalink_structure( '/%postname%/' );
    $e = activate_plugin( 'open-serial/open-serial.php' ); if ( is_wp_error( $e ) ) { throw new Exception( $e->get_error_message() ); }
    wp_delete_post( 1, true );`);

  const server = spawn('php', ['-S', `localhost:${port}`, '-t', dir, path.join(dir, 'router.php')], { cwd: dir, env: { ...process.env, PHP_CLI_SERVER_WORKERS: '4' }, stdio: 'ignore', detached: true });
  for (let i = 0; ; i++) {
    try { await fetch(`${url}/wp-login.php`); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => { setTimeout(r, 100); }); }
  }

  // A browser that is logged in.
  async function login(name = 'admin', password = 'secret') {
    const jar = new Map([['wordpress_test_cookie', 'WP%20Cookie%20check']]);
    const visit = async (address, { form, headers = {}, ...rest } = {}) => {
      const r = await fetch(new URL(address, url), {
        redirect: 'manual', ...rest, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
        ...(form ? { method: 'POST', body: new URLSearchParams(form) } : {}),
      });
      for (const c of r.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c); jar.set(k, v); }
      return r;
    };
    const r = await visit('/wp-login.php', { form: { log: name, pwd: password, testcookie: '1' } });
    if (r.status !== 302) throw new Error('could not log in');
    return visit;
  }

  return {
    dir, url, run, login,
    log: () => { try { return fs.readFileSync(path.join(dir, 'debug.log'), 'utf8'); } catch { return ''; } },
    stop() { try { process.kill(-server.pid); } catch { /* it's gone */ } fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

module.exports = { wordpress, hasWordPress: Boolean(WP_DIR && WP_SQLITE) };
