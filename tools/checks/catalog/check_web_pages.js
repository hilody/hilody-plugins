// Every `metadata.webPage` passes the app's rule: `https`, no port, no `@`,
// and a host that is a plain entry of `metadata.hosts`.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', '..', '..', 'src');
let count = 0;
for (const type of fs.readdirSync(src)) {
  if (!fs.statSync(path.join(src, type)).isDirectory()) continue;
  for (const slug of fs.readdirSync(path.join(src, type))) {
    const file = path.join(src, type, slug, 'plugin.json');
    if (!fs.existsSync(file)) continue;
    const { webPage, hosts = [] } = JSON.parse(fs.readFileSync(file, 'utf8')).metadata;
    if (webPage === undefined) continue;
    const authority = (/^https:\/\/([^/?#]+)/.exec(webPage) || [])[1];
    // The authority is the host alone: that rules out a port and an `@`.
    assert.ok(hosts.includes(authority) && !authority.startsWith('*.'), `${type}/${slug}: bad webPage ${webPage}`);
    assert.ok(webPage.length <= 2000 && !webPage.includes('\\'), `${type}/${slug}: bad webPage ${webPage}`);
    count++;
  }
}
console.log(`ok web pages (${count})`);
