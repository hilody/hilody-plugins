#!/usr/bin/env node
// The source harness hands a script its settings as the app does: typed, with the manifest default.
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHostEnvironment } = require('../../harness/source_harness');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilody-harness-'));
try {
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({
    config: {
      explicit: { mode: 'toggle', default: false },
      quality: { mode: 'select', default: '320' },
      mirrors: { mode: 'list', default: ['a'] },
      token: { mode: 'input' },
    },
  }));
  const read = (config) => createHostEnvironment({ pluginDir: dir, config }).localConfig;

  const saved = read({ explicit: true, quality: null, webSession: true });
  assert.strictEqual(saved.getItem('explicit'), true);
  assert.strictEqual(saved.getItem('quality'), '320');
  assert.strictEqual(saved.getItem('webSession'), true);

  const unset = read({});
  assert.strictEqual(unset.getItem('explicit'), false);
  assert.strictEqual(unset.getItem('token'), null);
  assert.strictEqual(unset.getItem('toString'), null);

  unset.getItem('mirrors').push('b');
  assert.deepStrictEqual(unset.getItem('mirrors'), ['a']);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('ok source harness settings');
