// The rules of the plugin contract that the app's two verdict files do not hold yet.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPTS = path.join(__dirname, '..', '..', '..', 'skills', 'hilody-plugin', 'scripts');
const { run, createCacheStorage } = require(path.join(SCRIPTS, 'run.js'));
const { webPageFits } = require(path.join(SCRIPTS, 'check.js'));

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hilody-contract-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));

// --- cacheStorage ---------------------------------------------------------------

{
  const cache = createCacheStorage({}, 10);
  cache.setItem('a', '1234');
  cache.setItem('b', '1234');
  assert.strictEqual(cache.getItem('a'), '1234');
  // Full: what was written longest ago goes, a read does not keep it.
  cache.setItem('c', '1');
  assert.deepStrictEqual(cache.snapshot(), { b: '1234', c: '1' });
  cache.setItem('b', '12');
  cache.setItem('d', '12345');
  assert.deepStrictEqual(Object.keys(cache.snapshot()), ['b', 'd']);
  assert.throws(() => cache.setItem('b', '1234567890'), { name: 'QuotaExceededError' });
  assert.strictEqual(cache.getItem('b'), '12');
  cache.removeItem('b');
  assert.strictEqual(cache.getItem('b'), null);
  cache.clear();
  assert.strictEqual(cache.bytes(), 0);
}

/** Runs `body` as the only script of a package made from `manifest`. */
function script(manifest, key, body, input = {}) {
  const dir = fs.mkdtempSync(path.join(temp, 'p-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify(manifest));
  for (const file of new Set(Object.values(manifest.script))) {
    fs.writeFileSync(path.join(dir, 'src', file), `function execute(input) {\n${body}\n}\n`);
  }
  return run(dir, key, input, { fake: [] });
}

const SOURCE = {
  metadata: { apiVersion: 1, type: 'streaming', name: 'N', version: 1 },
  script: { search: 's.js' },
};

{
  const out = script(SOURCE, 'search', `
    cacheStorage.setItem('k', 'v');
    var full = '';
    try { cacheStorage.setItem('big', new Array(1048578).join('a')); } catch (e) { full = e.name; }
    return Response.success({ items: [{ id: '1', title: cacheStorage.getItem('k') + ' ' + full }] });`, { query: 'q' });
  assert.strictEqual(out.outcome, 'success', out.refused.join());
  assert.strictEqual(out.data.items[0].title, 'v QuotaExceededError');

  // Error kinds.
  for (const kind of ['restricted', 'live', 'unavailable', 'auth']) {
    const answer = script(SOURCE, 'search', `return Response.error('x', { kind: '${kind}' });`, { query: 'q' });
    assert.deepStrictEqual([answer.error.kind, answer.dropped], [kind, []], kind);
  }
  const unknown = script(SOURCE, 'search', `return Response.error('x', { kind: 'vip' });`, { query: 'q' });
  assert.strictEqual(unknown.error.kind, 'server');
  assert.match(unknown.dropped.join(), /"vip" is unknown/);
}

// --- the shared limits ------------------------------------------------------------

{
  const link = (length) => 'https://site.com/' + 'a'.repeat(length - 'https://site.com/'.length);
  assert.ok(webPageFits(link(2048)));
  assert.ok(!webPageFits(link(2049)));

  const cards = (card) => script(SOURCE, 'search', `return Response.success({ items: [${JSON.stringify(card)}] });`, { query: 'q' });
  const kept = (card) => assert.deepStrictEqual(cards(card).dropped, [], JSON.stringify(card).slice(0, 80));
  const left = (card) => assert.strictEqual(cards(card).dropped.length, 1, JSON.stringify(card).slice(0, 80));
  const card = { id: '1', title: 'T' };
  kept({ ...card, id: 'a'.repeat(256) });
  left({ ...card, id: 'a'.repeat(257) });
  kept({ ...card, webUrl: link(2048), artworkUrl: link(2048), durationMs: 86400000 });
  left({ ...card, webUrl: link(2049) });
  left({ ...card, artworkUrl: link(2049) });
  left({ ...card, durationMs: 86400001 });

  const lyrics = { metadata: { ...SOURCE.metadata, type: 'lyrics' }, script: { search: 's.js', lyrics: 's.js' } };
  const found = (more) => script(lyrics, 'search',
    `return Response.success([${JSON.stringify({ id: '1', title: 'T', artist: 'A', ...more })}]);`, { text: 'q' }).dropped.join();
  assert.strictEqual(found({ durationMs: 86400000, artworkUrl: link(2048) }), '');
  assert.match(found({ durationMs: 86400001 }), /durationMs/);
  assert.match(found({ artworkUrl: 'http://site.com/a' }), /artworkUrl/);

  const info = { metadata: { ...SOURCE.metadata, type: 'metadata' }, script: { song: 's.js' } };
  const song = (more) => script(info, 'song',
    `return Response.success([${JSON.stringify({ id: '1', title: 'T', artists: ['A'], ...more })}]);`).dropped.join();
  assert.strictEqual(song({ durationMs: 86400000, artworkUrl: link(2048) }), '');
  assert.match(song({ durationMs: 86400001 }), /durationMs/);
  assert.match(song({ artworkUrl: link(2049) }), /artworkUrl/);
}

console.log('ok contract');
