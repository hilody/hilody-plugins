#!/usr/bin/env node
// Copies the app's docs/plugin-host-api.md into the skill, so that the skill works without the app repository.
//   node tools/sync_host_api.js [source.md] [--check]
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = path.resolve(__dirname, '..');
const source = path.resolve(args.find((a) => a !== '--check') || path.join(root, '..', 'hilody-community', 'docs', 'plugin-host-api.md'));
const target = path.join(root, 'skills', 'hilody-plugin', 'references', 'host-api.md');

if (!fs.existsSync(source)) {
  console.log(`skipped: ${source} is not here`);
  process.exit(0);
}
const base = 'https://github.com/hilody/hilody/blob/dev/docs/';
const text = fs.readFileSync(source, 'utf8').replace(/\r\n/g, '\n')
  // Code matches first and stays as it is; links to other files get their full address.
  .replace(/^```[\s\S]*?^```|`[^`\n]+`|\]\((?!#|https?:|mailto:)([^)\s]+)\)/gm, (all, href) => (href ? `](${new URL(href, base)})` : all));
const page = `<!-- Copied by tools/sync_host_api.js from docs/plugin-host-api.md of the app. Do not edit. -->\n\n${text.trimEnd()}\n`;

if (!check) {
  fs.writeFileSync(target, page);
  console.log(`wrote ${path.relative(root, target)}`);
} else if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== page) {
  console.error('references/host-api.md is out of date: run node tools/sync_host_api.js');
  process.exit(1);
} else console.log('ok host-api.md is up to date');
