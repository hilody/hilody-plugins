// Runs one plugin script in a fresh context with fake host globals. `answer(url,
// options)` gives each reply: {status, json, text, headers}.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createLocalConfig, createLocalStorage } = require('./source_harness');
const { createCacheStorage, hasCacheStorage } = require('../../skills/hilody-plugin/scripts/run');

const ROOT = path.join(__dirname, '..', '..', 'src');

/** The app calls the lyrics scripts with {id}: refuse a test that still passes a string. */
function takesObject(plugin, file, input) {
  const { script } = JSON.parse(fs.readFileSync(path.join(ROOT, plugin, 'plugin.json'), 'utf8'));
  const key = ['lyrics.get', 'music.lyrics'].find((k) => script[k] === file);
  if (key && typeof input?.id !== 'string') throw new Error(`the app calls "${key}" with {"id": "…"}`);
}

function runScript(plugin, script, input, answer, { config = {}, storage = {}, cacheStorage = null, globals = {} } = {}) {
  const calls = [];
  // For checks of single answers, which are not told whose they are.
  module.exports.lastSlug = path.basename(plugin);
  takesObject(plugin, script, input);
  const sandbox = {
    Response: {
      success: (data) => ({ ok: true, data }),
      error: (message, options) => ({ ok: false, message, ...options }),
    },
    localConfig: createLocalConfig(path.join(ROOT, plugin), config),
    localStorage: createLocalStorage(storage),
    ...(hasCacheStorage(path.join(ROOT, plugin)) && { cacheStorage: cacheStorage || createCacheStorage() }),
    load: (name) => {
      const file = path.join(ROOT, plugin, 'src', name);
      // crypto.js is the host's: a test passes its stand-in as a global.
      if (fs.existsSync(file)) vm.runInContext(fs.readFileSync(file, 'utf8'), context);
    },
    fetch: (url, options = {}) => {
      calls.push({ url, options });
      const reply = answer(url, options);
      const status = reply.status || 200;
      const text = reply.text !== undefined ? reply.text : JSON.stringify(reply.json);
      return {
        status,
        ok: status >= 200 && status < 300,
        text: () => text,
        json: () => JSON.parse(text),
        header: (name) => (reply.headers || {})[name] || null,
      };
    },
    ...globals,
  };
  const context = vm.createContext(sandbox);
  sandbox.load(script);
  // A copy, so deepStrictEqual does not trip over the other context's prototypes.
  const result = JSON.parse(JSON.stringify(vm.runInContext('execute', context)(input)));
  return { result, calls, storage };
}

module.exports = { runScript };
