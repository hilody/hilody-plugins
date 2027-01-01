// Offline unit tests + live smoke tests for src/lyrics/lyricsovh:
// Set LIVE=1 to run the live network tests too.
// `node tools/checks/lyrics/check_lyricsovh_lyrics.js`
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const cp = require('child_process');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'lyricsovh');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(DIR, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(DIR, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(DIR, 'src', 'lyrics.js'), 'utf8');

// A bad call must never be cached as a song without lyrics.
{
  const get = new Function('load', 'Response', 'fetch', lyricsCode + '\nreturn execute;')(
    () => {}, { error: (_, options) => options, success: () => assert.fail('unexpected success') },
    () => assert.fail('invalid input reached fetch'));
  for (const input of [undefined, null, '123', {}, { id: null }, { id: 123 }, { id: ['123'] }, { id: '' }, { id: ' ' }]) {
    assert.strictEqual(get(input).kind, 'invalidResponse');
  }
}

const Response = {
  success: (data) => ({ ok: data === undefined ? null : data }),
  error: (message, options) => ({ error: String(message), ...(options || {}) }),
};

function loadModule(code, { fetch }) {
  const inlined = code.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const factory = new Function(
    'Response',
    'fetch',
    inlined + '\nreturn { execute, encodeTrackId, decodeTrackId, cleanLyrics, sanitizeText };'
  );
  return factory(Response, fetch);
}

const mockResponse = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers,
  header: (name) => headers[name.toLowerCase()] || null,
  json: () => (typeof body === 'string' ? JSON.parse(body) : body),
  text: () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

function syncLiveFetch(url, opts = {}) {
  const args = ['-sS', '-i', '--max-time', '15'];
  if (opts.headers) {
    for (const [k, v] of Object.entries(opts.headers)) {
      args.push('-H', `${k}: ${v}`);
    }
  }
  args.push(url);

  const raw = cp.execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });

  // Split HTTP header block(s) from body without mutating body newlines.
  let offset = 0;
  let headerBlock = '';
  while (raw.slice(offset).startsWith('HTTP/')) {
    const crlfEnd = raw.indexOf('\r\n\r\n', offset);
    const lfEnd = raw.indexOf('\n\n', offset);
    let sepIdx = -1;
    let sepLen = 0;
    if (crlfEnd !== -1 && (lfEnd === -1 || crlfEnd < lfEnd)) {
      sepIdx = crlfEnd;
      sepLen = 4;
    } else if (lfEnd !== -1) {
      sepIdx = lfEnd;
      sepLen = 2;
    } else {
      break;
    }
    headerBlock = raw.slice(offset, sepIdx);
    offset = sepIdx + sepLen;
  }

  const headerLines = headerBlock.split(/\r?\n/);
  const statusLine = headerLines[0] || '';
  const statusMatch = statusLine.match(/^HTTP\/\S+\s+(\d+)/);
  const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;
  const headers = {};
  for (let i = 1; i < headerLines.length; i++) {
    const idx = headerLines[i].indexOf(':');
    if (idx > 0) {
      const k = headerLines[i].slice(0, idx).trim().toLowerCase();
      const v = headerLines[i].slice(idx + 1).trim();
      headers[k] = headers[k] ? `${headers[k]}, ${v}` : v;
    }
  }
  const body = raw.slice(offset);
  return {
    status,
    ok: status >= 200 && status < 300,
    url,
    headers,
    header: (name) => headers[name.toLowerCase()] || null,
    text: () => body,
    json: () => JSON.parse(body),
  };
}

function assertValidId(id) {
  assert.strictEqual(typeof id, 'string', 'id must be string');
  assert.ok(id.length >= 1 && id.length <= 256, `id length out of range: ${id.length}`);
  assert.notStrictEqual(id, '.');
  assert.notStrictEqual(id, '..');
  assert.ok(!id.includes('://'), `id must not contain ://: ${id}`);
  assert.ok(!id.startsWith('//'), `id must not start with //: ${id}`);
  assert.ok(!/[\x00-\x1F\x7F]/.test(id), `id must not contain control chars: ${id}`);
}

let n = 0;
const t = (name, f) => {
  try {
    f();
    n++;
    console.log(`PASS ${name}`);
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
};

// === Offline unit tests ===

t('plugin manifest structure and metadata', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'Lyrics.ovh');
  assert.strictEqual(manifest.metadata.version, 4);
  assert.deepStrictEqual(manifest.metadata.languages, ['*']);
  assert.strictEqual(manifest.metadata.author, 'hilody');
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

t('icon.png exists and meets PNG dimension & size requirements', () => {
  const iconPath = path.join(DIR, 'icon.png');
  const buf = fs.readFileSync(iconPath);
  assert.ok(buf.length > 0 && buf.length <= 64 * 1024, `icon.png too large: ${buf.length}`);
  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  assert.deepStrictEqual(
    buf.subarray(0, 8),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  );
  // IHDR width & height at bytes 16..23 (big-endian uint32)
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.ok(width > 0 && width <= 256, `icon width out of range: ${width}`);
  assert.ok(height > 0 && height <= 256, `icon height out of range: ${height}`);
});

t('ID encode/decode round-trip and constraints', () => {
  const mod = loadModule(lyricsCode, { fetch: () => mockResponse(200, {}) });

  const cases = [
    ['Coldplay', 'Adventure of a Lifetime'],
    ['AC/DC', 'Back in Black'],
    ['Artist | With | Pipes', '100% Pure %7C Title'],
    ['http://evil.example', '//leading-slashes'],
    ['Sơn Tùng M-TP', 'Lạc Trôi'],
    ['米津玄師', 'Lemon'],
  ];

  for (const [artist, title] of cases) {
    const id = mod.encodeTrackId(artist, title);
    assertValidId(id);
    const decoded = mod.decodeTrackId(id);
    assert.deepStrictEqual(decoded, { artist, title });
  }

  // Unpaired surrogate & control chars sanitized cleanly
  const dirtyId = mod.encodeTrackId('Art\uD800ist\nName', 'Song\tTitle\uDC00');
  assertValidId(dirtyId);
  assert.deepStrictEqual(mod.decodeTrackId(dirtyId), { artist: 'Artist Name', title: 'Song Title' });

  // Over 256 chars rejected
  assert.strictEqual(mod.encodeTrackId('A'.repeat(150), 'B'.repeat(150)), null);

  // Invalid IDs rejected
  assert.strictEqual(mod.decodeTrackId(''), null);
  assert.strictEqual(mod.decodeTrackId('not-v1|a|b'), null);
  assert.strictEqual(mod.decodeTrackId('v1|onlyone'), null);
  assert.strictEqual(mod.decodeTrackId('v1||title'), null);
  assert.strictEqual(mod.decodeTrackId('v1|artist|'), null);
  assert.strictEqual(mod.decodeTrackId('v1|a|b|extra'), null);
});

t('cleanLyrics strips BOM, CRLF, and French boilerplate header', () => {
  const mod = loadModule(lyricsCode, { fetch: () => mockResponse(200, {}) });

  const withHeader = '\uFEFFParoles de la chanson Adventure of a Lifetime par Coldplay\r\n\r\nTurn your magic on  \r\nEverything you want\r\n\r\n\r\nWe are legends\r';
  assert.strictEqual(
    mod.cleanLyrics(withHeader),
    'Turn your magic on\nEverything you want\n\nWe are legends'
  );

  // Header only -> empty
  assert.strictEqual(
    mod.cleanLyrics('Paroles de la chanson Hello par Adele\r\n'),
    ''
  );

  // Normal French lyrics preserved
  assert.strictEqual(
    mod.cleanLyrics("Dites-moi d'où il vient\r\nEnfin je saurais où je vais\r\n"),
    "Dites-moi d'où il vient\nEnfin je saurais où je vais"
  );
});

t('search.js handles text query, deduplication, and 20-item cap', () => {
  const calls = [];
  const data = [
    {
      id: 1,
      title: 'Adventure of a Lifetime',
      artist: { name: 'Coldplay' },
      album: { title: 'Adventure of a Lifetime' },
      duration: 263,
    },
    // Duplicate artist+title from album release should be deduplicated
    {
      id: 2,
      title: 'Adventure of a Lifetime',
      artist: { name: 'Coldplay' },
      album: { title: 'A Head Full of Dreams' },
      duration: 263,
    },
  ];
  // Add 25 more distinct tracks to verify cap at 20
  for (let i = 0; i < 25; i++) {
    data.push({
      id: 100 + i,
      title: `Track ${i}`,
      artist: { name: 'Coldplay' },
      album: { title: 'Album' },
      duration: 200 + i,
    });
  }

  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, { data, total: data.length });
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ text: 'Coldplay Adventure of a Lifetime' });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0], 'https://api.lyrics.ovh/suggest/Coldplay%20Adventure%20of%20a%20Lifetime');
  assert.strictEqual(res.ok.length, 20);
  assertValidId(res.ok[0].id);
  assert.deepStrictEqual(res.ok[0], {
    id: 'v1|Coldplay|Adventure of a Lifetime',
    title: 'Adventure of a Lifetime',
    artist: 'Coldplay',
    album: 'Adventure of a Lifetime',
    durationMs: 263000,
  });
  assert.strictEqual(res.ok[1].title, 'Track 0');
});

t('search.js auto-lookup prioritizes exact candidate and enriches metadata', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, {
      data: [
        {
          title: 'Other Song',
          artist: { name: 'Coldplay' },
          album: { title: 'Other Album' },
          duration: 210,
        },
        {
          title: 'Adventure of a Lifetime',
          artist: { name: 'Coldplay' },
          album: { title: 'A Head Full of Dreams' },
          duration: 263,
        },
      ],
    });
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({
    title: 'Adventure of a Lifetime',
    artist: 'Coldplay',
    artists: ['Coldplay'],
    album: null,
    durationMs: null,
  });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(res.ok.length, 2);
  // The direct candidate comes first and takes the album, but not the length:
  // the lyrics are found by name only and a namesake may be another recording.
  assert.deepStrictEqual(res.ok[0], {
    id: 'v1|Coldplay|Adventure of a Lifetime',
    title: 'Adventure of a Lifetime',
    artist: 'Coldplay',
    album: 'A Head Full of Dreams',
  });
  assert.strictEqual(res.ok[1].title, 'Other Song');
});

t('search.js auto-lookup keeps direct candidate when suggest returns empty', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, { data: [], total: 0 });
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({
    title: 'Rare Track',
    artist: 'Indie Artist',
    artists: ['Indie Artist'],
    album: 'Demo EP',
    durationMs: 185000,
  });

  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0], 'https://api.lyrics.ovh/suggest/Indie%20Artist%20Rare%20Track');
  assert.strictEqual(calls[1], 'https://api.lyrics.ovh/suggest/Rare%20Track');
  assert.deepStrictEqual(res.ok, [
    {
      id: 'v1|Indie Artist|Rare Track',
      title: 'Rare Track',
      artist: 'Indie Artist',
      album: 'Demo EP',
    },
  ]);
});

t('search.js auto-lookup uses artists[] fallback when artist is null', () => {
  const fetch = () => mockResponse(200, { data: [] });
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({
    title: 'Yesterday',
    artist: null,
    artists: ['The Beatles'],
    album: null,
    durationMs: 125000,
  });

  assert.strictEqual(res.ok.length, 1);
  assert.strictEqual(res.ok[0].artist, 'The Beatles');
  assert.strictEqual(res.ok[0].title, 'Yesterday');
  assert.strictEqual(res.ok[0].id, 'v1|The Beatles|Yesterday');
});

t('search.js auto-lookup with title only (no artist)', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, {
      data: [
        { title: 'Hello', artist: { name: 'Adele' }, album: { title: '25' }, duration: 295 },
      ],
    });
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ title: 'Hello', artist: null, artists: null });

  assert.deepStrictEqual(calls, ['https://api.lyrics.ovh/suggest/Hello']);
  assert.strictEqual(res.ok.length, 1);
  assert.strictEqual(res.ok[0].id, 'v1|Adele|Hello');
});

t('lyrics.js fetches /v1/<artist>/<title> and cleans output', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, {
      lyrics: '\uFEFFParoles de la chanson Back in Black par AC/DC\r\nBack in black I hit the sack\r\n',
    });
  };
  const mod = loadModule(lyricsCode, { fetch });
  const id = mod.encodeTrackId('AC/DC', 'Back in Black');
  const res = mod.execute({ id });

  assert.deepStrictEqual(calls, ['https://api.lyrics.ovh/v1/AC%2FDC/Back%20in%20Black']);
  assert.deepStrictEqual(res.ok, {
    data: 'Back in black I hit the sack',
    type: 'txt',
  });
});

t('lyrics.js handles 404, empty lyrics, invalid ID, and HTTP errors', () => {
  const notFoundMod = loadModule(lyricsCode, {
    fetch: () => mockResponse(404, { error: 'No lyrics found' }),
  });
  assert.deepStrictEqual(notFoundMod.execute({ id: 'v1|Coldplay|Missing' }), { ok: null });

  const missing = loadModule(lyricsCode, { fetch: () => mockResponse(200, { error: 'No lyrics found' }) });
  assert.deepStrictEqual(missing.execute({ id: 'v1|Coldplay|Empty' }), { ok: null });
  const emptyMod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, { lyrics: '  \r\n  ' }),
  });
  assert.deepStrictEqual(emptyMod.execute({ id: 'v1|Coldplay|Empty' }), { ok: null });

  const badIdRes = notFoundMod.execute({ id: 'bad-id' });
  assert.strictEqual(badIdRes.kind, 'invalidResponse');

  const rateLimitMod = loadModule(lyricsCode, {
    fetch: () => mockResponse(429, {}, { 'retry-after': '7' }),
  });
  const rl = rateLimitMod.execute({ id: 'v1|Coldplay|Yellow' });
  assert.strictEqual(rl.kind, 'rateLimited');
  assert.strictEqual(rl.retryAfterSec, 7);

  const serverErrMod = loadModule(lyricsCode, {
    fetch: () => mockResponse(503, 'Service Unavailable'),
  });
  const se = serverErrMod.execute({ id: 'v1|Coldplay|Yellow' });
  assert.strictEqual(se.kind, 'server');

  const badJsonMod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, 'not-json'),
  });
  const bj = badJsonMod.execute({ id: 'v1|Coldplay|Yellow' });
  assert.strictEqual(bj.kind, 'invalidResponse');
});

// === Live network tests ===

if (process.env.LIVE) t('live search by text via api.lyrics.ovh/suggest', () => {
  const searchMod = loadModule(searchCode, { fetch: syncLiveFetch });
  const res = searchMod.execute({ text: 'Coldplay Adventure of a Lifetime' });
  assert.ok(Array.isArray(res.ok) && res.ok.length > 0, 'Expected live suggest results');
  for (const item of res.ok) {
    assertValidId(item.id);
    assert.ok(typeof item.title === 'string' && item.title.length > 0);
    assert.ok(typeof item.artist === 'string' && item.artist.length > 0);
    if (item.durationMs !== undefined) {
      assert.ok(Number.isInteger(item.durationMs) && item.durationMs > 0 && item.durationMs < 86400000);
    }
  }
  const hasMatch = res.ok.some(
    (item) => item.artist.toLowerCase() === 'coldplay' && item.title.toLowerCase().includes('adventure of a lifetime')
  );
  assert.ok(hasMatch, 'Expected Coldplay - Adventure of a Lifetime in suggest results');
});

if (process.env.LIVE) t('live auto-lookup + lyrics fetch end-to-end (Coldplay - Adventure of a Lifetime)', () => {
  const searchMod = loadModule(searchCode, { fetch: syncLiveFetch });
  const lyricsMod = loadModule(lyricsCode, { fetch: syncLiveFetch });

  const searchRes = searchMod.execute({
    title: 'Adventure of a Lifetime',
    artist: 'Coldplay',
    artists: ['Coldplay'],
    album: 'A Head Full of Dreams',
    durationMs: 263000,
  });
  assert.ok(Array.isArray(searchRes.ok) && searchRes.ok.length > 0);
  const top = searchRes.ok[0];
  assert.strictEqual(top.artist, 'Coldplay');
  assert.strictEqual(top.title, 'Adventure of a Lifetime');
  assertValidId(top.id);

  const lyrRes = lyricsMod.execute({ id: top.id });
  assert.ok(lyrRes && lyrRes.ok && typeof lyrRes.ok.data === 'string', 'Expected live lyrics');
  assert.strictEqual(lyrRes.ok.type, 'txt');
  assert.ok(lyrRes.ok.data.includes('Turn your magic on'), 'Expected lyric phrase');
  assert.ok(!lyrRes.ok.data.includes('\r'), 'Lyrics must not contain CR');
  assert.ok(!/^Paroles de la chanson/i.test(lyrRes.ok.data), 'Boilerplate header must be stripped');
});

if (process.env.LIVE) t('live lyrics fetch with slash in artist name (AC/DC - Back in Black)', () => {
  const lyricsMod = loadModule(lyricsCode, { fetch: syncLiveFetch });
  const id = lyricsMod.encodeTrackId('AC/DC', 'Back in Black');
  assertValidId(id);

  const lyrRes = lyricsMod.execute({ id });
  assert.ok(lyrRes && lyrRes.ok && typeof lyrRes.ok.data === 'string', 'Expected AC/DC lyrics');
  assert.strictEqual(lyrRes.ok.type, 'txt');
  assert.ok(lyrRes.ok.data.toLowerCase().includes('back in black'));
});

if (process.env.LIVE) t('live lyrics fetch returns null on 404 non-existent track', () => {
  const lyricsMod = loadModule(lyricsCode, { fetch: syncLiveFetch });
  const id = lyricsMod.encodeTrackId('NoSuchArtist99999XYZ', 'NoSuchTrack99999XYZ');
  const lyrRes = lyricsMod.execute({ id });
  assert.deepStrictEqual(lyrRes, { ok: null });
});

t('only new suggestions get covers, even when a direct match comes first', () => {
  const cover = 'http://cdn-images.dzcdn.net/images/cover/000a9228cecfcc7c2093d9cd7bb66447/250x250-000000-80-0-0.jpg';
  const empty = cover.replace(/[a-f0-9]{32}/, '0'.repeat(32));
  const other = 'https://cdn-images.dzcdn.net/images/cover/album.v2.webp';
  const data = [cover, cover, other, empty, undefined, 'https://example.org/default.jpg'].map(
    (cover_medium, i) => ({ title: 'T' + i, artist: { name: 'A' }, album: { cover_medium } })
  );
  let calls = 0;
  const mod = loadModule(searchCode, { fetch: () => {
    calls++;
    return mockResponse(200, { data });
  } });
  const items = mod.execute({ title: 'T0', artist: 'A' }).ok;
  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(items.map(i => i.artworkUrl), [
    undefined, cover.replace('http:', 'https:'), other, undefined, undefined, undefined
  ]);
});

console.log('check_lyricsovh_lyrics: ' + n + ' tests passed');
