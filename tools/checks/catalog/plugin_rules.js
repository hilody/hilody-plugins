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

/** The repository's own rules, on a manifest and `[file, text]` scripts. */
function repoProblems(folder, slug, { metadata, script }, sources) {
  const rule = FOLDERS[folder];
  if (!rule) return [`src/${folder} is not a plugin folder`];
  const found = [];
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
  for (const [file, text] of sources) {
    for (const [pattern, what] of OLD_CODE) {
      if (pattern.test(text)) found.push(`src/${file}: ${what}`);
    }
  }
  return found;
}

function pluginProblems(folder, slug) {
  const dir = path.join(ROOT, 'src', folder, slug);
  const refused = check(dir).filter((p) => p.level === 'error').map((p) => `${p.place}: ${p.what}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  const code = path.join(dir, 'src');
  const sources = fs.readdirSync(code).filter((f) => f.endsWith('.js'))
    .map((f) => [f, fs.readFileSync(path.join(code, f), 'utf8')]);
  return refused.concat(repoProblems(folder, slug, manifest, sources));
}

module.exports = { pluginProblems, repoProblems, VIEW_ONLY };
