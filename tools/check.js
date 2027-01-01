#!/usr/bin/env node
/**
 * Unified check runner for hilody-plugins.
 *
 * Usage:
 *   node tools/check.js              # run offline suite (every group, without the checks in NETWORK)
 *   node tools/check.js ai-chat      # run a single group: ai-chat | translate | metadata | catalog | templates | lyrics | streaming
 *   node tools/check.js plugin <slug>...  # the contract rules for these plugins only
 *   node tools/check.js all          # run all groups (includes live network checks in lyrics & streaming)
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const TOOLS = __dirname;
const ROOT = path.resolve(TOOLS, '..');

function run(cmd, args) {
  const label = [cmd].concat(args).join(' ');
  console.log(`\n==> ${label}`);
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
}

// Checks that call the real services: only a named group or `all` runs them.
// Every other check_*.js runs by default, so a new one cannot be left out.
const NETWORK = new Set([
  'check_archive_source.js',
  'check_asmrone_source.js',
  'check_audius_source.js',
  'check_bandcamp_source.js',
  'check_bilibili_source.js',
  'check_ccmixter_source.js',
  'check_frostedsakura_source.js',
  'check_jamendo_source.js',
  'check_jiosaavn_source.js',
  'check_koemimi_source.js',
  'check_kuwo_source.js',
  'check_librivox_source.js',
  'check_nhaccuatui_source.js',
  'check_niconico_source.js',
  'check_podcasts_source.js',
  'check_relisten_source.js',
  'check_soundcloud_source.js',
  'check_tiktok_source.js',
  'check_vovlive_source.js',
  'check_youtube_music_source.js',
  'check_youtube_source.js',
  'check_zingmp3_source.js',
]);

function listJs(relDir) {
  const dir = path.join(TOOLS, relDir);
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.js') && f.startsWith('check_') && (targets.length || !NETWORK.has(f)))
    .sort()
    .map((f) => path.join('tools', relDir, f));
}

const GROUPS = {
  'ai-chat': () => {
    run('node', ['tools/harness/chat_harness.js', '--self-test']);
    for (const f of listJs('checks/ai-chat')) run('node', [f]);
  },
  metadata: () => {
    for (const f of listJs('checks/metadata')) run('node', [f]);
  },
  catalog: () => {
    for (const f of listJs('checks/catalog')) run('node', [f]);
  },
  templates: () => {
    run('node', ['tools/sync_host_api.js', '--check']);
    for (const f of listJs('checks/templates')) run('node', [f]);
  },
  translate: () => {
    for (const f of listJs('checks/translate')) run('node', [f]);
  },
  lyrics: () => {
    for (const f of listJs('checks/lyrics')) run('node', [f]);
  },
  streaming: () => {
    for (const f of listJs('checks/streaming')) run('node', [f]);
  },
};

const targets = process.argv.slice(2);
if (targets[0] === 'plugin') {
  if (targets.length < 2) {
    console.error('usage: node tools/check.js plugin <slug>...');
    process.exit(2);
  }
  try {
    run('node', ['tools/checks/catalog/check_packages.js', ...targets.slice(1)]);
  } catch (e) {
    process.exit(1);
  }
  process.exit(0);
}
const selected = targets.length === 0 || targets.includes('all') ? Object.keys(GROUPS) : targets;

for (const entry of fs.readdirSync(path.join(TOOLS, 'checks'), { withFileTypes: true })) {
  if (entry.isDirectory() && !GROUPS[entry.name]) throw new Error(`tools/checks/${entry.name} is in no group`);
}
for (const f of NETWORK) {
  if (!fs.existsSync(path.join(TOOLS, 'checks/streaming', f))) throw new Error(`NETWORK lists a missing check: ${f}`);
}

for (const name of selected) {
  if (!GROUPS[name]) {
    console.error(`Unknown group: ${name}. Choose from: ${Object.keys(GROUPS).join(', ')}, all`);
    process.exit(2);
  }
  GROUPS[name]();
}

console.log('\nAll selected checks passed.');
