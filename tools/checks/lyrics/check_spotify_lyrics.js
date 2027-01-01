// Smoke test of Spotify lyrics plugin: `node tools/checks/lyrics/check_spotify_lyrics.js`.
// Set LIVE=1 to run the live network tests too.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
for (const id of ['title=', '../a/b']) {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('lyrics/spotify', 'lyrics.js', { id }, () => assert.fail('invalid ID reached fetch'));
  assert.strictEqual(result.kind, 'invalidResponse');
}

const cp = require('child_process');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'spotify');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(pluginDir, 'src', 'lyrics.js'), 'utf8');

// A bad call must never be cached as a song without lyrics.
{
  const get = new Function('load', 'Response', 'fetch', lyricsCode + '\nreturn execute;')(
    () => {}, { error: (_, options) => options, success: () => assert.fail('unexpected success') },
    () => assert.fail('invalid input reached fetch'));
  for (const input of [undefined, null, '123', {}, { id: null }, { id: 123 }, { id: ['123'] }, { id: '' }, { id: ' ' }]) {
    assert.strictEqual(get(input).kind, 'invalidResponse');
  }
}

// The CryptoJS bundled in the app, from HILODY_APP or ../hilody-community.
const app = path.resolve(process.env.HILODY_APP || path.join(__dirname, '../../../../hilody-community'));
const cryptoJsCode = fs.readFileSync(path.join(app, 'rust/crates/hilody_plugin_runtime/src/js/crypto-js.min.js'), 'utf8');

let n = 0;
function test(name, fn) {
  fn();
  n++;
  console.log(`✓ ${name}`);
}

function assertJsonEqual(actual, expected) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), expected);
}

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'Spotify');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
  assert.ok(manifest.config && manifest.config.spDc);
  assert.strictEqual(manifest.config.spDc.format, 'text');
});

// Helper to create sandbox environment
function createMockEnv(overrides = {}) {
  const localStorageStore = {};
  const localConfigStore = overrides.localConfig || {};

  const localStorage = {
    getItem: (k) => (k in localStorageStore ? localStorageStore[k] : null),
    setItem: (k, v) => { localStorageStore[k] = String(v); },
    removeItem: (k) => { delete localStorageStore[k]; },
    clear: () => { for (const k in localStorageStore) delete localStorageStore[k]; }
  };

  const localConfig = {
    getItem: (k) => (k in localConfigStore ? localConfigStore[k] : null)
  };

  const Response = {
    success: (data) => ({ ok: true, data: data }),
    error: (msg, opts) => ({ ok: false, message: msg, ...(opts || {}) })
  };

  const vm = require('vm');
  const sandbox = {
    load: (name) => {},
    localStorage,
    localConfig,
    Response,
    fetch: overrides.fetch || (() => ({ status: 200, json: () => ({}) })),
    ...overrides.globals
  };

  vm.createContext(sandbox);
  vm.runInContext(cryptoJsCode, sandbox);
  vm.runInContext(commonCode, sandbox);

  const commonExports = {
    deriveSecretKey: sandbox.deriveSecretKey,
    generateTotp: sandbox.generateTotp,
    formatLrcTimestamp: sandbox.formatLrcTimestamp,
    formatSpotifyLyrics: sandbox.formatSpotifyLyrics,
    getSpotifyToken: sandbox.getSpotifyToken,
    BUNDLED_SECRET_DICT: sandbox.BUNDLED_SECRET_DICT
  };

  return { sandbox, commonExports, localStorageStore, localConfigStore };
}

// 2. Unit tests for TOTP generation and LRC formatting
test('TOTP generation and timestamp formatting', () => {
  const { commonExports } = createMockEnv();

  // Test deriveSecretKey
  const asciiCodes = [44, 55, 47, 42, 70, 40, 34, 114, 76, 74, 50, 111, 120, 97, 75, 76, 94, 102, 43, 69, 49, 120, 118, 80, 64, 78];
  const secretKey = commonExports.deriveSecretKey(asciiCodes);
  assert.strictEqual(secretKey, '376136387538459893883312310911992847112448894410210511297108');

  // Test generateTotp
  const serverTimeMs = 1793511565000;
  const totp = commonExports.generateTotp(serverTimeMs, secretKey);
  assert.strictEqual(totp, '713239');

  // Test formatLrcTimestamp
  assert.strictEqual(commonExports.formatLrcTimestamp(13420), '[00:13.42]');
  assert.strictEqual(commonExports.formatLrcTimestamp(125666), '[02:05.66]');
  assert.strictEqual(commonExports.formatLrcTimestamp(0), '[00:00.00]');

  // Test formatSpotifyLyrics (synced)
  const syncedInput = {
    syncType: 'LINE_SYNCED',
    lines: [
      { startTimeMs: '13420', words: 'Yesterday' },
      { startTimeMs: '17250', words: 'All my troubles seemed so far away' }
    ]
  };
  const formattedSynced = commonExports.formatSpotifyLyrics(syncedInput);
  assertJsonEqual(formattedSynced, {
    data: '[00:13.42] Yesterday\n[00:17.25] All my troubles seemed so far away',
    type: 'lrc'
  });

  // Test formatSpotifyLyrics (unsynced)
  const unsyncedInput = {
    syncType: 'UNSYNCED',
    lines: [
      { words: 'Line 1' },
      { words: 'Line 2' }
    ]
  };
  const formattedUnsynced = commonExports.formatSpotifyLyrics(unsyncedInput);
  assertJsonEqual(formattedUnsynced, {
    data: 'Line 1\nLine 2',
    type: 'txt'
  });
});

// 3. Missing sp_dc returns friendly error
test('missing sp_dc handling in search and lyrics', () => {
  const vm = require('vm');
  const { sandbox } = createMockEnv({ localConfig: { spDc: '' } });

  vm.runInContext(searchCode, sandbox);
  const searchRes = sandbox.execute({ text: 'Hello' });
  assert.strictEqual(searchRes.ok, false);
  assert.ok(searchRes.message.includes('sp_dc'));

  vm.runInContext(lyricsCode, sandbox);
  const lyricsRes = sandbox.execute({ id: 'track_123' });
  assert.strictEqual(lyricsRes.ok, false);
  for (const result of [searchRes, lyricsRes]) {
    assert.strictEqual(result.kind, 'auth');
    assert.match(result.message, /Kho plugin > Đã cài > Spotify > Chi tiết/);
    assert.match(result.message, /Nếu có công tắc.*Mở trong app.*Nếu không có công tắc.*nhập sp_dc/);
    assert.match(result.message, /bật "Dùng tài khoản đã đăng nhập".*sp_dc.*Cài đặt của plugin/);
    assert.ok(result.message.indexOf('Dùng tài khoản đã đăng nhập') < result.message.indexOf('sp_dc'));
  }
});

// 4. search.js candidate mapping
test('search.js maps track results correctly', () => {
  const vm = require('vm');
  const track = (id, name, artists, album, ms) => ({ item: { data: {
    id, name, artists: { items: artists.map((a) => ({ profile: { name: a } })) },
    albumOfTrack: { name: album }, duration: { totalMilliseconds: ms }
  } } });
  const items = [
    track('track1', 'Yesterday - Remastered 2009', ['The Beatles'], 'Help!', 125666),
    track('track2', 'Shape of You', ['Ed Sheeran', 'Guest'], '÷ (Divide)', 233712),
    { item: { data: { __typename: 'NotFound' } } }
  ];
  const searches = [];
  let answer = { status: 200, json: () => ({ data: { searchV2: { tracksV2: { items } } } }) };

  const fetchMock = (url, options) => {
    if (url.includes('/api/server-time')) {
      return { status: 200, json: () => ({ serverTime: 1793511565 }) };
    }
    if (url.includes('/api/token')) {
      return {
        status: 200,
        json: () => ({
          accessToken: 'mock_access_token',
          accessTokenExpirationTimestampMs: Date.now() + 3600000,
          isAnonymous: false
        })
      };
    }
    if (url === 'https://api-partner.spotify.com/pathfinder/v2/query') {
      searches.push(options);
      return answer;
    }
    return { status: 404 };
  };

  const { sandbox } = createMockEnv({
    localConfig: { spDc: 'valid_mock_sp_dc' },
    fetch: fetchMock
  });

  vm.runInContext(searchCode, sandbox);
  const res = sandbox.execute({ title: 'Yesterday', artist: 'The Beatles' });

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.data.length, 2);
  assertJsonEqual(res.data[0], {
    id: 'track1',
    title: 'Yesterday - Remastered 2009',
    artist: 'The Beatles',
    album: 'Help!',
    durationMs: 125666
  });
  assert.strictEqual(res.data[1].artist, 'Ed Sheeran, Guest');
  assert.strictEqual(searches[0].method, 'POST');
  assert.strictEqual(searches[0].headers.Authorization, 'Bearer mock_access_token');
  assert.strictEqual(JSON.parse(searches[0].body).variables.searchTerm, 'Yesterday The Beatles');

  // Spotify's failures are errors, never "no lyrics found".
  for (const [status, kind] of [[429, 'rateLimited'], [412, 'server'], [500, 'server']]) {
    answer = { status, header: () => null };
    const failed = sandbox.execute({ title: 'x' });
    assert.strictEqual(failed.ok, false);
    assert.strictEqual(failed.kind, kind);
  }
  answer = { status: 200, json: () => ({ errors: [{ message: 'changed' }] }) };
  assert.strictEqual(sandbox.execute({ title: 'x' }).kind, 'invalidResponse');
});

// 5. lyrics.js execution (timed, not found)
test('lyrics.js executes and formats color-lyrics response', () => {
  const vm = require('vm');
  const fetchMock = (url) => {
    if (url.includes('/api/server-time')) {
      return { status: 200, json: () => ({ serverTime: 1793511565 }) };
    }
    if (url.includes('/api/token')) {
      return {
        status: 200,
        json: () => ({
          accessToken: 'mock_access_token',
          accessTokenExpirationTimestampMs: Date.now() + 3600000,
          isAnonymous: false
        })
      };
    }
    if (url.includes('/color-lyrics/v2/track/track1')) {
      return {
        status: 200,
        json: () => ({
          lyrics: {
            syncType: 'LINE_SYNCED',
            lines: [
              { startTimeMs: '13420', words: 'Yesterday' },
              { startTimeMs: '17250', words: 'All my troubles seemed so far away' }
            ]
          }
        })
      };
    }
    if (url.includes('/color-lyrics/v2/track/track_404')) {
      return { status: 404 };
    }
    return { status: 500 };
  };

  const { sandbox } = createMockEnv({
    localConfig: { spDc: 'valid_mock_sp_dc' },
    fetch: fetchMock
  });

  vm.runInContext(lyricsCode, sandbox);

  // Case A: Valid lyrics
  const resValid = sandbox.execute({ id: 'track1' });
  assert.strictEqual(resValid.ok, true);
  assertJsonEqual(resValid.data, {
    data: '[00:13.42] Yesterday\n[00:17.25] All my troubles seemed so far away',
    type: 'lrc'
  });

  // Case B: 404 Not Found
  const res404 = sandbox.execute({ id: 'track_404' });
  assert.strictEqual(res404.ok, true);
  assert.strictEqual(res404.data, null);
});

// 5b. The app's signed-in account
function tokenFetch(calls, token) {
  return (url, options) => {
    if (url.includes('/api/server-time')) {
      return { status: 200, json: () => ({ serverTime: 1793511565 }) };
    }
    calls.push(options.headers);
    return token;
  };
}
const goodToken = {
  status: 200,
  json: () => ({ accessToken: 'mock', accessTokenExpirationTimestampMs: Date.now() + 3600000, isAnonymous: false })
};

test('a second 401 after one token refresh is an authentication error', () => {
  const headers = [];
  let tokens = 0;
  const { sandbox } = createMockEnv({
    localConfig: { spDc: 'test' },
    fetch(url, options) {
      if (url.includes('/api/server-time')) return { status: 200, json: () => ({ serverTime: 1793511565 }) };
      if (url.includes('/api/token')) return { status: 200, json: () => ({ accessToken: 'mock' + ++tokens }) };
      headers.push(options.headers.Authorization);
      return { status: 401 };
    }
  });
  require('vm').runInContext(lyricsCode, sandbox);
  assert.strictEqual(sandbox.execute({ id: 'track1' }).kind, 'auth');
  assert.deepStrictEqual(headers, ['Bearer mock1', 'Bearer mock2']);
});

test('the switch wins over the typed cookie, and a change of it drops the token', () => {
  const calls = [];
  const config = { spDc: 'typed_secret', webSession: true };
  const { sandbox } = createMockEnv({ localConfig: config, fetch: tokenFetch(calls, goodToken) });
  assert.strictEqual(sandbox.getSpotifyToken(false).token, 'mock');
  assert.strictEqual(calls[0]['X-Hilody-Session'], '1');
  assert.ok(!JSON.stringify(calls[0]).includes('typed_secret'));

  sandbox.getSpotifyToken(false);
  assert.strictEqual(calls.length, 1, 'the token is reused');
  const kept = Number(sandbox.localStorage.getItem('spotify_token_expires')) - Date.now();
  assert.ok(kept <= 6 * 60000, 'a session token is kept for minutes');

  delete config.webSession;
  sandbox.getSpotifyToken(false);
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[1].cookie, 'sp_dc=typed_secret');
  assert.ok(!('X-Hilody-Session' in calls[1]));
});

test('the switch on without a sign-in is an auth error, never the typed cookie', () => {
  const anonymous = { status: 200, json: () => ({ accessToken: 'anon', isAnonymous: true }) };
  for (const answer of [anonymous, { status: 302 }, { status: 401 }, { status: 403 }]) {
    const calls = [];
    const { sandbox } = createMockEnv({
      localConfig: { spDc: 'typed_secret', webSession: true },
      fetch: tokenFetch(calls, answer)
    });
    const { failure } = sandbox.getSpotifyToken(false);
    assert.strictEqual(failure.kind, 'auth');
    assert.ok(failure.message.includes('đăng nhập'));
    assert.match(failure.message, /Mở trong app.*tắt "Dùng tài khoản đã đăng nhập".*sp_dc.*Cài đặt của plugin/);
    assert.strictEqual(calls.length, 1);
    assert.ok(!JSON.stringify(calls).includes('typed_secret'));
  }
});

// 6. Live network smoke test for server-time endpoint
function syncCurl(url) {
  const raw = cp.execFileSync('curl', ['-s', '-i', url], { encoding: 'utf8' });
  const parts = raw.split(/\r?\n\r?\n/);
  const statusLine = parts[0].split(/\r?\n/)[0];
  const statusMatch = statusLine.match(/HTTP\/\S+\s+(\d+)/);
  const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;
  const body = parts.slice(1).join('\n\n');
  return {
    status,
    json: () => JSON.parse(body)
  };
}

if (process.env.LIVE) test('live Spotify server-time smoke test', () => {
  const res = syncCurl('https://open.spotify.com/api/server-time');
  assert.strictEqual(res.status, 200);
  const data = res.json();
  assert.ok(typeof data.serverTime === 'number');
  assert.ok(data.serverTime > 1700000000);
});

console.log(`\nAll ${n} tests passed successfully!`);
