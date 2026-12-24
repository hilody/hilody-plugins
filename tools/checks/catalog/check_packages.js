/**
 * Every plugin of the repository must be one the app installs.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..', '..');
const { check } = require(path.join(ROOT, 'skills', 'hilody-plugin', 'scripts', 'check.js'));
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

// NicoNico: a mylist page link under a user opens the mylist.
const nico = path.join(SRC, 'streaming', 'niconico-source');
const link = 'https://www.nicovideo.jp/user/1/mylist/23';
assert.ok(new RegExp(JSON.parse(fs.readFileSync(path.join(nico, 'plugin.json'), 'utf8')).metadata.regexp).test(link));
const site = vm.createContext({ Response: { success: (data) => data } });
site.load = (name) => vm.runInContext(fs.readFileSync(path.join(nico, 'src', name), 'utf8'), site);
site.load('resolve.js');
assert.strictEqual(site.execute({ url: link }).id, '23');

console.log(`ok packages (${count} plugins)`);
