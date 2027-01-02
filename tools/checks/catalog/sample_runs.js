// Runs every script a plugin declares, through the app's readers (run.js), with
// saved network replies. Without this a script in an old answer form passes: the
// manifest check never runs it.
//
// tools/fixtures/<slug>/contract.json:
//   {
//     "config": {"apiKey": "test"},        optional: settings for every case
//     "cases": [{
//       "script": "lyrics.get",            a key of "script" in plugin.json
//       "input": {"id": "1"},              what the app sends that script
//       "fake": [{"url": "/x", "body": {}}],  replies, as run.js --fake takes them;
//                                          "bodyFile": "x.json" reads the body from
//                                          a file next to contract.json
//       "config": {},                      optional: over the file's "config"
//       "error": "restricted"              optional: the Response.error kind wanted
//     }]
//   }
//
// Every script needs a case that succeeds with an answer that is not empty, and
// nothing in any answer may be dropped by the app. "music.genre" needs the list
// (input {}) and a page ({"input": "…"}). A script whose answer has a "next"
// needs a case for that later page. A case holds the input the app always sends
// and names the address each reply is for. The network is never used.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { run, shortfalls } = require(path.join(ROOT, 'skills', 'hilody-plugin', 'scripts', 'run.js'));

// What the app always sends these scripts.
const GIVEN = {
  'lyrics.get': ['id'], 'music.lyrics': ['id'], 'music.album': ['id'], 'music.playlist': ['id'],
  'music.artist': ['id'], 'music.stream': ['id'], 'music.related': ['id'], 'music.search': ['query'],
  'music.link': ['url'], 'translate.lines': ['lines', 'to'], 'romanize.lines': ['lines'],
};
const CASE_KEYS = ['script', 'input', 'fake', 'config', 'error'];

/** The host parts run.js lacks: the app's own CryptoJS and the repository's Html. */
function libs() {
  const app = path.resolve(process.env.HILODY_APP || path.join(ROOT, '..', 'hilody-community'));
  const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined);
  return {
    'crypto.js': read(path.join(app, 'rust/crates/hilody_plugin_runtime/src/js/crypto-js.min.js')),
    Html: read(path.join(ROOT, 'tools/checks/lyrics/html_host.js')),
  };
}

/** What is wrong with the samples of the plugin in `dir`, whose manifest is sound. */
function sampleProblems(dir, samples, scripts) {
  const file = path.join(samples, 'contract.json');
  const shown = `tools/fixtures/${path.basename(samples)}/contract.json`;
  const keys = Object.keys(scripts);
  if (!fs.existsSync(file)) return [`${shown}: missing, no script was run; it needs a case for: ${keys.join(', ')}`];
  const found = [];
  const host = libs();
  const ran = new Set();
  const inputs = {};
  const later = new Set();
  try {
    const { config = {}, cases } = JSON.parse(fs.readFileSync(file, 'utf8'));
    cases.forEach((c, i) => {
      const where = `${shown} case #${i + 1} (${c.script})`;
      const fake = (c.fake || []).map(({ bodyFile, ...reply }) => (bodyFile
        ? { ...reply, body: fs.readFileSync(path.join(samples, bodyFile), 'utf8') } : reply));
      const input = c.input || {};
      for (const key of Object.keys(c)) if (!CASE_KEYS.includes(key)) found.push(`${where}: unknown "${key}"`);
      for (const key of GIVEN[c.script] || []) {
        if (!input[key]?.length) found.push(`${where}: the app always sends "${key}"`);
      }
      if (!c.error && fake.some((x) => !x.url)) found.push(`${where}: "url" must name the address that is asked`);
      const out = run(dir, c.script, input, { config: { ...config, ...c.config }, fake, libs: host });
      found.push(...shortfalls(out, { error: c.error, data: true }).map((what) => `${where}: ${what}`));
      if (c.error) return;
      (inputs[c.script] = inputs[c.script] || []).push(input);
      if (!input.next) ran.add(c.script);
      if (out.data?.next) later.add(c.script);
    });
  } catch (e) {
    return [`${shown}: cannot be read: ${e.message}`];
  }
  for (const key of keys) {
    if (!ran.has(key)) found.push(`script.${key}: no successful case in ${shown}, it was not run`);
  }
  const genre = inputs['music.genre'];
  if (genre && !(genre.some((x) => x.input === undefined) && genre.some((x) => x.input !== undefined))) {
    found.push(`script.music.genre: ${shown} needs the list (input {}) and a page ({"input": "…"})`);
  }
  for (const key of later) {
    if (!inputs[key].some((x) => x.next)) found.push(`script.${key}: the answer has "next": add a case for that later page`);
  }
  return found;
}

module.exports = { sampleProblems };
