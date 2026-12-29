'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { webPageFits } = require('../../../skills/hilody-plugin/scripts/check');
const src = path.join(__dirname, '..', '..', '..', 'src');
let count = 0;
for (const type of fs.readdirSync(src)) {
  if (!fs.statSync(path.join(src, type)).isDirectory()) continue;
  for (const slug of fs.readdirSync(path.join(src, type))) {
    const file = path.join(src, type, slug, 'plugin.json');
    if (!fs.existsSync(file)) continue;
    const { webPage } = JSON.parse(fs.readFileSync(file, 'utf8')).metadata;
    if (webPage === undefined) continue;
    assert.ok(webPageFits(webPage), type + '/' + slug + ': bad webPage ' + webPage);
    count++;
  }
}
console.log(`ok web pages (${count})`);
