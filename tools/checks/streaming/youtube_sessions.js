// Both YouTube sources use the same player and the same two visitor lifetimes.
'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const { createCacheStorage } = require('../../../skills/hilody-plugin/scripts/run');

function checkSessions(slug, prefix) {
  const id = 'CHw1b_1LVBA';
  const fresh = (reply) => runScript('streaming/' + slug, 'stream.js', { id, fresh: true }, reply);
  const audio = { json: { streamingData: { adaptiveFormats: [{
    mimeType: 'audio/mp4', contentLength: '100', url: 'https://media.example/audio?expire=4000000000',
  }] } } };
  const visitor = { json: { responseContext: { visitorData: 'guest' } } };
  for (const target of ['28', '3']) {
    const got = fresh((url, options) => {
      if (url.includes('/visitor_id')) return visitor;
      if (url.includes('/player')) return String(options.headers['X-YouTube-Client-Name']) === target
        ? audio : { json: { playabilityStatus: { status: 'OK' } } };
      return { status: 206 };
    });
    assert.ok(got.result.ok, 'F1 missing Android fallback ' + target);
    assert.strictEqual(got.calls.length, target === '28' ? 4 : 5);
    assert.strictEqual(got.calls.at(-1).options.headers.Range, 'bytes=98-99');
  }
  let firstClient = true;
  const incompatible = fresh(url => {
    if (url.includes('/visitor_id')) return visitor;
    if (!url.includes('/player')) return { status: 206 };
    if (!firstClient) return audio;
    firstClient = false;
    return { json: { playabilityStatus: { status: 'ERROR', reason: 'Unsupported client' } } };
  });
  assert.ok(incompatible.result.ok, 'F1 client error must allow fallback');
  for (const missingLast of [false, true]) {
    let visits = 0;
    let player = 0;
    const last = fresh(url => {
      if (url.includes('/visitor_id')) {
        visits++;
        return missingLast && visits === 3 ? { json: {} } : visitor;
      }
      if (url.includes('/player')) {
        if (++player === 1) return { json: {} };
        const format = audio.json.streamingData.adaptiveFormats[0];
        return { json: { streamingData: { adaptiveFormats: [{ ...format, url: format.url + '&v=' + visits }] } } };
      }
      return { status: visits === 3 ? 206 : 403 };
    });
    assert.strictEqual(last.calls.length, missingLast ? 8 : 10, '03d-1 last visitor POST');
    if (missingLast) {
      assert.strictEqual(last.result.kind, 'unavailable');
      assert.ok(last.calls.at(-1).url.includes('/visitor_id'));
    } else assert.ok(last.result.data.url.endsWith('&v=3'));
  }
  for (const scenario of ['fallback', 'no audio', '401']) {
    let calls = 0;
    const login = fresh(url => {
      if (url.includes('/visitor_id')) return visitor;
      if (!url.includes('/player')) return { status: 206 };
      if (++calls === 1) return {
        status: scenario === '401' ? 401 : 200,
        json: { playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Authentication required' } },
      };
      return scenario === 'no audio' ? { json: {} } : audio;
    });
    if (scenario === 'fallback') assert.ok(login.result.ok, '03d-2 ambiguous login allows VR');
    else assert.strictEqual(login.result.kind, 'auth');
    assert.strictEqual(login.calls.length, scenario === '401' ? 2 : 4);
  }
  const missing = fresh(url => {
    if (url.includes('/visitor_id')) return { json: {} };
    if (url.includes('/embed/')) return { text: '{"VISITOR_DATA":"fallback"}' };
    if (url.includes('/player')) return audio;
    return { status: 403 };
  });
  assert.strictEqual(missing.calls.length, 8, 'F2 reserve a complete round after embed');
  assert.strictEqual(missing.result.kind, 'unavailable');
  let players = 0;
  const probe = fresh(url => {
    if (url.includes('/visitor_id')) return visitor;
    if (url.includes('/player')) return ++players % 3 ? { json: {} } : audio;
    if (players === 3) return { status: 410 };
    throw new Error('Range timeout');
  });
  assert.strictEqual(probe.calls.length, 10);
  assert.ok(probe.result.ok, 'F2 keep the last unrefused link on probe timeout');
  for (const [reason, kind] of [
    ["Sign in to confirm you're not a bot in your region", 'auth'],
    ['Sign in to confirm your age', 'restricted'],
  ]) {
    const got = fresh(url => url.includes('/visitor_id') ? visitor
      : { json: { playabilityStatus: { status: 'LOGIN_REQUIRED', reason } } });
    assert.strictEqual(got.result.kind, kind, 'F4 ' + reason);
    assert.strictEqual(got.calls.length, kind === 'auth' ? 6 : 2);
  }
  for (const next of ['', 'page2']) {
    for (const mode of ['empty', 'changed', 'signed']) {
      const signed = mode === 'signed';
      const expected = signed ? 'current-account' : 'legacy';
      const input = JSON.stringify({ b: 'VLsongs', v: 'legacy', a: { id: 'UCowner', title: 'Artist' } });
      const store = mode === 'empty' ? {} : { [prefix + 'ytm:vd']: JSON.stringify({ v: 'other', e: 4e12 }) };
      const got = runScript('streaming/' + slug, 'tab.js', { input, next }, (url, options) => {
        const body = JSON.parse(options.body);
        if (body.browseId === 'UCowner') return { json: { responseContext: { visitorData: 'current-account' } } };
        if (url.includes('get_queue')) return { json: {} };
        if (body.context.client.visitorData !== expected) return { json: { contents: [{ messageRenderer: {} }] } };
        return { json: { contents: [{ musicTwoRowItemRenderer: {
          title: { runs: [{ text: 'Song' }] },
          navigationEndpoint: { watchEndpoint: { videoId: id } },
        } }] } };
      }, { storage: store, config: { webSession: signed } });
      assert.ok(got.result.ok, '03d-3 legacy visitor ' + mode + ' ' + next);
      const call = got.calls[signed ? 1 : 0];
      assert.strictEqual(call.options.headers['X-Goog-Visitor-Id'], expected);
      const body = JSON.parse(call.options.body);
      assert.strictEqual(next ? body.continuation : body.browseId, next || 'VLsongs');
      if (signed) assert.ok(!JSON.stringify(got.calls).includes('legacy'));
    }
  }
  for (const seconds of [[45], [-1, 45], [-1]]) {
    const cache = createCacheStorage();
    const timed = runScript('streaming/' + slug, 'stream.js', { id, fresh: true }, url => {
      if (url.includes('/visitor_id')) return visitor;
      if (!url.includes('/player')) return { status: 200 };
      return { json: { streamingData: { adaptiveFormats: seconds.map((delta, i) => ({
        ...audio.json.streamingData.adaptiveFormats[0], bitrate: 160000 - i * 32000,
        url: 'https://media.example/audio?expire=' + (1800000000 + delta),
      })) } } };
    }, { globals: { Date: { now: () => 1800000000000 }, cacheStorage: cache } });
    if (seconds.includes(45)) {
      assert.ok(timed.result.ok, '03d-4 YouTube 45s');
      assert.strictEqual(timed.result.data.expiresAtMs, 1800000045000);
      assert.strictEqual(timed.calls.length, 3);
      assert.ok(timed.calls.at(-1).url.endsWith('1800000045'));
    } else assert.strictEqual(timed.result.ok, false);
    assert.strictEqual(cache.getItem(prefix + 'st:' + id + ':high'), null);
  }
  const oldKey = prefix + 'st:' + id;
  const old = JSON.stringify({ e: 4e12, v: { url: 'https://old', bitrate: 1, expiresAtMs: 4e12 } });
  const cacheStorage = createCacheStorage({ [oldKey]: old });
  const storage = { old: 'x'.repeat(65533) };
  const run = (script, input, answer, config = {}) => runScript(
    'streaming/' + slug, script, input, answer, { storage, config, globals: { cacheStorage } });
  const answer = (url, options) => {
    if (url.includes('/visitor_id')) return { json: { responseContext: { visitorData: 'v' } } };
    assert.strictEqual(JSON.parse(options.body).videoId, id);
    return { json: {
      playabilityStatus: { status: 'OK' },
      videoDetails: { isLiveContent: true },
      streamingData: { adaptiveFormats: [160000, 128000].map((bitrate) => ({
        mimeType: 'audio/webm', bitrate, url: 'https://rr1.googlevideo.com/videoplayback?expire=4000000000&b=' + bitrate,
      })) },
    } };
  };
  const play = (quality, bitrate, sends) => {
    const got = run('stream.js', { id }, answer, { quality });
    assert.strictEqual(got.result.data.bitrate, bitrate);
    assert.strictEqual(got.calls.length, sends);
    if (sends === 1) assert.strictEqual(got.calls[0].options.headers['X-Goog-Visitor-Id'], 'v');
  };
  play('Highest', 160000, 2);
  assert.strictEqual(cacheStorage.getItem(oldKey), null);
  assert.deepStrictEqual(Object.keys(storage), [prefix + 'visitor']);
  play('Highest', 160000, 0);
  play('Data Saver', 128000, 1);
  play('Data Saver', 128000, 0);
  play('Highest', 160000, 0);
  cacheStorage.clear();
  play('Highest', 160000, 1);
  assert.throws(() => run('stream.js', { id, fresh: true }, () => { throw new Error('offline'); }, { quality: 'Highest' }), /offline/);
  play('Highest', 160000, 1);
  const key = oldKey + ':high';
  cacheStorage.setItem(key, JSON.stringify({ e: 4e12, v: { expiresAtMs: Date.now() - 1, bitrate: 1 } }));
  play('Highest', 160000, 1);

  const lyrics = (webSession) => run('lyrics.js', { id }, () => ({ json: {
    responseContext: { visitorData: webSession ? 'account' : 'guest' },
    contents: { tabs: [{ tabRenderer: { unselectable: true } }] },
  } }), { webSession });
  delete storage[prefix + 'visitor'];
  storage.old = 'x'.repeat(65533);
  assert.strictEqual(lyrics(false).result.data, null);
  assert.deepStrictEqual(Object.keys(storage), [prefix + 'ytm:vd']);
  cacheStorage.clear();
  assert.strictEqual(lyrics(false).calls[0].options.headers['X-Goog-Visitor-Id'], 'guest');
  const before = { ...storage };
  assert.strictEqual(lyrics(true).result.data, null);
  assert.ok(run('stream.js', { id, fresh: true }, answer, { webSession: true }).result.ok);
  assert.deepStrictEqual(storage, before);

  // A "more" target can contain a visitor tied to this response. It is
  // needed to follow the link now, but must not survive a signed-in call.
  cacheStorage.clear();
  const artist = require('../../fixtures/' + slug + '/contract.json').cases.find(c => c.script === 'music.artist');
  const json = JSON.parse(JSON.stringify(artist.fake[0].body));
  json.responseContext = { visitorData: 'account' };
  const shelf = json.contents.singleColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[0];
  shelf.musicShelfRenderer.bottomEndpoint = { browseEndpoint: { browseId: 'VLOLAK5uy_songs' } };
  const page = run('artist.js', artist.input, () => ({ json }), { webSession: true });
  assert.strictEqual(JSON.parse(page.result.data.sections[0].more.input).v, undefined);
  assert.deepStrictEqual(cacheStorage.snapshot(), {});
  assert.deepStrictEqual(storage, before);
  assert.strictEqual(lyrics(false).calls[0].options.headers['X-Goog-Visitor-Id'], 'guest');
}

module.exports = { checkSessions };

// The contract runner matches URLs only. Check the IDs inside POST bodies too.
function checkRequests(slug, expected) {
  const { cases } = require('../../fixtures/' + slug + '/contract.json');
  const { script } = require('../../../src/streaming/' + slug + '/plugin.json');
  for (const sample of cases) {
    if (sample.error || sample.script === 'music.stream' || !sample.fake?.some(f => f.method === 'POST')) continue;
    const replies = sample.fake.slice();
    const got = runScript('streaming/' + slug, script[sample.script], sample.input, () => {
      const reply = replies.shift();
      return { json: reply.body, status: reply.status };
    });
    const actual = got.calls.map(({ options }) => {
      const body = JSON.parse(options.body);
      delete body.context;
      return body;
    });
    assert.deepStrictEqual(actual, expected(sample.script, sample.input), JSON.stringify(sample.input));
    assert.ok(got.result.ok);
  }
}

module.exports.checkRequests = checkRequests;
