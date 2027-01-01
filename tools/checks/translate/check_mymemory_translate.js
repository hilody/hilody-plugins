// Offline tests for src/translate/mymemory-translate/:
// `node tools/checks/translate/check_mymemory_translate.js`.
// MyMemory API is stubbed; each test scripts the HTTP answers the plugin gets.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPlugin, makeResponse } = require('../../harness/translate_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'translate', 'mymemory-translate');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));

/** Helper to build a standard MyMemory API JSON response. */
const mmAnswer = (translatedText, { detected = 'en', status = 200, details = '', quotaFinished = false } = {}, httpStatus = 200) =>
  makeResponse(httpStatus, {
    responseData: {
      translatedText,
      match: 0.85,
      ...(detected !== null ? { detectedLanguage: detected } : {}),
    },
    quotaFinished,
    responseDetails: details,
    responseStatus: status,
  });

function run(input, { replies, config = {} }) {
  const calls = [];
  const queue = Array.isArray(replies) ? replies.slice() : null;
  const fetch = (url, options = {}) => {
    const parsed = new URL(url);
    const req = {
      url,
      method: options.method || 'GET',
      headers: options.headers || {},
      q: parsed.searchParams.get('q'),
      langpair: parsed.searchParams.get('langpair'),
      de: parsed.searchParams.get('de'),
    };
    calls.push(req);
    const next = queue ? queue.shift() : replies;
    if (!next) throw new Error('unexpected fetch #' + calls.length);
    return typeof next === 'function' ? next(req) : next;
  };
  const plugin = loadPlugin(DIR, { fetch, config });
  return { result: plugin.execute(input), calls };
}

let n = 0;
const t = (name, f) => {
  try {
    f();
    n++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
};

t('plugin manifest structure, config, and icon constraints', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'MyMemory Translate');
  assert.strictEqual(manifest.metadata.version, 4);
  assert.deepStrictEqual(manifest.metadata.languages, ['*']);
  assert.strictEqual(manifest.metadata.author, 'hilody');
  assert.strictEqual(manifest.script['translate.lines'], 'translate.js');

  assert(Array.isArray(manifest.translate.languages));
  assert(manifest.translate.languages.includes('vi'));
  assert(manifest.translate.languages.includes('en'));
  assert(manifest.translate.languages.includes('zh-Hans'));
  assert(manifest.translate.languages.includes('zh-Hant'));
  assert(manifest.translate.maxLines >= 10 && manifest.translate.maxLines <= 200);
  assert(manifest.translate.maxChars >= 1000 && manifest.translate.maxChars <= 20000);
  assert(manifest.translate.timeoutSec >= 10 && manifest.translate.timeoutSec <= 90);

  assert.strictEqual(manifest.config.email.mode, 'input');
  assert.strictEqual(manifest.config.email.format, 'text');
  assert.strictEqual(manifest.config.email.required, false);

  assert.strictEqual(manifest.config.sourceLanguage.mode, 'select');
  assert.strictEqual(manifest.config.sourceLanguage.format, 'single');
  assert.strictEqual(manifest.config.sourceLanguage.default, 'auto');
  assert(Array.isArray(manifest.config.sourceLanguage.options));
  assert(manifest.config.sourceLanguage.options.some((o) => o.value === 'auto'));

  const iconBuf = fs.readFileSync(path.join(DIR, 'icon.png'));
  assert(iconBuf.length <= 64 * 1024, 'icon.png must be <= 64 KB');
  assert.strictEqual(iconBuf.toString('hex', 0, 8), '89504e470d0a1a0a', 'icon.png must be a valid PNG');
  const width = iconBuf.readUInt32BE(16);
  const height = iconBuf.readUInt32BE(20);
  assert(width > 0 && width <= 256, 'icon width <= 256');
  assert(height > 0 && height <= 256, 'icon height <= 256');
});

t('zero-config autodetect: preserves blanks/symbols, exact order, and detected language', () => {
  const echo = (req) => mmAnswer(
    req.q.split('\n').map((line) => '[vi] ' + line).join('\n'),
    { detected: 'en' }
  );
  const { result, calls } = run({
    lines: ['Hello world', '', '   ', '♪ ♪', '(x2)', 'How are you?'],
    to: 'vi',
  }, { replies: echo });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].method, 'GET');
  assert.strictEqual(calls[0].langpair, 'autodetect|vi');
  assert.strictEqual(calls[0].de, null);
  assert.strictEqual(calls[0].q, 'Hello world\nHow are you?');
  assert.deepStrictEqual(result.ok, [
    { text: '[vi] Hello world', detected: 'en' },
    { text: '' },
    { text: '   ' },
    { text: '♪ ♪' },
    { text: '(x2)' },
    { text: '[vi] How are you?', detected: 'en' },
  ]);
});

t('optional email config is passed as de parameter', () => {
  const echo = (req) => mmAnswer('Xin chào', { detected: 'en' });
  const { result, calls } = run({
    lines: ['Hello'],
    to: 'vi',
  }, {
    replies: echo,
    config: { email: 'user@example.com' },
  });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].de, 'user@example.com');
  assert.deepStrictEqual(result.ok, [{ text: 'Xin chào', detected: 'en' }]);
});

t('sourceLanguage override sends explicit langpair and falls back to configured detected tag', () => {
  const echo = () => mmAnswer('Xin chào thế giới', { detected: null });
  const { result, calls } = run({
    lines: ['こんにちは世界'],
    to: 'vi',
  }, {
    replies: echo,
    config: { sourceLanguage: 'ja' },
  });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].langpair, 'ja|vi');
  assert.deepStrictEqual(result.ok, [{ text: 'Xin chào thế giới', detected: 'ja' }]);
});

t('explicit sourceLanguage equal to target returns lines unchanged without HTTP call', () => {
  const { result, calls } = run({
    lines: ['Hello world', '', 'Goodbye'],
    to: 'en',
  }, {
    replies: [],
    config: { sourceLanguage: 'en' },
  });

  assert.strictEqual(calls.length, 0);
  assert.deepStrictEqual(result.ok, [
    { text: 'Hello world', detected: 'en' },
    { text: '' },
    { text: 'Goodbye', detected: 'en' },
  ]);
});

t('target code mapping and detected tag normalization', () => {
  const rZhHans = run(
    { lines: ['hello'], to: 'zh-Hans' },
    { replies: () => mmAnswer('你好', { detected: 'en-GB' }) }
  );
  assert.strictEqual(rZhHans.calls[0].langpair, 'autodetect|zh-CN');
  assert.strictEqual(rZhHans.result.ok[0].detected, 'en');

  const rZhHant = run(
    { lines: ['你好'], to: 'zh-Hant' },
    { replies: () => mmAnswer('哈囉', { detected: 'zh-CN' }) }
  );
  assert.strictEqual(rZhHant.calls[0].langpair, 'autodetect|zh-TW');
  assert.strictEqual(rZhHant.result.ok[0].detected, 'zh-Hans');

  const rFromZhTw = run(
    { lines: ['哈囉'], to: 'en' },
    { replies: () => mmAnswer('Hello', { detected: 'zh-TW' }) }
  );
  assert.strictEqual(rFromZhTw.result.ok[0].detected, 'zh-Hant');

  const rIwNb = run(
    { lines: ['שלום'], to: 'en' },
    { replies: () => mmAnswer('Shalom', { detected: 'iw' }) }
  );
  assert.strictEqual(rIwNb.result.ok[0].detected, 'he');
});

t('unsupported target language reports clear error without HTTP call', () => {
  const { result, calls } = run({ lines: ['hello'], to: 'xx-invalid' }, { replies: [] });
  assert.strictEqual(calls.length, 0);
  assert(result.error);
  assert(result.error.includes('xx-invalid'));
});

t('empty array and all blank/symbol lines make zero HTTP calls', () => {
  const empty = run({ lines: [], to: 'vi' }, { replies: [] });
  assert.strictEqual(empty.calls.length, 0);
  assert.deepStrictEqual(empty.result.ok, []);

  const blanks = run({ lines: ['', '   ', '\t', '♪ ♪', '(x3)'], to: 'vi' }, { replies: [] });
  assert.strictEqual(blanks.calls.length, 0);
  assert.deepStrictEqual(blanks.result.ok, [
    { text: '' },
    { text: '   ' },
    { text: '\t' },
    { text: '♪ ♪' },
    { text: '(x3)' },
  ]);

  // Even when keepSymbols is false, blank/whitespace-only lines are never sent.
  const onlySpaces = run(
    { lines: ['', '   '], to: 'vi' },
    { replies: [], config: { keepSymbols: false } }
  );
  assert.strictEqual(onlySpaces.calls.length, 0);
  assert.deepStrictEqual(onlySpaces.result.ok, [{ text: '' }, { text: '   ' }]);
});

t('batches lines strictly within 500-byte per-request limit and <= 10 requests', () => {
  // 12 lines of 80 ASCII chars each = ~971 bytes -> must split into 3 batches (<= 480 bytes each)
  const lines = Array.from({ length: 12 }, (_, i) => `Line ${String(i + 1).padStart(2, '0')}: ` + 'a'.repeat(70));
  const echo = (req) => {
    const bytes = Buffer.byteLength(req.q, 'utf8');
    assert(bytes <= 500, 'query exceeded 500 bytes: ' + bytes);
    return mmAnswer(
      req.q.split('\n').map((l) => '[vi] ' + l).join('\n'),
      { detected: 'en' }
    );
  };

  const { result, calls } = run({ lines, to: 'vi' }, { replies: echo });
  assert(calls.length >= 2 && calls.length <= 10, 'expected 2..10 batches, got ' + calls.length);
  assert.strictEqual(result.ok.length, lines.length);
  for (let i = 0; i < lines.length; i++) {
    assert.strictEqual(result.ok[i].text, '[vi] ' + lines[i]);
    assert.strictEqual(result.ok[i].detected, 'en');
  }
});

t('recovers from multi-line count mismatch via binary split', () => {
  const lines = ['Line one', 'Line two', 'Line three', 'Line four'];
  let callIndex = 0;
  const replies = (req) => {
    callIndex++;
    const parts = req.q.split('\n');
    // First call collapses all 4 lines into 2 lines to simulate a newline drop
    if (callIndex === 1) {
      return mmAnswer('Merged A\nMerged B', { detected: 'en' });
    }
    return mmAnswer(parts.map((p) => '[vi] ' + p).join('\n'), { detected: 'en' });
  };

  const { result, calls } = run({ lines, to: 'vi' }, { replies });
  assert.strictEqual(calls.length, 3);
  assert.deepStrictEqual(result.ok, [
    { text: '[vi] Line one', detected: 'en' },
    { text: '[vi] Line two', detected: 'en' },
    { text: '[vi] Line three', detected: 'en' },
    { text: '[vi] Line four', detected: 'en' },
  ]);
});

t('handles PLEASE SELECT TWO DISTINCT LANGUAGES cleanly as same-language lines', () => {
  const sameLangReply = mmAnswer('PLEASE SELECT TWO DISTINCT LANGUAGES', {
    detected: null,
    status: '403',
    details: 'PLEASE SELECT TWO DISTINCT LANGUAGES',
    quotaFinished: null,
  });

  const { result, calls } = run({
    lines: ['Already English', 'Still English'],
    to: 'en',
  }, { replies: sameLangReply });

  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(result.ok, [
    { text: 'Already English', detected: 'en' },
    { text: 'Still English', detected: 'en' },
  ]);
});

t('quota exceeded responses map to kind: quota', () => {
  // 1. JSON responseStatus: 429 (even on HTTP 200)
  const r1 = run({ lines: ['Hello'], to: 'vi' }, {
    replies: mmAnswer(
      'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY. NEXT AVAILABLE IN 12 HOURS',
      { status: 429, details: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY', quotaFinished: true },
      200
    ),
  });
  assert.strictEqual(r1.result.kind, 'quota');

  // 2. HTTP 429 with MyMemory JSON body
  const r2 = run({ lines: ['Hello'], to: 'vi' }, {
    replies: mmAnswer(
      'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.',
      { status: 429, quotaFinished: true },
      429
    ),
  });
  assert.strictEqual(r2.result.kind, 'quota');

  // 3. HTTP 200 with responseStatus 200 but warning text inside translatedText
  const r3 = run({ lines: ['Hello'], to: 'vi' }, {
    replies: mmAnswer(
      'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY. VISIT HTTPS://MYMEMORY.TRANSLATED.NET/DOC/USAGELIMITS.PHP',
      { status: 200, quotaFinished: false },
      200
    ),
  });
  assert.strictEqual(r3.result.kind, 'quota');
  for (const { result } of [r1, r2, r3]) {
    assert.strictEqual(result.error, 'MyMemory Translate quota exceeded');
  }
});

t('an error inside a split half or a long line keeps its kind', () => {
  const tooMany = makeResponse(429, 'Too many requests');
  const merged = mmAnswer('merged', { detected: 'en' });
  const lines = ['one', 'two', 'three', 'four'];
  const half = mmAnswer('a\nb', { detected: 'en' });
  for (const replies of [[merged, tooMany], [merged, half, tooMany]]) {
    assert.strictEqual(run({ lines, to: 'vi' }, { replies }).result.kind, 'rateLimited');
  }
  const long = run({ lines: ['word '.repeat(150)], to: 'vi' }, { replies: [tooMany] });
  assert.strictEqual(long.result.kind, 'rateLimited');
});

t('generic HTTP 429 with Retry-After maps to rateLimited', () => {
  const res429 = makeResponse(429, 'Too many requests', { 'retry-after': '20' });
  const { result } = run({ lines: ['Hello'], to: 'vi' }, { replies: res429 });
  assert.strictEqual(result.kind, 'rateLimited');
  assert.strictEqual(result.retryAfterSec, 20);
});

t('invalid email response maps to auth error', () => {
  const badEmail = mmAnswer('INVALID EMAIL PROVIDED', {
    detected: null,
    status: '403',
    details: 'INVALID EMAIL PROVIDED',
    quotaFinished: null,
  });
  const { result } = run(
    { lines: ['Hello'], to: 'vi' },
    { replies: badEmail, config: { email: 'not-an-email' } }
  );
  assert.strictEqual(result.kind, 'auth');
});

t('decodes HTML entities in translated output', () => {
  const reply = mmAnswer('&quot;Hello&quot; &amp; &#39;World&#39; &lt;3&gt;', { detected: 'en' });
  const { result } = run({ lines: ['test'], to: 'vi' }, { replies: reply });
  assert.strictEqual(result.ok[0].text, '"Hello" & \'World\' <3>');
});

t('non-JSON and HTTP 500 responses return appropriate error kinds', () => {
  const badJson = run({ lines: ['Hello'], to: 'vi' }, { replies: makeResponse(200, '<html>error</html>') });
  assert.strictEqual(badJson.result.kind, 'invalidResponse');

  const srvErr = run({ lines: ['Hello'], to: 'vi' }, { replies: makeResponse(502, 'Bad Gateway') });
  assert.strictEqual(srvErr.result.kind, 'server');
});

console.log('check_mymemory_translate: ' + n + ' tests passed');
