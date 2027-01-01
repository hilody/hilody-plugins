#!/usr/bin/env node
/**
 * source_harness.js
 *
 * Universal runner for Hilody audio source plugins in Node.js
 * with simulated QuickJS host globals, storage, crypto and synchronous HTTP fetch via curl.
 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');
const vm = require('vm');
const { MAX_SENDS, checkUrl } = require('./app_rules');

const DEFAULT_STORAGE_QUOTA = 64 * 1024; // 64 KiB
const DEFAULT_CACHE_STORAGE_QUOTA = 1024 * 1024; // 1 MiB
const DEFAULT_DEADLINE_SEC = 20;
const KINDS = ['rateLimited', 'invalidResponse', 'server', 'auth', 'quota', 'unavailable', 'network', 'unsupported'];
const FORCED_UA_STRING = 'Hilody/0.1.0 (+https://github.com/hilody/hilody)';

class QuotaExceededError extends Error {
  constructor(message = 'QuotaExceededError') {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

class TooManyRequestsError extends Error {
  constructor(message = 'TooManyRequestsError') {
    super(message);
    this.name = 'TooManyRequestsError';
  }
}

class NetworkError extends Error {
  constructor(message = 'NetworkError') {
    super(message);
    this.name = 'NetworkError';
  }
}

function calculateStorageBytes(storageMap) {
  let bytes = 0;
  for (const [k, v] of Object.entries(storageMap)) {
    bytes += Buffer.byteLength(String(k), 'utf8') + Buffer.byteLength(String(v), 'utf8');
  }
  return bytes;
}

/** Finds src/<type>/<slug>/ for a plugin slug; the type folder is not known to callers. */
function pluginDirForSlug(slug) {
  const srcRoot = path.join(__dirname, '..', '..', 'src');
  for (const type of fs.readdirSync(srcRoot)) {
    const dir = path.join(srcRoot, type, slug);
    if (fs.existsSync(path.join(dir, 'plugin.json'))) return dir;
  }
  throw new Error(`plugin not found in src/<type>/: ${slug}`);
}

// As in the app: the saved value, else the manifest default, with its JSON type, fresh on each read.
// shortcut: a saved value that does not fit its field is passed on (the app reads null);
// check the fit here when a test needs that.
function createLocalConfig(pluginDir, config) {
  const manifestPath = path.join(pluginDir, 'plugin.json');
  const fields = (pluginDir && JSON.parse(fs.readFileSync(manifestPath, 'utf8')).config) || {};
  const own = (object, key) => (Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined);
  return {
    getItem: (key) => {
      const k = String(key);
      const value = own(config, k) ?? own(fields, k)?.default ?? null;
      return JSON.parse(JSON.stringify(value));
    },
  };
}

function createHostEnvironment(options = {}) {
  const {
    pluginSlug = '',
    pluginDir = pluginSlug ? pluginDirForSlug(pluginSlug) : '',
    uaMode = 'plugin',
    storageQuota = DEFAULT_STORAGE_QUOTA,
    cacheStorageQuota = DEFAULT_CACHE_STORAGE_QUOTA,
    disableCacheStorage = true, // the app has no cacheStorage
    maxSends = MAX_SENDS,
    deadlineSec = DEFAULT_DEADLINE_SEC,
    initialStorage = {},
    initialCacheStorage = {},
    config = {},
    mockFetch = null,
  } = options;

  const srcDir = path.join(pluginDir, 'src');
  const startTime = Date.now();
  let lostMs = 0;
  const deadlineMs = deadlineSec * 1000;

  const metrics = {
    sends: 0,
    bytesReceived: 0,
    startTime,
    endTime: 0,
    durationMs: 0,
    outputBytes: 0,
    storageBytes: 0,
    cacheStorageBytes: 0,
    logs: [],
  };

  // Scripts get the app's Response objects: {ok, data} or {ok, message, kind}.
  let finalResponse = null;
  const errorOptions = new WeakMap();
  const Response = {
    success: (data) => {
      finalResponse = Object.freeze({ ok: true, data });
      return finalResponse;
    },
    error: (message, opts) => {
      const o = opts !== null && typeof opts === 'object' ? opts : {};
      const r = o.retryAfterSec;
      finalResponse = Object.freeze({
        ok: false,
        message: String(message),
        kind: KINDS.includes(o.kind) ? o.kind : 'server',
        retryAfterSec: typeof r === 'number' && Number.isFinite(r) && r >= 0 ? Math.min(Math.floor(r), 4294967295) : null,
      });
      errorOptions.set(finalResponse, o);
      return finalResponse;
    },
  };
  // What the tests read; `opts` are what the script passed, before the app's rules.
  const forTest = (res) => {
    if (res && res.ok === true) return { status: 'ok', data: res.data };
    if (res && res.ok === false) {
      return { status: 'scriptError', message: res.message, error: res.message, opts: errorOptions.get(res) };
    }
    return res;
  };

  const localConfig = createLocalConfig(pluginDir, config);

  const storageMap = { ...initialStorage };
  const localStorage = {
    getItem: (key) => {
      const k = String(key);
      return k in storageMap ? storageMap[k] : null;
    },
    setItem: (key, val) => {
      const k = String(key);
      const v = String(val);
      const oldVal = storageMap[k];
      storageMap[k] = v;
      if (calculateStorageBytes(storageMap) > storageQuota) {
        if (oldVal !== undefined) storageMap[k] = oldVal;
        else delete storageMap[k];
        throw new QuotaExceededError(`localStorage quota of ${storageQuota} bytes exceeded`);
      }
    },
    removeItem: (key) => {
      delete storageMap[String(key)];
    },
    clear: () => {
      for (const k of Object.keys(storageMap)) delete storageMap[k];
    },
  };

  const cacheStorageMap = { ...initialCacheStorage };
  const cacheStorage = disableCacheStorage ? undefined : {
    getItem: (key) => {
      const k = String(key);
      return k in cacheStorageMap ? cacheStorageMap[k] : null;
    },
    setItem: (key, val) => {
      const k = String(key);
      const v = String(val);
      const oldVal = cacheStorageMap[k];
      cacheStorageMap[k] = v;
      if (calculateStorageBytes(cacheStorageMap) > cacheStorageQuota) {
        if (oldVal !== undefined) cacheStorageMap[k] = oldVal;
        else delete cacheStorageMap[k];
        throw new QuotaExceededError(`cacheStorage quota of ${cacheStorageQuota} bytes exceeded`);
      }
    },
    removeItem: (key) => {
      delete cacheStorageMap[String(key)];
    },
    clear: () => {
      for (const k of Object.keys(cacheStorageMap)) delete cacheStorageMap[k];
    },
  };

  const consoleObj = {
    log: (...args) => metrics.logs.push(['log', args.map(String).join(' ')]),
    warn: (...args) => metrics.logs.push(['warn', args.map(String).join(' ')]),
    error: (...args) => metrics.logs.push(['error', args.map(String).join(' ')]),
  };

  const sleep = (ms) => {
    const target = Date.now() + Math.max(0, Number(ms) || 0);
    while (Date.now() < target) {}
  };

  const fetchFn = (url, fetchOptions = {}) => {
    const elapsed = Date.now() - startTime - lostMs;
    if (elapsed >= deadlineMs) {
      throw new NetworkError(`Execution deadline exceeded (${elapsed} ms >= ${deadlineMs} ms)`);
    }

    if (metrics.sends >= maxSends) {
      throw new TooManyRequestsError(`HTTP send limit exceeded (${metrics.sends} >= ${maxSends})`);
    }

    metrics.sends++;
    const pinned = checkUrl(url, typeof mockFetch === 'function' ? undefined : (name) => {
      const lookup = "require('dns').promises.lookup(process.argv[1], { all: true }).then(rows => console.log(JSON.stringify(rows.map(r => r.address))))";
      const result = cp.spawnSync(process.execPath, ['-e', lookup, '--', name], { timeout: deadlineMs - elapsed });
      if (result.status !== 0) throw new NetworkError('DNS lookup failed');
      return JSON.parse(result.stdout);
    });

    if (typeof mockFetch === 'function') {
      const m = mockFetch(url, fetchOptions);
      const status = m && typeof m.status === 'number' ? m.status : 200;
      const ok = m && typeof m.ok === 'boolean' ? m.ok : (status >= 200 && status < 300);
      const textFn = m && typeof m.text === 'function' ? m.text : () => (m && m.body ? String(m.body) : '');
      const jsonFn = m && typeof m.json === 'function' ? m.json : () => JSON.parse(textFn());
      const headerFn = m && typeof m.header === 'function' ? m.header : () => '';
      return { status, ok, url: (m && m.url) || url, text: textFn, json: jsonFn, header: headerFn, headers: (m && m.headers) || {} };
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilody-src-'));
    const headerFile = path.join(tmpDir, 'headers.txt');
    const bodyFile = path.join(tmpDir, 'body.bin');
    const remainingSec = Math.max(1, Math.ceil((deadlineMs - elapsed) / 1000));

    try {
      const curlArgs = [
        '-q', '--globoff', '-s', '-S',
        '-D', headerFile,
        '-o', bodyFile,
        '-w', '\n%{http_code}\n%{url_effective}',
        '--compressed',
        '--max-time', String(Math.min(remainingSec, 15)),
      ];

      const method = (fetchOptions.method || 'GET').toUpperCase();
      if (method === 'POST') {
        curlArgs.push('-X', 'POST');
      }

      const inHeaders = fetchOptions.headers || {};
      const outHeaders = {};

      for (const [k, v] of Object.entries(inHeaders)) {
        outHeaders[k.toLowerCase()] = String(v);
      }

      if (uaMode === 'forced') {
        delete outHeaders['user-agent'];
        curlArgs.push('-H', `User-Agent: ${FORCED_UA_STRING}`);
      } else {
        if (!outHeaders['user-agent']) {
          curlArgs.push('-H', `User-Agent: ${FORCED_UA_STRING}`);
        }
      }

      for (const [k, v] of Object.entries(outHeaders)) {
        curlArgs.push('-H', `${k}: ${v}`);
      }

      // Add query params if provided
      const target = new URL(url);
      if (target.protocol === 'http:') {
        curlArgs.push('--noproxy', '*');
        if (pinned) {
          const address = pinned.includes(':') ? '[' + pinned + ']' : pinned;
          curlArgs.push('--resolve', target.hostname + ':' + (target.port || '80') + ':' + address);
        }
      }
      let finalTargetUrl = target.href;
      if (fetchOptions.queries && typeof fetchOptions.queries === 'object') {
        const u = new URL(finalTargetUrl);
        for (const [qk, qv] of Object.entries(fetchOptions.queries)) {
          if (qv !== undefined && qv !== null) {
            u.searchParams.set(qk, String(qv));
          }
        }
        finalTargetUrl = u.toString();
      }

      if (fetchOptions.body !== undefined && fetchOptions.body !== null) {
        const bodyInputFile = path.join(tmpDir, 'input.bin');
        const bodyStr = typeof fetchOptions.body === 'string'
          ? fetchOptions.body
          : JSON.stringify(fetchOptions.body);
        fs.writeFileSync(bodyInputFile, bodyStr);
        curlArgs.push('--data-binary', `@${bodyInputFile}`);
      }

      curlArgs.push(finalTargetUrl);

      const send = () => cp.spawnSync('curl', curlArgs, {
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      });
      let sentAt = Date.now();
      let curlRes = send();
      // A connection that dropped or timed out says nothing about the plugin: again,
      // without counting the lost time.
      for (let i = 0; i < 2 && !curlRes.error && curlRes.status !== 0; i++) {
        lostMs += Date.now() - sentAt;
        sentAt = Date.now();
        curlRes = send();
      }

      if (curlRes.error) {
        throw new NetworkError(curlRes.error.message);
      }

      const lines = curlRes.stdout.trim().split('\n');
      const finalUrl = lines.pop() || finalTargetUrl;
      const status = parseInt(lines.pop(), 10) || (curlRes.status === 0 ? 200 : 0);

      const rawHeaders = fs.existsSync(headerFile) ? fs.readFileSync(headerFile, 'utf8') : '';
      const bodyBuf = fs.existsSync(bodyFile) ? fs.readFileSync(bodyFile) : Buffer.alloc(0);

      metrics.bytesReceived += bodyBuf.length;

      const parsedHeaders = {};
      for (const hLine of rawHeaders.split(/\r?\n/)) {
        const cIdx = hLine.indexOf(':');
        if (cIdx > 0) {
          const hk = hLine.slice(0, cIdx).trim().toLowerCase();
          const hv = hLine.slice(cIdx + 1).trim();
          parsedHeaders[hk] = parsedHeaders[hk] ? parsedHeaders[hk] + ', ' + hv : hv;
        }
      }

      let cachedText = null;

      const responseObj = {
        status: status,
        ok: status >= 200 && status < 300,
        url: finalUrl,
        headers: parsedHeaders,
        header: (name) => parsedHeaders[String(name).toLowerCase()] ?? null,
        text: () => {
          if (cachedText === null) {
            cachedText = bodyBuf.toString('utf8');
          }
          return cachedText;
        },
        json: () => JSON.parse(responseObj.text()),
      };

      return Object.freeze(responseObj);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };

  return {
    Response,
    localConfig,
    localStorage,
    storageMap,
    cacheStorage,
    cacheStorageMap,
    calculateCacheStorageBytes: () => calculateStorageBytes(cacheStorageMap),
    console: consoleObj,
    sleep,
    fetch: fetchFn,
    metrics,
    getFinalResponse: () => finalResponse,
    forTest,
    srcDir,
  };
}

function runScript(scriptName, input, options = {}) {
  const env = createHostEnvironment(options);
  const scriptPath = path.join(env.srcDir, scriptName);

  if (!fs.existsSync(scriptPath)) {
    throw new Error(`Script not found: ${scriptPath}`);
  }

  const loadedFiles = new Set();
  const loadFn = (fileName) => {
    // Built-in crypto.js emulation
    if (fileName === 'crypto.js') {
      const crypto = require('crypto');
      sandbox.CryptoJS = {
        MD5: (str) => ({ toString: () => crypto.createHash('md5').update(String(str)).digest('hex') }),
        SHA256: (str) => ({ toString: () => crypto.createHash('sha256').update(String(str)).digest('hex') }),
        HmacSHA512: (msg, secret) => ({ toString: () => crypto.createHmac('sha512', String(secret)).update(String(msg)).digest('hex') }),
      };
      return;
    }

    const targetFile = path.resolve(env.srcDir, fileName);
    if (!targetFile.startsWith(env.srcDir)) {
      throw new Error(`Path traversal denied: ${fileName}`);
    }
    if (loadedFiles.has(targetFile)) return;
    loadedFiles.add(targetFile);

    const code = fs.readFileSync(targetFile, 'utf8');
    vm.runInContext(code, sandbox, { filename: targetFile });
  };

  const sandbox = {
    Response: env.Response,
    localConfig: env.localConfig,
    localStorage: env.localStorage,
    console: env.console,
    sleep: env.sleep,
    fetch: env.fetch,
    load: loadFn,
    setTimeout: undefined,
    setInterval: undefined,
    setImmediate: undefined,
    process: undefined,
    require: undefined,
  };

  // Undeclared, not undefined: a bare `cacheStorage` throws as in the app.
  if (env.cacheStorage) sandbox.cacheStorage = env.cacheStorage;

  vm.createContext(sandbox);

  const mainCode = fs.readFileSync(scriptPath, 'utf8');
  vm.runInContext(mainCode, sandbox, { filename: scriptPath });

  if (typeof sandbox.execute !== 'function') {
    throw new Error(`Script ${scriptName} does not define execute() function`);
  }

  const execRes = sandbox.execute(input);
  const result = env.forTest(execRes || env.getFinalResponse());

  env.metrics.endTime = Date.now();
  env.metrics.durationMs = env.metrics.endTime - env.metrics.startTime;
  env.metrics.storageBytes = calculateStorageBytes(env.storageMap);
  env.metrics.cacheStorageBytes = env.calculateCacheStorageBytes();
  if (result) {
    env.metrics.outputBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
  }

  return {
    result,
    metrics: env.metrics,
    storage: env.storageMap,
    cacheStorage: env.cacheStorageMap,
  };
}

module.exports = {
  createLocalConfig,
  createHostEnvironment,
  runScript,
  calculateStorageBytes,
  QuotaExceededError,
  TooManyRequestsError,
  NetworkError,
};
