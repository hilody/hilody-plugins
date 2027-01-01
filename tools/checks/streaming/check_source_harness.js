#!/usr/bin/env node
// The source harness hands a script its settings as the app does: typed, with the manifest default.
'use strict';

const assert = require('assert');
const cp = require('child_process');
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
// http goes only to the address that was checked: curl is told not to look the name up again.
const real = cp.spawnSync;
let curlArgs;
cp.spawnSync = (command, args) => {
  if (command !== 'curl') return { status: 0, stdout: JSON.stringify(['8.8.8.8', '10.1.2.3']) };
  curlArgs = args;
  return { status: 0, stdout: '\n200\nhttp://nas.lan:8096/a' };
};
try {
  createHostEnvironment().fetch('http://nas.lan:8096/a');
} finally {
  cp.spawnSync = real;
}
assert.strictEqual(curlArgs[curlArgs.indexOf('--resolve') + 1], 'nas.lan:8096:10.1.2.3');
for (const name of ['audius', 'soundcloud']) {
  const { createHostEnvironment: create } = require(`../../harness/${name}_harness`);
  const { localConfig } = create({ config: { explicit: true, mirrors: ['a'] } });
  assert.strictEqual(localConfig.getItem('explicit'), true);
  assert.deepStrictEqual(localConfig.getItem('mirrors'), ['a']);
}
console.log('ok source harness');
