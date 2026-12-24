#!/usr/bin/env node
/** The two partial catalogues must split plugins.json: no overlap, nothing lost, packages present. */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const FILES = ['plugins.json', 'plugins-basic.json', 'plugins-streaming.json'];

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
    if (e.type === 'streaming') found.push(`plugins-basic.json holds the streaming plugin ${e.slug}`);
  }
  for (const e of streaming) {
    if (e.type !== 'streaming') found.push(`plugins-streaming.json holds ${e.slug}, whose type is ${e.type}`);
  }
  for (const e of [...all, ...basic, ...streaming]) {
    if (!exists(e.path)) found.push(`${e.slug}: no file at ${e.path}`);
  }
  return [...new Set(found)];
}

function selfTest() {
  const a = { slug: 'a', type: 'lyrics', path: 'a.zip' };
  const b = { slug: 'b', type: 'streaming', path: 'b.zip' };
  const yes = () => true;
  assert.deepStrictEqual(problems([a, b], [a], [b], yes), []);
  const broken = [
    [problems([a, b], [a, b], [b], yes), /b is in both/],
    [problems([a, b], [], [b], yes), /a is in plugins\.json but in neither/],
    [problems([a, b], [{ ...a, path: 'x.zip' }], [b], yes), /basic\.json entries differ/],
    [problems([a, b], [a], [{ ...b, version: 2 }], yes), /streaming\.json entries differ/],
    [problems([a, b], [a, b], [], yes), /basic\.json holds the streaming plugin b/],
    [problems([a, b], [], [a, b], yes), /streaming\.json holds a, whose type is lyrics/],
    [problems([a, b], [a], [b], (p) => p !== 'b.zip'), /b: no file at b\.zip/],
  ];
  for (const [found, message] of broken) {
    assert(found.some((line) => message.test(line)), `self-test: expected ${message}, got ${found}`);
  }
}

selfTest();
const [all, basic, streaming] = FILES.map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')).data);
const found = problems(all, basic, streaming, (p) => fs.existsSync(path.join(ROOT, p)));
if (found.length) {
  console.error(`Catalogue check failed (run python3 tools/build.py):\n  ${found.join('\n  ')}`);
  process.exit(1);
}
console.log(`ok   catalogues: ${all.length} = ${basic.length} basic + ${streaming.length} streaming`);
