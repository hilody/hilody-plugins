#!/usr/bin/env node
/**
 * Unified check runner for hilody-plugins.
 *
 * Usage:
 *   node tools/check.js              # run offline suite (ai-chat, translate, metadata, catalogue, templates, subtitle rules)
 *   node tools/check.js ai-chat      # run a single group: ai-chat | translate | metadata | catalog | templates | lyrics | streaming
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
const selected = targets.length === 0
  ? ['ai-chat', 'translate', 'metadata', 'catalog', 'templates']
  : targets.includes('all')
    ? ['ai-chat', 'translate', 'metadata', 'catalog', 'templates', 'lyrics', 'streaming']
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
  run('node', ['tools/checks/streaming/check_source_harness.js']);
}

console.log('\nAll selected checks passed.');
