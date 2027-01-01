#!/usr/bin/env node
// Copies the app's docs/plugin-host-api.md into the skill, so that the skill works without the app repository.
// The copy comes from one app commit, kept in tools/app-commit.txt; it must be on the app's dev branch.
//   node tools/sync_host_api.js [commit]             copy from that commit (default HEAD) and pin it
//   node tools/sync_host_api.js [source.md] --check  compare with source.md (default: the pinned commit)
// The app repository is HILODY_APP, or ../hilody-community.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const check = args.includes('--check');
const arg = args.find((a) => a !== '--check');
const root = path.resolve(__dirname, '..');
const app = path.resolve(process.env.HILODY_APP || path.join(root, '..', 'hilody-community'));
const pin = path.join(__dirname, 'app-commit.txt');
const target = path.join(root, 'skills', 'hilody-plugin', 'references', 'host-api.md');

const git = (...a) => execFileSync('git', ['-C', app, ...a], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

// Without the app repository there is nothing to compare with; CI and HILODY_APP promise one.
if (check && !arg && !fs.existsSync(app) && !process.env.CI && !process.env.HILODY_APP) {
  console.log(`skipped: ${app} is not here`);
  process.exit(0);
}

let commit;
let source;
try {
  if (check && arg) source = fs.readFileSync(arg, 'utf8');
  else {
    const ref = check ? fs.readFileSync(pin, 'utf8').trim() : arg || 'HEAD';
    // A branch name as the pin would compare with whatever the branch holds today.
    if (check && !/^[0-9a-f]{40}$/.test(ref)) fail('tools/app-commit.txt must hold a full commit id');
    commit = git('rev-parse', '--verify', `${ref}^{commit}`).trim();
    source = git('show', `${commit}:docs/plugin-host-api.md`);
  }
} catch (e) {
  fail(`cannot read the app's plugin-host-api.md (a git fetch in ${app} may help): ${e.message}`);
}

const base = 'https://github.com/hilody/hilody/blob/dev/docs/';
const text = source.replace(/\r\n/g, '\n')
  // Code matches first and stays as it is; links to other files get their full address.
  .replace(/^```[\s\S]*?^```|`[^`\n]+`|\]\((?!#|https?:|mailto:)([^)\s]+)\)/gm, (all, href) => (href ? `](${new URL(href, base)})` : all));
const page = `<!-- Copied by tools/sync_host_api.js from docs/plugin-host-api.md of the app. Do not edit. -->\n\n${text.trimEnd()}\n`;

if (!check) {
  fs.writeFileSync(target, page);
  fs.writeFileSync(pin, `${commit}\n`);
  console.log(`wrote ${path.relative(root, target)} from app commit ${commit}`);
} else if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== page) {
  fail('references/host-api.md is out of date: run node tools/sync_host_api.js <app commit>');
} else console.log('ok host-api.md is up to date');
