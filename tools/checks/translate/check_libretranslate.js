// Offline tests of src/translate/libretranslate/:
//   node tools/checks/translate/check_libretranslate.js
// LibreTranslate is stubbed; each test scripts the HTTP answers the plugin gets.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPlugin, makeResponse } = require('../../harness/translate_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'translate', 'libretranslate');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));

const DEFAULT_URL = 'https://libretranslate.com';

const answerArray = (items, detected = { language: 'en', confidence: 99 }) =>
  makeResponse(200, { translatedText: items, detectedLanguage: detected });

const echoArray = (req) => {
  const texts = Array.isArray(req.body.q) ? req.body.q : [req.body.q];
  return answerArray(
    texts.map((t) => `[${req.body.target}] ${t}`),
    { language: 'en', confidence: 98 }
  );
};

function run(input, { replies, config = {} } = {}) {
  const calls = [];
  const queue = Array.isArray(replies) ? replies.slice() : null;
  const hasServerUrl = Object.prototype.hasOwnProperty.call(config, 'serverUrl');
  const effectiveConfig = hasServerUrl ? config : { serverUrl: DEFAULT_URL, ...config };

  const fetch = (url, options) => {
    const req = {
      url,
      method: options.method,
      headers: options.headers,
      body: JSON.parse(options.body),
    };
    calls.push(req);
    const next = queue ? queue.shift() : replies;
    if (!next) throw new Error('unexpected fetch #' + calls.length);
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(req) : next;
  };

  const plugin = loadPlugin(DIR, { fetch, config: effectiveConfig });
  return { result: plugin.execute(input), calls };
}

let n = 0;
const t = (name, f) => {
  try {
    f();
    n++;
  } catch (e) {
    console.error('FAIL:', name);
    throw e;
  }
};

t('batch array translation preserves empty and symbol lines and omits api_key when unset', () => {
  const { result, calls } = run(
    { lines: ['Hello there', '', '   ', '♪ ♪', '(x2)', 'Goodbye'], to: 'vi' },
    { replies: echoArray }
  );
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].method, 'POST');
  assert.strictEqual(calls[0].url, 'https://libretranslate.com/translate');
  assert.deepStrictEqual(calls[0].body, {
    q: ['Hello there', 'Goodbye'],
    source: 'auto',
    target: 'vi',
    format: 'text',
  });
  assert.strictEqual('api_key' in calls[0].body, false);
  assert.deepStrictEqual(result.ok, [
    { text: '[vi] Hello there', detected: 'en' },
    { text: '' },
    { text: '   ' },
    { text: '♪ ♪' },
    { text: '(x2)' },
    { text: '[vi] Goodbye', detected: 'en' },
  ]);
});

t('all blank or symbol-only lines return verbatim with zero requests', () => {
  const { result, calls } = run({ lines: ['', '...', '♪', '(x3)'], to: 'vi' }, { replies: [] });
  assert.strictEqual(calls.length, 0);
  assert.deepStrictEqual(result.ok, [
    { text: '' },
    { text: '...' },
    { text: '♪' },
    { text: '(x3)' },
  ]);
});

t('per-line detectedLanguage array is normalized to Hilody tags', () => {
  const { result } = run(
    { lines: ['Bonjour', '你好', '繁體', 'Hei', 'Olá'], to: 'en' },
    {
      replies: [
        makeResponse(200, {
          translatedText: ['Hello', 'Hello', 'Traditional', 'Hi', 'Hi'],
          detectedLanguage: [
            { language: 'fr', confidence: 99 },
            { language: 'zh', confidence: 95 },
            { language: 'zt', confidence: 92 },
            { language: 'nb', confidence: 90 },
            'pb',
          ],
        }),
      ],
    }
  );
  assert.deepStrictEqual(
    result.ok.map((x) => x.detected),
    ['fr', 'zh-Hans', 'zh-Hant', 'no', 'pt']
  );
});

t('single-string response for single line succeeds in one call', () => {
  const { result, calls } = run(
    { lines: ['Hello world'], to: 'vi' },
    {
      replies: [
        makeResponse(200, {
          translatedText: 'Xin chào thế giới',
          detectedLanguage: { language: 'en', confidence: 99 },
        }),
      ],
    }
  );
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(result.ok, [{ text: 'Xin chào thế giới', detected: 'en' }]);
});

t('single-string newline-delimited response for multiple lines succeeds in one call', () => {
  const { result, calls } = run(
    { lines: ['Hello', '', 'World'], to: 'vi' },
    {
      replies: [
        makeResponse(200, {
          translatedText: 'Xin chào\nThế giới',
          detectedLanguage: { language: 'en', confidence: 97 },
        }),
      ],
    }
  );
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(result.ok, [
    { text: 'Xin chào', detected: 'en' },
    { text: '' },
    { text: 'Thế giới', detected: 'en' },
  ]);
});

t('single-string fallback when array q returns mismatched single string', () => {
  const { result, calls } = run(
    { lines: ['First line', 'Second line'], to: 'vi' },
    {
      replies: [
        makeResponse(200, { translatedText: 'only first line collapsed' }),
        (req) => {
          assert.strictEqual(typeof req.body.q, 'string');
          assert.strictEqual(req.body.q, 'First line\nSecond line');
          return makeResponse(200, {
            translatedText: 'Dòng đầu\nDòng hai',
            detectedLanguage: { language: 'en', confidence: 95 },
          });
        },
      ],
    }
  );
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(result.ok, [
    { text: 'Dòng đầu', detected: 'en' },
    { text: 'Dòng hai', detected: 'en' },
  ]);
});

t('single-string fallback when server rejects array q with HTTP 400', () => {
  const { result, calls } = run(
    { lines: ['Line one', 'Line two'], to: 'vi' },
    {
      replies: [
        makeResponse(400, { error: 'Parameter q must be a string' }),
        (req) => {
          assert.strictEqual(req.body.q, 'Line one\nLine two');
          return makeResponse(200, {
            translatedText: 'Dòng một\nDòng hai',
            detectedLanguage: { language: 'en', confidence: 94 },
          });
        },
      ],
    }
  );
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(result.ok, [
    { text: 'Dòng một', detected: 'en' },
    { text: 'Dòng hai', detected: 'en' },
  ]);
});

t('single-string fallback escalates to per-line requests when joined output collapses newlines', () => {
  const { result, calls } = run(
    { lines: ['Line one', 'Line two'], to: 'vi' },
    {
      replies: [
        makeResponse(400, { error: 'q must be a string' }),
        makeResponse(200, { translatedText: 'Dòng một Dòng hai' }),
        makeResponse(200, { translatedText: 'Dòng một', detectedLanguage: { language: 'en' } }),
        makeResponse(200, { translatedText: 'Dòng hai', detectedLanguage: { language: 'en' } }),
      ],
    }
  );
  assert.strictEqual(calls.length, 4);
  assert.strictEqual(calls[2].body.q, 'Line one');
  assert.strictEqual(calls[3].body.q, 'Line two');
  assert.deepStrictEqual(result.ok, [
    { text: 'Dòng một', detected: 'en' },
    { text: 'Dòng hai', detected: 'en' },
  ]);
});

t('BCP-47 language code mapping: zh-Hans, zh-Hant, pt-BR, en-US, no, unknown', () => {
  const targetFor = (code) =>
    run({ lines: ['Hello'], to: code }, { replies: echoArray }).calls[0].body.target;

  assert.strictEqual(targetFor('zh-Hans'), 'zh');
  assert.strictEqual(targetFor('zh-Hant'), 'zt');
  assert.strictEqual(targetFor('zh-CN'), 'zh');
  assert.strictEqual(targetFor('zh-TW'), 'zt');
  assert.strictEqual(targetFor('pt-BR'), 'pt');
  assert.strictEqual(targetFor('pt-PT'), 'pt');
  assert.strictEqual(targetFor('en-US'), 'en');
  assert.strictEqual(targetFor('no'), 'nb');
  assert.strictEqual(targetFor('vi'), 'vi');

  const unsupported = run({ lines: ['Hello'], to: 'mi' }, { replies: [] });
  assert.strictEqual(unsupported.calls.length, 0);
  assert.strictEqual(unsupported.result.ok, false);
  assert.match(unsupported.result.error, /"mi"/);
});

t('serverUrl normalization handles trailing slash, /translate suffix, custom port and subpath', () => {
  const urlFor = (serverUrl) =>
    run({ lines: ['Hello'], to: 'vi' }, { replies: echoArray, config: { serverUrl } }).calls[0].url;

  assert.strictEqual(urlFor('https://libretranslate.com'), 'https://libretranslate.com/translate');
  assert.strictEqual(urlFor('https://libretranslate.com/'), 'https://libretranslate.com/translate');
  assert.strictEqual(urlFor('https://libretranslate.com/translate'), 'https://libretranslate.com/translate');
  assert.strictEqual(urlFor('https://libretranslate.com/translate/'), 'https://libretranslate.com/translate');
  assert.strictEqual(
    urlFor('https://translate.example.com:5000/lt/'),
    'https://translate.example.com:5000/lt/translate'
  );
});

t('missing or invalid serverUrl returns clear error without fetching', () => {
  const missing = run({ lines: ['Hello'], to: 'vi' }, { replies: [], config: { serverUrl: '' } });
  assert.strictEqual(missing.calls.length, 0);
  assert.strictEqual(missing.result.ok, false);
  assert.strictEqual(missing.result.kind, 'auth');
  assert.match(missing.result.error, /Server URL/i);

  const nullUrl = run({ lines: ['Hello'], to: 'vi' }, { replies: [], config: { serverUrl: null } });
  assert.strictEqual(nullUrl.calls.length, 0);
  assert.strictEqual(nullUrl.result.kind, 'auth');

  const httpUrl = run({ lines: ['Hello'], to: 'vi' }, { replies: [], config: { serverUrl: 'http://libretranslate.com' } });
  assert.strictEqual(httpUrl.calls.length, 0);
  assert.strictEqual(httpUrl.result.kind, 'invalidResponse');
  assert.match(httpUrl.result.error, /https/i);

  const credsUrl = run(
    { lines: ['Hello'], to: 'vi' },
    { replies: [], config: { serverUrl: 'https://user:pass@libretranslate.com' } }
  );
  assert.strictEqual(credsUrl.calls.length, 0);
  assert.strictEqual(credsUrl.result.kind, 'invalidResponse');
});

t('API key rotation succeeds after 403 and 429 responses', () => {
  const { result, calls } = run(
    { lines: ['Hello world'], to: 'vi' },
    {
      replies: [
        makeResponse(403, { error: 'Invalid API key' }),
        makeResponse(429, { error: 'Slowdown: rate limit exceeded' }, { 'Retry-After': '15' }),
        echoArray,
      ],
      config: { apiKeys: ['bad-key-1', 'limited-key-2', 'good-key-3'] },
    }
  );
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(calls[0].body.api_key, 'bad-key-1');
  assert.strictEqual(calls[1].body.api_key, 'limited-key-2');
  assert.strictEqual(calls[2].body.api_key, 'good-key-3');
  assert.deepStrictEqual(result.ok, [{ text: '[vi] Hello world', detected: 'en' }]);
});

t('all keys failing prefers rateLimited over auth and never leaks keys', () => {
  const { result, calls } = run(
    { lines: ['Hello world'], to: 'vi' },
    {
      replies: [
        makeResponse(403, { error: 'Key secret-alpha rejected' }),
        makeResponse(429, { error: 'Key secret-beta rate limited' }, { 'Retry-After': '12' }),
        makeResponse(401, { error: 'Unauthorized secret-gamma' }),
      ],
      config: { apiKeys: ['secret-alpha', 'secret-beta', 'secret-gamma'] },
    }
  );
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.kind, 'rateLimited');
  assert.strictEqual(result.retryAfterSec, 12);
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes('secret-alpha'));
  assert.ok(!serialized.includes('secret-beta'));
  assert.ok(!serialized.includes('secret-gamma'));
});

t('key rotation respects MAX_HTTP_SENDS (10) cap', () => {
  const manyKeys = Array.from({ length: 15 }, (_, i) => 'key-' + (i + 1));
  const { result, calls } = run(
    { lines: ['Hello'], to: 'vi' },
    {
      replies: () => makeResponse(403, { error: 'Forbidden' }),
      config: { apiKeys: manyKeys },
    }
  );
  assert.strictEqual(calls.length, 10);
  assert.strictEqual(result.kind, 'auth');
});

t('HTTP error classification and non-key errors do not rotate keys', () => {
  const check = (status, body, headers) =>
    run(
      { lines: ['Hello'], to: 'vi' },
      {
        replies: [makeResponse(status, body, headers)],
        config: { apiKeys: ['k1', 'k2'] },
      }
    );

  const r401 = run(
    { lines: ['Hello'], to: 'vi' },
    { replies: [makeResponse(401, { error: 'Unauthorized' })] }
  ).result;
  assert.strictEqual(r401.kind, 'auth');

  const r403 = run(
    { lines: ['Hello'], to: 'vi' },
    { replies: [makeResponse(403, { error: 'Invalid API key' })] }
  ).result;
  assert.strictEqual(r403.kind, 'auth');
  assert.match(r403.error, /HTTP 403: Invalid API key/);

  const r429 = run(
    { lines: ['Hello'], to: 'vi' },
    { replies: [makeResponse(429, { error: 'Too many requests' }, { 'Retry-After': '9' })] }
  ).result;
  assert.strictEqual(r429.kind, 'rateLimited');
  assert.strictEqual(r429.retryAfterSec, 9);

  const r429NoHeader = run(
    { lines: ['Hello'], to: 'vi' },
    { replies: [makeResponse(429, { error: 'Slowdown' })] }
  ).result;
  assert.strictEqual(r429NoHeader.kind, 'rateLimited');
  assert.strictEqual(r429NoHeader.retryAfterSec, undefined);

  const r400 = check(400, { error: 'Target language is not supported' });
  assert.strictEqual(r400.calls.length, 1);
  assert.strictEqual(r400.result.kind, 'invalidResponse');

  const r500 = check(500, { error: 'Internal server error' });
  assert.strictEqual(r500.calls.length, 1);
  assert.strictEqual(r500.result.kind, 'server');

  const r503 = check(503, {});
  assert.strictEqual(r503.calls.length, 1);
  assert.strictEqual(r503.result.kind, 'server');
});

t('malformed 200 responses and network errors are classified properly', () => {
  const bad = (reply) =>
    run({ lines: ['Hello', 'World'], to: 'vi' }, { replies: [reply] }).result;

  assert.strictEqual(bad(makeResponse(200, 'not json')).kind, 'invalidResponse');
  assert.strictEqual(bad(answerArray(['only one'])).kind, 'invalidResponse');
  assert.strictEqual(bad(answerArray(['ok', 123])).kind, 'invalidResponse');
  assert.strictEqual(bad(makeResponse(200, {})).kind, 'invalidResponse');

  const netErr = new Error('connection refused');
  netErr.name = 'NetworkError';
  const netRes = run({ lines: ['Hello'], to: 'vi' }, { replies: [netErr] }).result;
  assert.strictEqual(netRes.ok, false);
  assert.strictEqual(netRes.kind, 'network');
});

t('manifest, config schema, languages, and icon integrity', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'translate');
  assert.strictEqual(manifest.metadata.name, 'LibreTranslate');
  assert.strictEqual(manifest.metadata.version, 1);
  assert.strictEqual(manifest.metadata.author, 'Hilody Contributors');
  assert.strictEqual(manifest.metadata.supportUrl, undefined);
  assert.deepStrictEqual(manifest.metadata.hosts, ['libretranslate.com']);
  assert.deepStrictEqual(manifest.metadata.languages, ['*']);
  assert.strictEqual(manifest.script.translate, 'translate.js');

  const m = manifest.translate;
  assert.ok(m.maxLines >= 10 && m.maxLines <= 200);
  assert.ok(m.maxChars >= 1000 && m.maxChars <= 20000);
  assert.ok(m.timeoutSec >= 1 && m.timeoutSec <= 90);
  assert.strictEqual(new Set(m.languages).size, m.languages.length);

  const appLangs = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'src', 'ai-translate', 'gemini-translate', 'plugin.json'),
      'utf8'
    )
  ).translate.languages;
  const languagesSrc = fs.readFileSync(path.join(DIR, 'src', 'languages.js'), 'utf8');
  for (const code of m.languages) {
    assert.ok(appLangs.includes(code), code + ' must exist in Hilody language table');
    assert.ok(
      languagesSrc.includes(code.includes('-') ? `'${code}'` : `${code}:`),
      code + ' must exist in LIBRE_TARGETS'
    );
  }

  // Config checks
  const cfg = manifest.config;
  assert.strictEqual(cfg.serverUrl.mode, 'input');
  assert.strictEqual(cfg.serverUrl.format, 'url');
  assert.strictEqual(cfg.serverUrl.required, true);
  assert.strictEqual(cfg.serverUrl.default, undefined);
  assert.strictEqual(cfg.apiKeys.mode, 'list');
  assert.strictEqual(cfg.apiKeys.format, 'text');
  assert.strictEqual(cfg.apiKeys.required, false);
  assert.strictEqual(cfg.apiKeys.maxItems, 20);

  for (const [key, field] of Object.entries(cfg)) {
    assert.match(key, /^[A-Za-z0-9_]{1,40}$/);
    assert.ok(field.title.length >= 1 && field.title.length <= 80, key);
    assert.ok(!field.subtitle || field.subtitle.length <= 300, key);
    assert.ok(!field.placeholder || field.placeholder.length <= 200, key);
  }

  // Icon check: valid PNG <= 64 KB and <= 256x256
  const iconBuf = fs.readFileSync(path.join(DIR, 'icon.png'));
  assert.ok(iconBuf.length > 0 && iconBuf.length <= 65536, 'icon.png <= 64 KB');
  assert.deepStrictEqual(
    [...iconBuf.slice(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    'icon.png must have valid PNG signature'
  );
  const width = iconBuf.readUInt32BE(16);
  const height = iconBuf.readUInt32BE(20);
  assert.ok(width > 0 && width <= 256 && height > 0 && height <= 256, `icon dimensions ${width}x${height}`);
});

console.log(`ok ${n} tests`);
