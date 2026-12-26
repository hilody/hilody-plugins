// Offline tests of src/ai-translate/glm-translate/:
//   node tools/checks/translate/check_glm_translate.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPlugin, makeResponse } = require('../../harness/translate_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-translate', 'glm-translate');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));

/** A GLM 200 answer returning JSON */
const answer = (items, extra = {}) => makeResponse(200, {
  choices: [{
    message: { role: 'assistant', content: JSON.stringify({ lines: items }) },
    finish_reason: 'stop',
    ...extra,
  }],
});

/** Echo translator */
const echo = (req) => {
  const parsed = JSON.parse(req.body.messages[1].content);
  return answer(parsed.lines.map(({ i, t }) => ({ i, t: '[vi] ' + t, l: 'en' })));
};

function run(input, { replies, config = {} }) {
  const calls = [];
  const queue = Array.isArray(replies) ? replies.slice() : null;
  const fetch = (url, options) => {
    const req = { url, headers: options.headers, body: JSON.parse(options.body) };
    calls.push(req);
    const next = queue ? queue.shift() : replies;
    if (!next) throw new Error('unexpected fetch #' + calls.length);
    return typeof next === 'function' ? next(req) : next;
  };
  const plugin = loadPlugin(DIR, { fetch, config: { apiKeys: ['k1'], ...config } });
  return { result: plugin.execute(input), calls, plugin };
}

let n = 0;
const t = (name, f) => { try { f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };

t('manifest integrity, required fields, hosts, and icon', () => {
  assert.strictEqual(manifest.metadata.type, 'ai-translate');
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'GLM Translate');
  assert.strictEqual(manifest.metadata.version, 3);
  assert.strictEqual(manifest.metadata.author, 'hilody');
  assert.deepStrictEqual(manifest.metadata.hosts, ['api.z.ai', 'open.bigmodel.cn', 'chat.z.ai']);
  assert.strictEqual(manifest.metadata.webPage, 'https://chat.z.ai/');
  for (const h of manifest.metadata.hosts) assert.ok(!h.includes('*'), 'no wildcard host');
  assert.strictEqual(manifest.script.translate, 'translate.js');

  // Required 3 ai-translate tune fields
  assert.strictEqual(manifest.config.model.mode, 'select');
  assert.strictEqual(manifest.config.model.format, 'single');
  assert.strictEqual(manifest.config.model.custom, true);
  assert.strictEqual(manifest.config.model.required, true);
  assert.ok(manifest.config.model.options.some((o) => o.value === manifest.config.model.default));
  assert.strictEqual(manifest.config.style.mode, 'select');
  assert.strictEqual(manifest.config.style.format, 'single');
  assert.strictEqual(manifest.config.customInstruction.mode, 'input');
  assert.strictEqual(manifest.config.customInstruction.format, 'text');

  // Remaining required config fields
  for (const key of ['apiKeys', 'endpointRegion', 'temperature', 'maxOutputTokens', 'useSongContext', 'retryUntranslated', 'systemPrompt']) {
    assert.ok(key in manifest.config, 'missing config.' + key);
  }
  assert.strictEqual(manifest.config.apiKeys.mode, 'list');
  assert.strictEqual(manifest.config.apiKeys.format, 'text');
  assert.strictEqual(manifest.config.apiKeys.maxItems, 20);
  assert.strictEqual(manifest.config.apiKeys.required, true);
  assert.strictEqual(manifest.config.endpointRegion.default, 'intl');
  assert.deepStrictEqual(manifest.config.endpointRegion.options.map((o) => o.value), ['intl', 'cn']);
  assert.strictEqual(manifest.config.temperature.min, 0);
  assert.strictEqual(manifest.config.temperature.max, 1);

  // Default system prompt matches script constant
  const plugin = loadPlugin(DIR, { fetch: () => { throw new Error('unused'); } });
  assert.strictEqual(plugin.DEFAULT_SYSTEM_PROMPT, manifest.config.systemPrompt.default);

  // Icon validation
  const icon = fs.readFileSync(path.join(DIR, 'icon.png'));
  assert.ok(icon.length <= 65536, 'icon.png <= 64 KB');
  assert.deepStrictEqual(icon.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]));
  const w = icon.readUInt32BE(16);
  const h = icon.readUInt32BE(20);
  assert.ok(w > 0 && w <= 256 && h > 0 && h <= 256, 'icon.png <= 256x256');
});

t('one item per line, blanks and symbols kept and not sent (default intl endpoint)', () => {
  const { result, calls } = run({ lines: ['Hello there', '', '♪ ♪', '(x2)', 'Goodbye'], to: 'vi' }, { replies: echo });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://api.z.ai/api/paas/v4/chat/completions');
  assert.strictEqual(calls[0].body.model, 'glm-4.5-air');
  assert.deepStrictEqual(calls[0].body.thinking, { type: 'disabled' });
  assert.deepStrictEqual(calls[0].body.response_format, { type: 'json_object' });
  const sent = JSON.parse(calls[0].body.messages[1].content);
  assert.deepStrictEqual(sent.lines, [{ i: 0, t: 'Hello there' }, { i: 4, t: 'Goodbye' }]);
  assert.deepStrictEqual(result.ok, [
    { text: '[vi] Hello there', detected: 'en' },
    { text: '' },
    { text: '♪ ♪' },
    { text: '(x2)' },
    { text: '[vi] Goodbye', detected: 'en' },
  ]);
});

t('uses China Mainland endpoint when endpointRegion is cn', () => {
  const { calls } = run({ lines: ['test line'], to: 'vi' }, {
    replies: echo,
    config: { endpointRegion: 'cn' },
  });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://open.bigmodel.cn/api/paas/v4/chat/completions');
});

t('glm-4-plus and custom models omit thinking param and clamp temperature 0..1', () => {
  const r1 = run({ lines: ['hello world'], to: 'vi' }, {
    replies: echo,
    config: { model: 'glm-4-plus', temperature: 1.8 },
  });
  assert.strictEqual(r1.calls[0].body.model, 'glm-4-plus');
  assert.strictEqual(r1.calls[0].body.temperature, 1);
  assert.ok(!('thinking' in r1.calls[0].body));

  const r2 = run({ lines: ['hello world'], to: 'vi' }, {
    replies: echo,
    config: { model: 'glm-custom-preview' },
  });
  assert.strictEqual(r2.calls[0].body.model, 'glm-custom-preview');
});

t('song context and custom instruction are forwarded when enabled', () => {
  const song = { title: 'Blue', artist: 'Singer', lyrics: 'full text' };
  const { calls } = run({ lines: ['hello world'], to: 'vi', song }, {
    replies: echo,
    config: { style: 'poetic', customInstruction: 'Keep rhyming pairs', useSongContext: true },
  });
  const sys = calls[0].body.messages[0].content;
  assert.ok(sys.includes('STYLE: poetic'));
  assert.ok(sys.includes('Keep rhyming pairs'));
  assert.ok(sys.includes('"Blue" by Singer'));
  const sent = JSON.parse(calls[0].body.messages[1].content);
  assert.deepStrictEqual(sent.song, song);

  const off = run({ lines: ['hello world'], to: 'vi', song }, {
    replies: echo,
    config: { useSongContext: false },
  });
  const sentOff = JSON.parse(off.calls[0].body.messages[1].content);
  assert.ok(!('song' in sentOff));
});

t('items answered out of order land on their own line; extras ignored; code fences stripped', () => {
  const fenced = makeResponse(200, {
    choices: [{
      message: {
        role: 'assistant',
        content: '```json\n' + JSON.stringify({
          lines: [{ i: 1, t: 'D', l: 'en' }, { i: 7, t: 'x', l: 'en' }, { i: 0, t: 'B', l: 'en' }, { i: 0, t: 'dup', l: 'en' }],
        }) + '\n```',
      },
      finish_reason: 'stop',
    }],
  });
  const { result } = run({ lines: ['a b', 'c d'], to: 'vi' }, { replies: [fenced] });
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['B', 'D']);
});

t('skipped and untranslated lines are retried once', () => {
  const { result, calls } = run({ lines: ['one two', 'three four five six'], to: 'vi' }, {
    replies: [
      answer([{ i: 0, t: 'một hai', l: 'en' }, { i: 1, t: 'three four five six', l: 'en' }]),
      answer([{ i: 1, t: 'ba bốn năm sáu', l: 'en' }]),
    ],
  });
  assert.strictEqual(calls.length, 2);
  const sentRetry = JSON.parse(calls[1].body.messages[1].content);
  assert.deepStrictEqual(sentRetry.lines, [{ i: 1, t: 'three four five six' }]);
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['một hai', 'ba bốn năm sáu']);
});

t('token limit reached reports length error', () => {
  const { result } = run({ lines: ['one two'], to: 'vi' }, {
    replies: [makeResponse(200, { choices: [{ message: { content: '...' }, finish_reason: 'length' }] })],
  });
  assert.strictEqual(result.kind, 'invalidResponse');
  assert.match(result.error, /token limit/i);
});

t('auth error rotates through keys until success', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [
      makeResponse(401, { error: { code: '1002', message: 'Authorization failed' } }),
      echo,
    ],
    config: { apiKeys: ['bad-key', 'good-key'] },
  });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0].headers.authorization, 'Bearer bad-key');
  assert.strictEqual(calls[1].headers.authorization, 'Bearer good-key');
  assert.strictEqual(result.ok[0].text, '[vi] hello world');
});

t('Zhipu 1113 balance error rotates to next key as quota', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [
      makeResponse(429, { error: { code: '1113', message: 'Insufficient balance' } }),
      echo,
    ],
    config: { apiKeys: 'empty-key, funded-key' },
  });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[1].headers.authorization, 'Bearer funded-key');
  assert.strictEqual(result.ok[0].text, '[vi] hello world');
});

t('rate limit with retry-after header reports wait time and ranks above auth/quota', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [
      makeResponse(401, { error: { code: '1002', message: 'bad key' } }),
      makeResponse(429, { error: { code: '1302', message: 'High concurrency' } }, { 'Retry-After': '20' }),
      makeResponse(402, { error: { code: '1113', message: 'No balance' } }),
    ],
    config: { apiKeys: ['k1', 'k2', 'k3'] },
  });
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(result.kind, 'rateLimited');
  assert.strictEqual(result.retryAfterSec, 20);
});

t('missing apiKeys returns auth error without fetching', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [],
    config: { apiKeys: [] },
  });
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(result.kind, 'auth');
});

t('GLM-4.6/4.7/5.x turn thinking off; 5.3+ can only think less', () => {
  const body = (model) => run({ lines: ['hi there'], to: 'vi' }, { replies: echo, config: { model } }).calls[0].body;
  for (const model of ['glm-4.5-air', 'glm-4.6', 'glm-4.7-flash', 'glm-5', 'glm-5.2']) {
    assert.deepStrictEqual(body(model).thinking, { type: 'disabled' }, model);
    assert.ok(!('reasoning_effort' in body(model)), model);
  }
  for (const model of ['glm-5.3', 'glm-5.3-flash', 'glm-5.4']) {
    assert.strictEqual(body(model).thinking, undefined, model);
    assert.strictEqual(body(model).reasoning_effort, 'low', model);
  }
});

console.log('ok ' + n + ' tests');
