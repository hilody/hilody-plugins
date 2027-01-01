/**
 * Every plugin of the repository must be one the app installs.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const SCRIPTS = path.join(ROOT, 'skills', 'hilody-plugin', 'scripts');
const { run } = require(path.join(SCRIPTS, 'run.js'));
const { pluginProblems, repoProblems, VIEW_ONLY } = require('./plugin_rules');
const SRC = path.join(ROOT, 'src');

// Each rule of the repository takes the right plugin and refuses the wrong one.
{
  const good = { metadata: { author: 'hilody' }, script: { 'music.search': 's.js', 'music.stream': 't.js' } };
  const of = (metadata, script = good.script, folder = 'streaming', slug = 'x', code = '') =>
    repoProblems(folder, slug, { metadata: { ...good.metadata, ...metadata }, script }, [['s.js', code]]).length;
  const view = { 'music.search': 's.js' };
  assert.strictEqual(of({}), 0);
  assert.strictEqual(of({}, view, 'streaming', VIEW_ONLY[0]), 0);
  assert.strictEqual(of({}, good.script, 'streaming', VIEW_ONLY[0]), 1);
  assert.strictEqual(of({}, view), 1);
  assert.strictEqual(of({ type: 'streaming' }), 1);
  assert.strictEqual(of({ hosts: [] }), 1);
  assert.strictEqual(of({ usesAi: true }), 1);
  assert.strictEqual(of({ author: 'Hilody Contributors' }), 1);
  assert.strictEqual(of({ author: ' ' }), 1);
  assert.strictEqual(of({ usesAi: true }, { 'chat.reply': 'c.js' }, 'ai-chat'), 0);
  assert.strictEqual(of({}, { 'chat.reply': 'c.js' }, 'ai-chat'), 1);
  assert.strictEqual(of({}, { 'translate.lines': 't.js' }, 'lyrics'), 2);
  for (const code of ['card.albums = [x];', 'x = { albums: [{ id: 1 }] };', 'more: { filter: "a" }', 's.more = { filter: a };',
    'typeof cacheStorage']) assert.strictEqual(of({}, good.script, 'streaming', 'x', code), 1, code);
  for (const code of ['var albums = [];', 'card.album = { title: a };', 'more: { script: "tab" }', 'cacheStorage.getItem(k)']) {
    assert.strictEqual(of({}, good.script, 'streaming', 'x', code), 0, code);
  }
}

// The builder stops on a plugin that is not (wholly) in the current form.
execFileSync('python3', ['-I', '-c', `
import sys, runpy
old_form = runpy.run_path(sys.argv[1])["old_form"]
good = {"music.search": "s.js"}
assert not old_form("streaming", {"metadata": {}, "script": good})
assert not old_form("ai-chat", {"metadata": {"usesAi": True}, "script": {"chat.reply": "c.js"}})
for meta, script in [({"type": "streaming"}, good), ({"hosts": []}, good), ({}, {"search": "s.js"}),
                     ({}, {**good, "stream": "t.js"}), ({"usesAi": True}, good), ({}, {"music.stream": "t.js"})]:
    assert old_form("streaming", {"metadata": meta, "script": script}), (meta, script)

# It stops before writing when one plugin is old.
import pathlib, tempfile, json
main = runpy.run_path(sys.argv[1])
with tempfile.TemporaryDirectory() as tmp:
    plugin = pathlib.Path(tmp) / "streaming" / "x"
    plugin.mkdir(parents=True)
    (plugin / "plugin.json").write_text(json.dumps({"metadata": {"type": "streaming"}, "script": good}))
    main["plugin_dirs"].__globals__["SRC"] = pathlib.Path(tmp)
    try:
        main["plugin_dirs"]()
    except SystemExit as stop:
        assert "streaming/x" in str(stop)
    else:
        raise AssertionError("an old plugin was taken")
`, path.join(ROOT, 'tools', 'build.py')]);

const folders = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const all = folders(SRC).flatMap((type) => folders(path.join(SRC, type)).map((slug) => [type, slug]));

// With slugs, only the rules of those plugins: the others may still be in the old form.
const asked = process.argv.slice(2);
for (const slug of asked) assert.ok(all.some((p) => p[1] === slug), `no plugin "${slug}" in src/`);
const errors = all.filter((p) => !asked.length || asked.includes(p[1]))
  .flatMap(([type, slug]) => pluginProblems(type, slug).map((what) => `${type}/${slug}: ${what}`));
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
if (asked.length) {
  console.log(`ok ${asked.join(', ')}`);
  process.exit(0);
}

// The build only writes: a package whose source is gone would stay downloadable.
const slugs = new Set(all.map((p) => p[1]));
const leftovers = (built) => built.filter((name) => !slugs.has(name));
assert.deepStrictEqual(leftovers(['gone-source']), ['gone-source']);
assert.deepStrictEqual(leftovers(folders(path.join(ROOT, 'dist'))), [], 'built packages without a source (delete them)');

// Not offered in any catalogue while their songs cannot be played (HIDDEN in tools/build.py).
const HIDDEN = ['deezer', 'genie', 'jellyfin', 'melon'];
const catalog = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')).data;
for (const file of ['plugins.json', 'plugins-basic.json', 'plugins-streaming.json']) {
  assert.deepStrictEqual(catalog(file).map((e) => e.slug).filter((slug) => HIDDEN.includes(slug)), [], `${file}: hidden sources`);
  for (const entry of catalog(file)) {
    const [type] = all.find((p) => p[1] === entry.slug);
    const manifest = JSON.parse(fs.readFileSync(path.join(SRC, type, entry.slug, 'plugin.json'), 'utf8'));
    const where = `${file}: ${entry.slug}`;
    assert.deepStrictEqual(entry.scripts, Object.keys(manifest.script), `${where}: scripts`);
    assert.strictEqual(entry.usesAi, manifest.metadata.usesAi, `${where}: usesAi`);
    assert.deepStrictEqual(entry.features, manifest.metadata.features, `${where}: features`);
    for (const key of ['type', 'hosts']) assert.ok(!(key in entry), `${where}: ${key}`);
  }
}

// Podcasts plays an episode from any https address.
const podcasts = path.join(SRC, 'streaming', 'podcasts');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(podcasts, 'src', 'common.js'), 'utf8'), context);
assert.strictEqual(context.STREAM_HOSTS, undefined, 'podcasts: the host list is gone');
assert.ok(context.playable('https://anchor.fm/a.mp3'));
assert.ok(context.playable('https://example.org/a.mp3'));
assert.ok(context.playable('https://anchor.fm:8443/a.mp3'));
assert.ok(!context.playable('http://anchor.fm/a.mp3'));
// Episodes it may not play are left out, nothing found is an answer, the filters are the app's.
const show = { collectionId: 1, collectionName: 'Show', artistName: 'Host' };
const episode = (trackId, episodeUrl) => ({ ...show, trackId, trackName: `Episode ${trackId}`, episodeUrl });
const itunes = [{ url: 'itunes.apple.com', status: 200, body: { results: [show, episode(2, 'https://example.org/2.mp3'), episode(3, 'http://example.org/3.mp3')] } }];
const nothing = [{ url: 'itunes.apple.com', status: 200, body: { results: [] } }];
assert.deepStrictEqual(run(podcasts, 'music.album', { id: '1' }, { fake: itunes }).data.tracks.map((t) => t.id), ['1:2']);
assert.strictEqual(run(podcasts, 'music.stream', { id: '1:2' }, { fake: itunes }).outcome, 'success');
assert.strictEqual(run(podcasts, 'music.stream', { id: '1:3' }, { fake: itunes }).error.kind, 'unavailable');
for (const query of ['', 'x']) {
  const out = run(podcasts, 'music.search', { query }, { fake: nothing });
  assert.deepStrictEqual([out.outcome, out.dropped], ['success', []], query);
}
// Its memory of episodes keeps the newest and never fills the 64 KiB up.
const kept = new Map();
context.localStorage = {
  getItem: (k) => (kept.has(k) ? kept.get(k) : null),
  removeItem: (k) => kept.delete(k),
  setItem(k, v) {
    const size = [...kept].reduce((sum, [a, b]) => sum + (a === k ? 0 : a.length + b.length), k.length + v.length);
    if (size > 64 * 1024) throw new Error('QuotaExceededError');
    kept.set(k, v);
  },
};
for (let i = 1; i <= 130; i++) context.cacheEpisode(`1:${i}`, { url: `https://anchor.fm/${'a'.repeat(900)}${i}` });
assert.ok(context.readCachedEpisode('1:130').url.endsWith('a130'));
assert.strictEqual(context.readCachedEpisode('1:80'), null);

// NicoNico: a mylist page link under a user opens the mylist.
const nico = path.join(SRC, 'streaming', 'niconico-source');
const link = 'https://www.nicovideo.jp/user/1/mylist/23';
assert.ok(new RegExp(JSON.parse(fs.readFileSync(path.join(nico, 'plugin.json'), 'utf8')).metadata.regexp).test(link));
const site = vm.createContext({ Response: { success: (data) => data } });
site.load = (name) => vm.runInContext(fs.readFileSync(path.join(nico, 'src', name), 'utf8'), site);
site.load('resolve.js');
assert.strictEqual(site.execute({ url: link }).id, '23');

console.log(`ok packages (${all.length} plugins)`);
