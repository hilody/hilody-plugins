// What this repository asks of one plugin in src/<folder>/<slug>/, beyond what
// the app asks (skills/hilody-plugin/scripts/check.js).
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { check, isRoleScript } = require(path.join(ROOT, 'skills', 'hilody-plugin', 'scripts', 'check.js'));
const { sampleProblems } = require('./sample_runs');
const FOLDERS = require('./folders.json');

// Sources meant to be browsed only. Written out: a playing source that loses its
// "music.stream" by mistake must not pass as view only.
const VIEW_ONLY = ['apple-music', 'deezer', 'genie', 'jellyfin', 'melon'];
// Script names that are no "role.verb" the app knows: a plugin's own, on
// purpose. Any other is a typo or a half-done rename, which the app never runs.
const OWN_SCRIPTS = ['tab'];
// Warnings of check.js that mean a script is never run.
const NEVER_RUN = /is never called|does nothing without/;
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
  for (const key of Object.keys(script)) {
    if (!isRoleScript(key) && !OWN_SCRIPTS.includes(key)) {
      found.push(`script.${key}: the app runs no script of this name (a typo, or not renamed?); a name meant to be the plugin's own goes in OWN_SCRIPTS of tools/checks/catalog/plugin_rules.js`);
    }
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

function pluginProblems(folder, slug, root = ROOT) {
  const dir = path.join(root, 'src', folder, slug);
  const checked = check(dir);
  const refused = checked.filter((p) => p.level === 'error' || NEVER_RUN.test(p.what)).map((p) => `${p.place}: ${p.what}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  const code = path.join(dir, 'src');
  const sources = fs.readdirSync(code).filter((f) => f.endsWith('.js'))
    .map((f) => [f, fs.readFileSync(path.join(code, f), 'utf8')]);
  const found = refused.concat(repoProblems(folder, slug, manifest, sources));
  // A package the app refuses cannot be run: the samples come after.
  if (checked.some((p) => p.level === 'error')) return found;
  return found.concat(sampleProblems(dir, path.join(root, 'tools', 'fixtures', slug), manifest.script));
}

module.exports = { pluginProblems, repoProblems, VIEW_ONLY };
