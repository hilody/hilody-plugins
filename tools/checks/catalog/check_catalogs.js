#!/usr/bin/env node
/**
 * The two partial catalogues must split plugins.json: no overlap, nothing lost, packages present.
 * No built package may sit inside src/: the packer would have to skip it, and a copy that slips
 * through doubles the size of the plugin's package.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const FILES = ['plugins.json', 'plugins-basic.json', 'plugins-streaming.json'];

const playsMusic = (entry) => (entry.scripts || []).some((name) => name.startsWith('music.'));

function problems(all, basic, streaming, exists) {
  const found = [];
  const slugs = new Set(basic.map((e) => e.slug));
  for (const e of streaming) {
    if (slugs.has(e.slug)) found.push(`${e.slug} is in both plugins-basic.json and plugins-streaming.json`);
  }
  // Order matters: each partial catalogue is plugins.json with the other half left out.
  const wanted = (keep) => JSON.stringify(all.filter(keep));
  const inBasic = new Set(basic.map((e) => e.slug));
  const inStreaming = new Set(streaming.map((e) => e.slug));
  for (const e of all) {
    if (!inBasic.has(e.slug) && !inStreaming.has(e.slug)) found.push(`${e.slug} is in plugins.json but in neither partial catalogue`);
  }
  if (JSON.stringify(basic) !== wanted((e) => inBasic.has(e.slug))) found.push('plugins-basic.json entries differ from plugins.json');
  if (JSON.stringify(streaming) !== wanted((e) => inStreaming.has(e.slug))) found.push('plugins-streaming.json entries differ from plugins.json');
  for (const e of basic) {
    if (playsMusic(e)) found.push(`plugins-basic.json holds the streaming plugin ${e.slug}`);
  }
  for (const e of streaming) {
    if (!playsMusic(e)) found.push(`plugins-streaming.json holds ${e.slug}, which has no music script`);
  }
  for (const e of [...all, ...basic, ...streaming]) {
    if (!exists(e.path)) found.push(`${e.slug}: no file at ${e.path}`);
  }
  return [...new Set(found)];
}

/** Every file under [dir], as paths relative to the repository root. */
function filesUnder(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(path.relative(ROOT, full));
  }
  return out;
}

function builtPackagesIn(files) {
  return files
    .filter((f) => path.basename(f) === 'plugin.zip')
    .map((f) => `${f}: a built package inside src/ (delete it)`);
}

function selfTest() {
  assert.deepStrictEqual(builtPackagesIn(['src/lyrics/a/plugin.json', 'src/lyrics/a/src/main.js']), []);
  assert.deepStrictEqual(builtPackagesIn(['src/lyrics/a/plugin.zip']), ['src/lyrics/a/plugin.zip: a built package inside src/ (delete it)']);
  const a = { slug: 'a', scripts: ['lyrics.search', 'lyrics.get'], path: 'a.zip' };
  const b = { slug: 'b', scripts: ['music.search'], path: 'b.zip' };
  const yes = () => true;
  assert.deepStrictEqual(problems([a, b], [a], [b], yes), []);
  const broken = [
    [problems([a, b], [a, b], [b], yes), /b is in both/],
    [problems([a, b], [], [b], yes), /a is in plugins\.json but in neither/],
    [problems([a, b], [{ ...a, path: 'x.zip' }], [b], yes), /basic\.json entries differ/],
    [problems([a, b], [a], [{ ...b, version: 2 }], yes), /streaming\.json entries differ/],
    [problems([a, b], [a, b], [], yes), /basic\.json holds the streaming plugin b/],
    [problems([a, b], [], [a, b], yes), /streaming\.json holds a, which has no music script/],
    [problems([a, b], [a], [b], (p) => p !== 'b.zip'), /b: no file at b\.zip/],
  ];
  for (const [found, message] of broken) {
    assert(found.some((line) => message.test(line)), `self-test: expected ${message}, got ${found}`);
  }
}

selfTest();
const [all, basic, streaming] = FILES.map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')).data);
const found = [
  ...problems(all, basic, streaming, (p) => fs.existsSync(path.join(ROOT, p))),
  ...builtPackagesIn(filesUnder(path.join(ROOT, 'src'))),
];
if (found.length) {
  console.error(`Catalogue check failed (run python3 tools/build.py):\n  ${found.join('\n  ')}`);
  process.exit(1);
}
const folders = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const folder = Object.fromEntries(folders(path.join(ROOT, 'src'))
  .flatMap((type) => folders(path.join(ROOT, 'src', type)).map((slug) => [slug, type])));
for (const entry of all) {
  const manifest = path.join(ROOT, 'src', folder[entry.slug], entry.slug, 'plugin.json');
  const { metadata } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  assert(typeof metadata.author === 'string' && metadata.author.trim(), `${entry.slug}: missing author`);
  assert.strictEqual(entry.author, metadata.author, `${entry.slug}: catalogue author differs from manifest`);
}
console.log(`ok   catalogues: ${all.length} = ${basic.length} basic + ${streaming.length} streaming`);
