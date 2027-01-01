// What this repository asks of one plugin in src/<folder>/<slug>/, beyond what
// the app asks (skills/hilody-plugin/scripts/check.js).
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { check } = require(path.join(ROOT, 'skills', 'hilody-plugin', 'scripts', 'check.js'));
const FOLDERS = require('./folders.json');

// Sources meant to be browsed only. Written out: a playing source that loses its
// "music.stream" by mistake must not pass as view only.
const VIEW_ONLY = ['deezer', 'genie', 'jellyfin', 'melon'];
// Code of the old contract that a run with saved replies may not reach.
const OLD_CODE = [
  [/\.albums\s*=(?!=)|\balbums\s*:\s*\[\s*\{/, 'sends "albums": send "album": {"id"?, "title"}'],
  [/\bmore\s*[:=]\s*\{\s*filter\b/, 'sends "more.filter": give the search filter a "kind"'],
  [/typeof\s+cacheStorage/, 'asks whether cacheStorage exists: every package in role names has it'],
];

function pluginProblems(folder, slug) {
  const dir = path.join(ROOT, 'src', folder, slug);
  const found = check(dir).filter((p) => p.level === 'error').map((p) => `${p.place}: ${p.what}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  const { metadata, script } = manifest;
  const rule = FOLDERS[folder];
  if (!rule) return found.concat(`src/${folder} is not a plugin folder`);
  for (const key of ['type', 'hosts']) {
    if (key in metadata) found.push(`metadata.${key}: old contract, remove it`);
  }
  for (const key of rule.scripts) {
    if (!(key in script)) found.push(`script.${key}: a plugin in src/${folder} needs it`);
  }
  if ((metadata.usesAi === true) !== rule.usesAi) {
    found.push(`metadata.usesAi: ${rule.usesAi ? 'must be true' : 'must be absent'} in src/${folder}`);
  }
  if (typeof metadata.author !== 'string' || !metadata.author.trim()) found.push('metadata.author: missing');
  if (metadata.author === 'Hilody Contributors') found.push('metadata.author: write "hilody"');
  if (folder === 'streaming' && ('music.stream' in script) === VIEW_ONLY.includes(slug)) {
    found.push(`script.music.stream: ${VIEW_ONLY.includes(slug) ? 'this source is view only' : 'missing'}`);
  }
  const code = path.join(dir, 'src');
  for (const file of fs.readdirSync(code).filter((f) => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(code, file), 'utf8');
    for (const [pattern, what] of OLD_CODE) {
      if (pattern.test(text)) found.push(`src/${file}: ${what}`);
    }
  }
  return found;
}

module.exports = { pluginProblems, VIEW_ONLY };
