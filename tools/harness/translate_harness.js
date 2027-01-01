// Runs a translate plugin's `execute(input)` in Node with the Hilody host
// globals stubbed: Response, load (reads src/<name>.js into the same scope),
// localConfig, console and a fetch you pass in. Hilody's own runtime is
// QuickJS; this only approximates it. fetch has the app's send limit and URL rules.
const fs = require('fs');
const path = require('path');
const nodeCrypto = require('crypto');
const { MAX_SENDS, appError, checkUrl } = require('./app_rules');
const { createLocalConfig } = require('./source_harness');
const { ERROR_KINDS: KINDS } = require('../../skills/hilody-plugin/scripts/run');

// The app's Response: a failure has no `error` field, and no `retryAfterSec`
// but null when none was given.
const Response = Object.freeze({
  success: (data) => Object.freeze({ ok: true, data: data === undefined ? null : data }),
  error: (message, options) => {
    const o = options !== null && typeof options === 'object' ? options : {};
    const r = o.retryAfterSec;
    return Object.freeze({
      ok: false,
      message: String(message),
      kind: KINDS.includes(o.kind) ? o.kind : 'server',
      retryAfterSec: typeof r === 'number' && Number.isFinite(r) && r >= 0 ? Math.min(Math.floor(r), 4294967295) : null,
    });
  },
});

const defaultCryptoJS = {
  MD5: (str) => {
    const h = nodeCrypto.createHash('md5').update(String(str), 'utf8').digest('hex');
    return { toString: () => h };
  },
};

/**
 * Builds the whole plugin as one script (load() calls are inlined, each file
 * once, like the runtime's single global scope) and returns its execute.
 */
function loadPlugin(pluginDir, { fetch, config = {}, logs = [], script = 'translate' }) {
  const srcDir = path.join(pluginDir, 'src');
  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  const loaded = new Set();
  const inline = (name) => {
    if (loaded.has(name)) return '';
    loaded.add(name);
    if (name === 'crypto.js') return '';
    const code = fs.readFileSync(path.join(srcDir, name), 'utf8');
    return code.replace(/^\s*load\(['"]([^'"]+)['"]\);?\s*$/gm, (_, dep) => inline(dep));
  };
  // A manifest not yet on role.verb names has the bare role.
  const entry = manifest.script[`${script}.lines`] || manifest.script[script];
  if (!entry) throw new Error(`plugin.json has no script "${script}.lines"`);
  const code = inline(entry);
  const localConfig = createLocalConfig(pluginDir, config);
  const console = { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')) };
  const sleep = () => {};
  let sends = 0;
  const limitedFetch = (url, options) => {
    if (sends >= MAX_SENDS) throw appError('TooManyRequestsError', 'too many requests in one run');
    sends++;
    checkUrl(url);
    return fetch(url, options);
  };
  const factory = new Function('Response', 'fetch', 'localConfig', 'console', 'sleep', 'load', 'CryptoJS',
    code + '\nreturn { execute, DEFAULT_SYSTEM_PROMPT: typeof DEFAULT_SYSTEM_PROMPT === "undefined" ? null : DEFAULT_SYSTEM_PROMPT };');
  const mod = factory(Response, limitedFetch, localConfig, console, sleep, () => {}, defaultCryptoJS);
  return {
    ...mod,
    execute: (input) => {
      sends = 0;
      const res = mod.execute(input);
      // In Rust plugin_runtime (globals.rs), execute(input) returns a branded Response
      // object where res.ok is boolean. If true, Rust unwraps res.data into output_json.
      // We expose res.data as both `data` and `ok` on the top-level result to keep test
      // assertions (`result.ok`) compatible while sub-calls see the real `{ ok: true, data }`.
      if (res && res.ok === true && res.data !== undefined) {
        return {
          ok: res.data,
          data: res.data,
          status: 'ok',
        };
      }
      // Only the test sees `error`; the plugin's own code never does.
      if (res && res.ok === false) {
        const { retryAfterSec, ...rest } = res;
        return { ...rest, error: res.message, ...(retryAfterSec === null ? {} : { retryAfterSec }) };
      }
      return res;
    },
  };
}

/** A frozen-ish response object like the host's fetch returns. */
function makeResponse(status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: lower,
    header: (name) => lower[String(name).toLowerCase()] ?? null,
    text: () => text,
    json: () => JSON.parse(text),
  };
}

module.exports = { loadPlugin, makeResponse, Response };
