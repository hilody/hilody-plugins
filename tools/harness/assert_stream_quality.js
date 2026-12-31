// A stream link is kept per quality: `node tools/checks/streaming/check_<slug>.js`
'use strict';
const assert = require('assert');
const { runScript } = require('./script_runner');

// `high` and `low` are [value of the `quality` option, bitrate it gets].
// `oldKey` is where earlier versions kept the link, whatever the quality.
function assertStreamQuality(plugin, { id, oldKey, high, low, answer }) {
  const storage = { [oldKey]: JSON.stringify({ e: 4e12, v: { url: 'https://old', bitrate: 1, expiresAtMs: 4e12 } }) };
  const play = ([quality, bitrate], resolves) => {
    const got = runScript(`streaming/${plugin}`, 'stream.js', { id }, answer, { config: { quality }, storage });
    assert.strictEqual(got.result.data.bitrate, bitrate, `${plugin}: bitrate at ${quality}`);
    assert.strictEqual(got.calls.length > 0, resolves, `${plugin}: ${got.calls.length} requests at ${quality}`);
  };
  play(high, true);
  assert.ok(!(oldKey in storage), `${plugin}: the old entry is removed`);
  play(high, false);
  play(low, true);
  play(low, false);
  play(high, false);
  console.log(`✓ ${plugin}: a stream link is kept per quality`);
}

module.exports = { assertStreamQuality };
