#!/usr/bin/env node
/**
 * Unified check runner for hilody-plugins.
 *
 * Usage:
 *   node tools/check.js              # run offline suite (seekbar, ai-chat, translate, subtitle rules)
 *   node tools/check.js ai-chat      # run a single group: seekbar | ai-chat | translate | lyrics | streaming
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

function listJs(relDir) {
  const dir = path.join(TOOLS, relDir);
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.js') && f.startsWith('check_'))
    .sort()
    .map((f) => path.join('tools', relDir, f));
}

const GROUPS = {
  seekbar: () => {
    run('python3', ['-I', 'tools/check_seekbar.py']);
    run('python3', ['-I', 'tools/check_seekbar.py', '--selftest']);
  },
  'ai-chat': () => {
    run('node', ['tools/harness/chat_harness.js', '--self-test']);
    for (const f of listJs('checks/ai-chat')) run('node', [f]);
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
const selected = targets.length === 0
  ? ['seekbar', 'ai-chat', 'translate']
  : targets.includes('all')
    ? ['seekbar', 'ai-chat', 'translate', 'lyrics', 'streaming']
    : targets;

for (const name of selected) {
  if (!GROUPS[name]) {
    console.error(`Unknown group: ${name}. Choose from: ${Object.keys(GROUPS).join(', ')}, all`);
    process.exit(2);
  }
  GROUPS[name]();
}

if (targets.length === 0) {
  run('node', ['tools/checks/streaming/check_subtitle_rules.js']);
}

console.log('\nAll selected checks passed.');
