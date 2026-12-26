#!/usr/bin/env node
/**
 * skills.json and the chat-skills/<id>/SKILL.md files it lists are read by every installed app, which
 * drops an entry or refuses a file without saying why here.
 */

'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const TOOLS = new Set([
  'add_to_playlist', 'browse_source', 'create_playlist', 'get_library_overview', 'get_listening_stats',
  'get_lyrics', 'get_now_playing', 'get_playlist_tracks', 'get_queue', 'get_track_info', 'list_playlists',
  'list_sources', 'play_tracks', 'queue_tracks', 'remove_from_playlist', 'remove_from_queue',
  'search_library', 'search_source',
]);
const VARIABLES = new Set(['now_playing', 'title', 'artist', 'album', 'lyrics', 'queue']);
/** What the app's cleaner removes or rewrites, `\n` and tab aside. */
const HIDDEN = /[\x00-\x08\x0B-\x1F\x7F-\x9F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/u;

const length = (text) => [...text].length;

/** [files] maps each folder of chat-skills/ to the bytes of its SKILL.md. */
function problems(catalog, files) {
  const found = [];
  if (!Array.isArray(catalog.data) || catalog.data.length) found.push('data is not an empty array');
  if (!Array.isArray(catalog.skills)) return [...found, 'skills is not an array'];
  if (catalog.skills.length > 500) found.push('more than 500 skills');
  const ids = catalog.skills.map((e) => e.id);
  if (String(ids) !== String([...new Set(ids)].sort())) found.push('ids are not unique and sorted');
  for (const id of Object.keys(files)) if (!ids.includes(id)) found.push(`${id}: not in skills.json`);

  for (const e of catalog.skills) {
    const bad = (message) => found.push(`${e.id}: ${message}`);
    const bytes = files[e.id];
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(e.id)) bad('bad id');
    if (!bytes) {
      bad('no SKILL.md');
      continue;
    }
    if (e.schema !== 1) bad('schema is not 1');
    if (!Number.isInteger(e.version) || e.version < 1 || e.version > 1000000) bad('version is not 1 to 1000000');
    for (const [key, min, max] of [['name', 1, 40], ['description', 1, 1024], ['author', 0, 80]]) {
      const v = e[key];
      if (typeof v !== 'string' || v !== v.trim() || length(v) < min || length(v) > max || /[\t\n]/.test(v)) bad(`${key} is not one line of ${min} to ${max} characters`);
      else if (HIDDEN.test(v)) bad(`${key} holds a hidden character`);
    }
    if (!Array.isArray(e.tools) || e.tools.length > 64) bad('tools is not a list of at most 64');
    else for (const tool of e.tools) if (!TOOLS.has(tool)) bad(`unknown tool ${tool}`);
    if (e.path !== `chat-skills/${e.id}/SKILL.md`) bad('path is not its SKILL.md');
    if (bytes.length > 65536) bad('file is larger than 64 KiB');
    if (e.size !== bytes.length) bad('size does not match the file');
    if (e.sha256 !== crypto.createHash('sha256').update(bytes).digest('hex')) bad('sha256 does not match the file');

    const text = bytes.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(bytes)) bad('file is not UTF-8');
    if (text.includes('\r')) bad('file has \\r line breaks');
    if (HIDDEN.test(text.replace(/\r/g, ''))) bad('file holds a hidden character');
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
    if (!match) {
      bad('no frontmatter between two --- lines');
      continue;
    }
    const [, front, rest] = match;
    if (front.includes('\t')) bad('frontmatter holds a tab');
    // The file the user reads and installs must say what the store row said.
    const value = (key) => {
      const line = new RegExp(`^(?:  )?${key}: (".*")$`, 'm').exec(front);
      try {
        return line ? JSON.parse(line[1]) : undefined;
      } catch {
        return undefined;
      }
    };
    const tools = value('allowed-tools');
    if (value('name') !== e.id) bad('name in the file is not the id');
    if (value('hilody-display-name') !== e.name) bad('name does not match the file');
    if (value('description') !== e.description) bad('description does not match the file');
    if (value('author') !== e.author) bad('author does not match the file');
    if (value('version') !== String(e.version)) bad('version does not match the file');
    if ((tools === undefined) !== (value('hilody-tools') === 'none')) bad('needs either allowed-tools or hilody-tools: "none"');
    if (String((tools || '').split(' ').filter(Boolean)) !== String(e.tools)) bad('tools do not match the file');

    const body = rest.replace(/^\n/, '').replace(/\n$/, '');
    if (!body.trim() || length(body) > 8000) bad('instructions are not 1 to 8000 characters');
    for (const [, name] of body.matchAll(/\{\{([^{}]*)\}\}/g)) {
      if (!VARIABLES.has(name.trim())) bad(`unknown variable {{${name}}}`);
    }
  }
  return found;
}

function selfTest() {
  const good = [
    '---', 'name: "a"', 'description: "d"', 'allowed-tools: "get_queue"', 'metadata:',
    '  hilody-display-name: "A"', '  author: "hilody"', '  version: "1"', '---', '', 'Đọc {{lyrics}}.', '',
  ].join('\n');
  const entry = (text, change) => ({
    id: 'a', schema: 1, version: 1, name: 'A', author: 'hilody', description: 'd', tools: ['get_queue'],
    path: 'chat-skills/a/SKILL.md', size: Buffer.byteLength(text),
    sha256: crypto.createHash('sha256').update(text).digest('hex'), ...change,
  });
  const run = (text, change, top) => problems({ data: [], skills: [entry(text, change)], ...top }, { a: Buffer.from(text) });
  const check = (message, text = good, change, top) => {
    const found = run(text, change, top);
    assert(found.some((line) => message.test(line)), `self-test: expected ${message}, got ${found}`);
  };
  assert.deepStrictEqual(run(good), []);

  check(/data is not an empty array/, good, {}, { data: undefined });
  check(/skills is not an array/, good, {}, { skills: {} });
  check(/not in skills\.json/, good, {}, { skills: [] });
  check(/no SKILL\.md/, good, { id: 'b' });
  check(/sha256 does not match/, good, { sha256: '0'.repeat(64) });
  check(/size does not match/, good, { size: 1 });
  check(/version does not match/, good, { version: 2 });
  check(/name is not one line of 1 to 40/, good, { name: 'x'.repeat(41) });
  check(/tools do not match/, good, { tools: [] });
  check(/unknown tool web_search/, good.replace('"get_queue"', '"web_search"'), { tools: ['web_search'] });
  check(/needs either allowed-tools/, good.replace('allowed-tools: "get_queue"\n', ''), { tools: [] });
  check(/unknown variable \{\{input\}\}/, good.replace('lyrics', 'input'));
  check(/hidden character/, good.replace('Đọc', 'Đ\u200bọc'));
  check(/hidden character/, good.replace('Đọc', 'Đ\u202eọc'));
  check(/\\r line breaks/, good.replace(/\n/g, '\r\n'));
  check(/instructions are not 1 to 8000/, good.replace('Đọc {{lyrics}}.', 'x'.repeat(8001)));
}

selfTest();
const dir = path.join(ROOT, 'chat-skills');
const files = {};
for (const id of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  const file = path.join(dir, id, 'SKILL.md');
  if (fs.existsSync(file)) files[id] = fs.readFileSync(file);
}
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills.json'), 'utf8'));
const found = problems(catalog, files);
if (found.length) {
  console.error(`Skill catalogue check failed (skills.json):\n  ${found.join('\n  ')}`);
  process.exit(1);
}
console.log(`ok   chat skills: ${catalog.skills.length}`);
