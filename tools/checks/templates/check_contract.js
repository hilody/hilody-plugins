// The rules of the plugin contract that the app's two verdict files do not hold
// yet. contract_*_verdicts.json have the format of those files, so the app's own
// copies can replace them once it reads the new forms.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPTS = path.join(__dirname, '..', '..', '..', 'skills', 'hilody-plugin', 'scripts');
const { run, validate, createCacheStorage } = require(path.join(SCRIPTS, 'run.js'));
const { check, parseManifest, webPageFits, Refused } = require(path.join(SCRIPTS, 'check.js'));

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hilody-contract-'));
process.on('exit', () => fs.rmSync(temp, { recursive: true, force: true }));

// --- the manifest -----------------------------------------------------------------

for (const c of require('./contract_manifest_verdicts.json').cases) {
  let manifest = null;
  try {
    manifest = parseManifest(c.manifest);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
  }
  assert.deepStrictEqual([!!manifest, manifest ? manifest.kind : undefined], [c.accept, c.kind], c.name);
}

// No dotted name at all is a broken file, not one for a newer app.
assert.throws(() => parseManifest(JSON.stringify({ metadata: { apiVersion: 1, name: 'N', version: 1 }, script: { search: 's.js' } })),
  { place: 'script', message: /role\.verb/ });

// `features` is read before anything else: the rest may be of a shape this version has never seen.
assert.throws(() => parseManifest(JSON.stringify({
  metadata: { apiVersion: 1, features: ['x'] }, script: { 'tool.x': 's.js' }, config: { a: { mode: 'new' } },
})), { place: 'metadata.features' });

// --- the answers ------------------------------------------------------------------

for (const c of require('./contract_result_verdicts.json').cases) {
  const out = { refused: [], dropped: [], notes: [] };
  const manifest = { kind: 'streaming', scripts: { 'music.search': 's.js', 'music.stream': 'st.js', tab: 'tab.js' } };
  validate(manifest, c.reader, { manifest, input: c.input || {}, host: manifest, out }, c.output, JSON.stringify(c.output));
  assert.deepStrictEqual([!out.refused.length, !out.refused.length && !!out.dropped.length], [c.accept, c.drops],
    `${c.reader}: ${c.name}: ${out.refused.concat(out.dropped).join('; ')}`);
}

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
  metadata: { apiVersion: 1, name: 'N', version: 1 },
  script: { 'music.search': 's.js' },
};

{
  const out = script(SOURCE, 'music.search', `
    cacheStorage.setItem('k', 'v');
    var full = '';
    try { cacheStorage.setItem('big', new Array(1048578).join('a')); } catch (e) { full = e.name; }
    return Response.success({ items: [{ id: '1', title: cacheStorage.getItem('k') + ' ' + full }] });`, { query: 'q' });
  assert.strictEqual(out.outcome, 'success', out.refused.join());
  assert.strictEqual(out.data.items[0].title, 'v QuotaExceededError');

  // Error kinds.
  for (const kind of ['restricted', 'live', 'unavailable', 'auth']) {
    const answer = script(SOURCE, 'music.search', `return Response.error('x', { kind: '${kind}' });`, { query: 'q' });
    assert.deepStrictEqual([answer.error.kind, answer.dropped], [kind, []], kind);
  }
  const unknown = script(SOURCE, 'music.search', `return Response.error('x', { kind: 'vip' });`, { query: 'q' });
  assert.strictEqual(unknown.error.kind, 'server');
  assert.match(unknown.dropped.join(), /"vip" is unknown/);
}

// --- the shared limits ------------------------------------------------------------

{
  const link = (length) => 'https://site.com/' + 'a'.repeat(length - 'https://site.com/'.length);
  assert.ok(webPageFits(link(2048)));
  assert.ok(!webPageFits(link(2049)));

  const cards = (card) => script(SOURCE, 'music.search', `return Response.success({ items: [${JSON.stringify(card)}] });`, { query: 'q' });
  const kept = (card) => assert.deepStrictEqual(cards(card).dropped, [], JSON.stringify(card).slice(0, 80));
  const left = (card) => assert.strictEqual(cards(card).dropped.length, 1, JSON.stringify(card).slice(0, 80));
  const card = { id: '1', title: 'T' };
  kept({ ...card, id: 'a'.repeat(256) });
  left({ ...card, id: 'a'.repeat(257) });
  kept({ ...card, webUrl: link(2048), artworkUrl: link(2048), durationMs: 86400000 });
  left({ ...card, webUrl: link(2049) });
  left({ ...card, artworkUrl: link(2049) });
  left({ ...card, durationMs: 86400001 });

  const lyrics = { metadata: SOURCE.metadata, script: { 'lyrics.search': 's.js', 'lyrics.get': 's.js' } };
  const found = (more) => script(lyrics, 'lyrics.search',
    `return Response.success([${JSON.stringify({ id: '1', title: 'T', artist: 'A', ...more })}]);`, { text: 'q' }).dropped.join();
  assert.strictEqual(found({ durationMs: 86400000, artworkUrl: link(2048) }), '');
  assert.match(found({ durationMs: 86400001 }), /durationMs/);
  assert.match(found({ artworkUrl: 'http://site.com/a' }), /artworkUrl/);

  const info = { metadata: SOURCE.metadata, script: { 'info.search': 's.js' } };
  const song = (more) => script(info, 'info.search',
    `return Response.success([${JSON.stringify({ id: '1', title: 'T', artists: ['A'], ...more })}]);`).dropped.join();
  assert.strictEqual(song({ durationMs: 86400000, artworkUrl: link(2048) }), '');
  assert.match(song({ durationMs: 86400001 }), /durationMs/);
  assert.match(song({ artworkUrl: link(2049) }), /artworkUrl/);
}

// --- what the app accepts and ignores, which a plugin never means -----------------

{
  const found = (scripts, { metadata = {}, ...root } = {}) => {
    const dir = fs.mkdtempSync(path.join(temp, 'l-'));
    fs.mkdirSync(path.join(dir, 'src'));
    const manifest = {
      metadata: { ...SOURCE.metadata, ...metadata },
      script: Object.fromEntries(scripts.map((key) => [key, 's.js'])),
      ...root,
    };
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(dir, 'src', 's.js'), 'function execute() {}');
    return check(dir).filter((p) => p.place !== 'script.music.stream').map((p) => `${p.level} ${p.place}`);
  };
  assert.deepStrictEqual(found(['music.search', 'tab']), []);
  assert.deepStrictEqual(found(['music.search', 'stream']), ['error script.stream']);
  assert.deepStrictEqual(found(['music.search', 'music.serach']), ['error script.music.serach']);
  assert.deepStrictEqual(found(['music.search', 'tool.x']), ['warning script.tool.x']);
  const chat = { chat: {}, config: { model: { title: 'M', mode: 'select', custom: true } } };
  assert.ok(found(['chat.reply'], chat).includes('error metadata.usesAi'));
  assert.ok(!found(['chat.reply'], { ...chat, metadata: { usesAi: true } }).includes('error metadata.usesAi'));
  const translate = { languages: ['vi'] };
  assert.deepStrictEqual(found(['translate.lines'], { translate }), []);
  assert.deepStrictEqual(found(['music.search'], { translate }), ['error translate']);
  const config = { model: chat.config.model, style: chat.config.model, customInstruction: { title: 'C', mode: 'input' } };
  config.model = { ...config.model, required: true };
  assert.ok(found(['translate.lines', 'romanize.lines'], { metadata: { usesAi: true }, translate, config })
    .includes('warning script.romanize.lines'));
  assert.deepStrictEqual(found(['music.search'], { metadata: { type: 'streaming', hosts: [] } }),
    ['warning metadata.type', 'warning metadata.hosts']);
}

// --- a script of the plugin's own -------------------------------------------------

{
  const manifest = { metadata: SOURCE.metadata, script: { 'music.home': 'h.js', 'music.search': 's.js', 'music.stream': 'st.js', tab: 'tab.js', same: 's.js' } };
  const tabs = (name) => script(manifest, 'music.home', `return Response.success([{ title: 'T', script: 'tab' }, { title: 'U', script: '${name}' }]);`).dropped.length;
  for (const name of ['tab', 'tab.js']) assert.strictEqual(tabs(name), 0, name);
  for (const name of ['music.stream', 'st.js', 'music.x', 'same', 's.js']) assert.strictEqual(tabs(name), 1, name);
}

// --- the input of the lyrics scripts ----------------------------------------------

for (const [key, scripts] of [['lyrics.get', ['lyrics.search', 'lyrics.get']], ['music.lyrics', ['music.search', 'music.lyrics']]]) {
  const manifest = { metadata: SOURCE.metadata, script: Object.fromEntries(scripts.map((name) => [name, 's.js'])) };
  const get = (input) => script(manifest, key, 'return Response.success(null);', input);
  assert.strictEqual(get({ id: '1' }).outcome, 'success', key);
  assert.match(get('1').refused.join(), /with \{"id"/, key);
}

console.log('ok contract');
