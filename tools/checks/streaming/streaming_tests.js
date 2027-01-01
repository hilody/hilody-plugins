'use strict';

const assert = require('assert');

class Offline extends Error {}

function runLive(runScript, script, input, options) {
  const label = script + ' ' + JSON.stringify(input);
  let run;
  try {
    run = runScript(script, input, options);
  } catch (err) {
    const networkCodes = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENETUNREACH'];
    const transportError = err?.name === 'Error' && networkCodes.includes(err.code);
    if (!transportError && err?.name !== 'NetworkError') throw err;
    throw new Offline(`${label}: ${err.message || err.code || err.name}`);
  }
  const result = run?.result;
  assert.ok(result && ['ok', 'scriptError'].includes(result.status), `${label}: missing or invalid result`);
  if (result.status === 'ok') assert.ok(result.data != null, `${label}: missing data`);
  if (result.status === 'scriptError' && result.opts?.kind === 'network') {
    throw new Offline(`${label}: ${result.message || 'network error'}`);
  }
  return run;
}

// The validator also counts arbitrary exceptions as network errors. Only
// explicit plugin error kinds can establish an outage for a whole batch.
function validated(report, label) {
  const { problems, skipped } = report;
  assert.ok(Array.isArray(problems), `${label}: missing validator problems`);
  if (problems.length && problems.every(p =>
    /(?:\bpage [0-9]+| lyrics\(.+\)): error .* \(kind network\)$/.test(p) && !p.includes(': threw '))) {
    throw new Offline(`${label}: ${problems.join('; ')}`);
  }
  assert.deepStrictEqual(problems, [], `${label}: ${problems.join('; ')}`);
  assert.ok(!skipped, `${label}: unexplained validator skip: ${skipped}`);
  if (label === 'Tabs' || label === 'GenreAnswer') {
    assert.ok(report.pagesRead > 0, `${label}: no page read`);
  }
  if (label === 'Detail') assert.ok(report.data, 'missing detail data');
  if (label === 'Lyrics') assert.strictEqual(report.result?.status, 'ok', 'missing lyrics result');
  return report;
}

function checkRange(res) {
  if (res.error) throw res.error;
  // curl: proxy/host lookup, connect, timeout, send or receive failure.
  if ([5, 6, 7, 28, 55, 56].includes(res.status)) {
    throw new Offline(`Range request: curl ${res.status} ${res.stderr.trim()}`);
  }
  assert.strictEqual(res.status, 0, `curl Range failed: ${res.stderr}`);
}

function createTests(live = process.env.LIVE === '1', output = console) {
  let passed = 0;
  let skipped = 0;

  // Standalone checks historically printed a tick outside the offline total.
  function pass(name) {
    if (live) passed++;
    if (name) output.log(`✓ ${name}`);
  }

  function test(name, fn) {
    try {
      fn();
      passed++;
      output.log(`✓ ${name}`);
    } catch (err) {
      output.error(`✗ ${name}:`, err);
      throw err;
    }
  }

  // Return the reason so dependent cases can report a missing prerequisite.
  function liveTest(name, fn, prerequisite) {
    if (!live) return;
    try {
      if (prerequisite) throw new Offline(prerequisite);
      fn();
      pass(name);
    } catch (err) {
      if (!(err instanceof Offline)) {
        output.error(`✗ ${name}:`, err);
        throw err;
      }
      skipped++;
      output.log(`SKIPPED ${name}: ${err.message}`);
      return `${name}: ${err.message}`;
    }
  }

  function summary(offlineMessage) {
    if (live) output.log(`\n${passed} passed, ${skipped} skipped`);
    else if (offlineMessage) output.log(offlineMessage(passed));
  }

  return { test, liveTest, pass, summary };
}

module.exports = { createTests, runLive, validated, checkRange };
