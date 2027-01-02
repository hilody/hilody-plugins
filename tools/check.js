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
  // Mixed checks run offline by default. Use LIVE=1 node tools/check.js streaming for both parts.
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
