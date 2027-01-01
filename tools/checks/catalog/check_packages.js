/**
 * Every plugin of the repository must be one the app installs.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..', '..');
const SCRIPTS = path.join(ROOT, 'skills', 'hilody-plugin', 'scripts');
const { check } = require(path.join(SCRIPTS, 'check.js'));
const { run } = require(path.join(SCRIPTS, 'run.js'));
const SRC = path.join(ROOT, 'src');

const errors = [];
let count = 0;
for (const type of fs.readdirSync(SRC, { withFileTypes: true }).filter((d) => d.isDirectory())) {
  for (const slug of fs.readdirSync(path.join(SRC, type.name))) {
    count++;
    for (const p of check(path.join(SRC, type.name, slug))) {
      if (p.level === 'error') errors.push(`${type.name}/${slug}: ${p.place}: ${p.what}`);
    }
  }
}
assert.deepStrictEqual(errors, []);

// The build only writes: a package whose source is gone would stay downloadable.
const folders = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const slugs = new Set(folders(SRC).flatMap((type) => folders(path.join(SRC, type))));
const leftovers = (built) => built.filter((name) => !slugs.has(name));
assert.deepStrictEqual(leftovers(['gone-source']), ['gone-source']);
assert.deepStrictEqual(leftovers(folders(path.join(ROOT, 'dist'))), [], 'built packages without a source (delete them)');

// The catalogues mark a source without `stream` as view only, and no other plugin. The list is
// written out: a playing source that loses its `stream` by mistake must not pass as view only.
const VIEW_ONLY = ['deezer', 'genie', 'jellyfin', 'melon'];
// Not offered in any catalogue while their songs cannot be played (HIDDEN in tools/build.py).
const HIDDEN = ['deezer', 'genie', 'jellyfin', 'melon'];
for (const slug of VIEW_ONLY) {
  const { script } = JSON.parse(fs.readFileSync(path.join(SRC, 'streaming', slug, 'plugin.json'), 'utf8'));
  assert.ok(!('stream' in script), `${slug}: script.stream`);
}
for (const file of ['plugins.json', 'plugins-basic.json', 'plugins-streaming.json']) {
  const listed = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')).data.map((entry) => entry.slug);
  assert.deepStrictEqual(listed.filter((slug) => HIDDEN.includes(slug)), [], `${file}: hidden sources`);
}
for (const file of ['plugins.json', 'plugins-streaming.json']) {
  for (const entry of JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')).data) {
    const { script } = JSON.parse(fs.readFileSync(path.join(SRC, entry.type, entry.slug, 'plugin.json'), 'utf8'));
    const viewOnly = VIEW_ONLY.includes(entry.slug);
    if (entry.type === 'streaming') assert.strictEqual('stream' in script, !viewOnly, `${entry.slug}: script.stream`);
    assert.deepStrictEqual(entry.features || [], viewOnly ? ['browse-only'] : [], `${file}: ${entry.slug}`);
  }
}

// podcasts repeats its host list in a script, to leave out what it may not play.
const podcasts = path.join(SRC, 'streaming', 'podcasts');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(podcasts, 'src', 'common.js'), 'utf8'), context);
const { hosts } = JSON.parse(fs.readFileSync(path.join(podcasts, 'plugin.json'), 'utf8')).metadata;
assert.deepStrictEqual(Array.from(context.STREAM_HOSTS), hosts);
assert.ok(context.playable('https://dts.podtrac.com/a.mp3'));
assert.ok(context.playable('https://anchor.fm/a.mp3'));
assert.ok(!context.playable('https://a.b.podtrac.com/a.mp3'));
assert.ok(!context.playable('http://anchor.fm/a.mp3'));
assert.ok(!context.playable('https://anchor.fm:8443/a.mp3'));
assert.ok(!context.playable('https://example.org/a.mp3'));
// Episodes it may not play are left out, nothing found is an answer, the filters are the app's.
const show = { collectionId: 1, collectionName: 'Show', artistName: 'Host' };
const episode = (trackId, episodeUrl) => ({ ...show, trackId, trackName: `Episode ${trackId}`, episodeUrl });
const itunes = [{ url: 'itunes.apple.com', status: 200, body: { results: [show, episode(2, 'https://anchor.fm/2.mp3'), episode(3, 'https://example.org/3.mp3')] } }];
const nothing = [{ url: 'itunes.apple.com', status: 200, body: { results: [] } }];
assert.deepStrictEqual(run(podcasts, 'album', { id: '1' }, { fake: itunes }).data.tracks.map((t) => t.id), ['1:2']);
assert.strictEqual(run(podcasts, 'stream', { id: '1:2' }, { fake: itunes }).outcome, 'success');
assert.strictEqual(run(podcasts, 'stream', { id: '1:3' }, { fake: itunes }).error.kind, 'unavailable');
for (const query of ['', 'x']) {
  const out = run(podcasts, 'search', { query }, { fake: nothing });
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

console.log(`ok packages (${count} plugins)`);
