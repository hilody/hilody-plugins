// Offline tests of src/ai-translate/mistral-translate/:
//   node tools/checks/translate/check_mistral_translate.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPlugin, makeResponse } = require('../../harness/translate_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-translate', 'mistral-translate');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));

/** A Mistral 200 answer returning JSON */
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
  return answer(parsed.lines.map(({ i, t }) => ({ i, t: '[vi] ' + t, l: 'fr' })));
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

t('manifest integrity, required fields, languages, default prompt & icon', () => {
  assert.strictEqual(manifest.metadata.usesAi, true);
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'Mistral Translate');
  assert.strictEqual(manifest.metadata.webPage, 'https://chat.mistral.ai/');
  assert.strictEqual(manifest.script['translate.lines'], 'translate.js');

  // Required 3 ai-translate config fields (per manifest_rules.dart)
  assert.strictEqual(manifest.config.model.mode, 'select');
  assert.strictEqual(manifest.config.model.format, 'single');
  assert.strictEqual(manifest.config.model.custom, true);
  assert.strictEqual(manifest.config.model.required, true);
  assert.ok(manifest.config.model.options.some((o) => o.value === manifest.config.model.default));

  assert.strictEqual(manifest.config.style.mode, 'select');
  assert.strictEqual(manifest.config.style.format, 'single');
  assert.ok(manifest.config.style.options.some((o) => o.value === manifest.config.style.default));

  assert.strictEqual(manifest.config.customInstruction.mode, 'input');
  assert.strictEqual(manifest.config.customInstruction.format, 'text');

  assert.strictEqual(manifest.config.apiKeys.mode, 'list');
  assert.strictEqual(manifest.config.apiKeys.format, 'text');
  assert.strictEqual(manifest.config.apiKeys.required, true);
  assert.strictEqual(manifest.config.temperature.min, 0);
  assert.strictEqual(manifest.config.temperature.max, 1.5);

  // Full 41-language list including European & Asian languages
  assert.strictEqual(manifest.translate.languages.length, 41);
  for (const code of ['vi', 'en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'pl', 'sv', 'ja', 'ko', 'zh-Hans', 'zh-Hant']) {
    assert.ok(manifest.translate.languages.includes(code), 'missing language ' + code);
  }

  // Default prompt matches script constant
  const plugin = loadPlugin(DIR, { fetch: () => { throw new Error('unused'); } });
  assert.strictEqual(manifest.config.systemPrompt.default, plugin.DEFAULT_SYSTEM_PROMPT);

  // Icon check (PNG, <= 256x256, <= 64 KiB)
  const icon = fs.readFileSync(path.join(DIR, 'icon.png'));
  assert.ok(icon.length >= 24 && icon.length <= 65536);
  assert.deepStrictEqual([...icon.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const w = icon.readUInt32BE(16);
  const h = icon.readUInt32BE(20);
  assert.ok(w >= 1 && w <= 256 && h >= 1 && h <= 256);
});

t('one item per line, blanks and symbols kept and not sent', () => {
  const { result, calls } = run({ lines: ['La vie en rose', '', '♪ ♪', '(x2)', 'Au revoir'], to: 'vi' }, { replies: echo });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://api.mistral.ai/v1/chat/completions');
  assert.deepStrictEqual(calls[0].body.response_format, { type: 'json_object' });
  const sent = JSON.parse(calls[0].body.messages[1].content);
  assert.deepStrictEqual(sent.lines, [{ i: 0, t: 'La vie en rose' }, { i: 4, t: 'Au revoir' }]);
  assert.deepStrictEqual(result.ok, [
    { text: '[vi] La vie en rose', detected: 'fr' },
    { text: '' },
    { text: '♪ ♪' },
    { text: '(x2)' },
    { text: '[vi] Au revoir', detected: 'fr' },
  ]);
});

t('custom model, temperature clamping, song context toggle, European target notes & custom instruction', () => {
  const song = { title: 'Ne me quitte pas', artist: 'Jacques Brel', lyrics: 'Ne me quitte pas...' };
  const r1 = run({ lines: ['Do not leave me'], to: 'fr', song }, {
    replies: echo,
    config: { model: 'ministral-8b-latest', temperature: 2.0, customInstruction: 'Use intimate tu form', useSongContext: true },
  });
  assert.strictEqual(r1.calls[0].body.model, 'ministral-8b-latest');
  assert.strictEqual(r1.calls[0].body.temperature, 1.5);
  assert.ok(r1.calls[0].body.messages[0].content.includes('tu or vous'));
  assert.ok(r1.calls[0].body.messages[0].content.includes('Use intimate tu form'));
  assert.ok(JSON.parse(r1.calls[0].body.messages[1].content).song);

  const r2 = run({ lines: ['Do not leave me'], to: 'fr', song }, {
    replies: echo,
    config: { useSongContext: false },
  });
  assert.strictEqual(JSON.parse(r2.calls[0].body.messages[1].content).song, undefined);
});

t('magistral reasoning model omits response_format and extracts text from content block array', () => {
  const { result, calls } = run({ lines: ['Sous le ciel de Paris'], to: 'en' }, {
    config: { model: 'magistral-custom' },
    replies: [makeResponse(200, {
      choices: [{
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: [{ type: 'text', text: 'Translating French lyric...' }] },
            { type: 'text', text: '```json\n{"lines":[{"i":0,"t":"Under the sky of Paris","l":"fr"}]}\n```' },
          ],
        },
        finish_reason: 'stop',
      }],
    })],
  });
  assert.strictEqual(calls[0].body.model, 'magistral-custom');
  assert.ok(!('response_format' in calls[0].body));
  assert.deepStrictEqual(result.ok, [{ text: 'Under the sky of Paris', detected: 'fr' }]);
});

t('items answered out of order land on their own line; extras ignored', () => {
  const { result } = run({ lines: ['a b', 'c d'], to: 'vi' }, {
    replies: [answer([{ i: 1, t: 'D' }, { i: 7, t: 'x' }, { i: 0, t: 'B' }, { i: 0, t: 'dup' }])],
  });
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['B', 'D']);
});

t('skipped and untranslated lines are retried once alone, then filled', () => {
  const { result, calls } = run({ lines: ['one two three four', 'five six'], to: 'vi' }, {
    replies: [
      answer([{ i: 0, t: 'one two three four', l: 'en' }]),
      answer([{ i: 0, t: 'một hai ba bốn', l: 'en' }, { i: 1, t: 'năm sáu', l: 'en' }]),
    ],
  });
  assert.strictEqual(calls.length, 2);
  const sentRetry = JSON.parse(calls[1].body.messages[1].content);
  assert.deepStrictEqual(sentRetry.lines, [{ i: 0, t: 'one two three four' }, { i: 1, t: 'five six' }]);
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['một hai ba bốn', 'năm sáu']);
});

t('token limit reached (length and model_length) reports invalidResponse', () => {
  for (const reason of ['length', 'model_length']) {
    const { result } = run({ lines: ['one two'], to: 'vi' }, {
      replies: [makeResponse(200, { choices: [{ message: { content: '...' }, finish_reason: reason }] })],
    });
    assert.strictEqual(result.kind, 'invalidResponse');
    assert.match(result.error, /token limit/i);
  }
});

t('missing API key returns auth error without sending', () => {
  const { result, calls } = run({ lines: ['hello'], to: 'vi' }, { replies: [], config: { apiKeys: [] } });
  assert.strictEqual(calls.length, 0);
  assert.strictEqual(result.kind, 'auth');
});

t('auth and quota errors rotate through keys until success', () => {
  const { result, calls } = run({ lines: ['bonjour tout le monde'], to: 'vi' }, {
    replies: [
      makeResponse(401, { message: 'Unauthorized' }),
      makeResponse(402, { message: 'Insufficient balance' }),
      echo,
    ],
    config: { apiKeys: ['bad-key', 'empty-key', 'good-key'] },
  });
  assert.strictEqual(calls.length, 3);
  assert.strictEqual(calls[0].headers.authorization, 'Bearer bad-key');
  assert.strictEqual(calls[1].headers.authorization, 'Bearer empty-key');
  assert.strictEqual(calls[2].headers.authorization, 'Bearer good-key');
  assert.strictEqual(result.ok[0].text, '[vi] bonjour tout le monde');
});

t('rate limit with retry-after header reports wait time and ranks highest across rotated keys', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [
      makeResponse(401, { message: 'Unauthorized' }),
      makeResponse(429, { message: 'Rate limit exceeded' }, { 'Retry-After': '15' }),
    ],
    config: { apiKeys: ['k1', 'k2'] },
  });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(result.kind, 'rateLimited');
  assert.strictEqual(result.retryAfterSec, 15);
});

t('Mistral uses a fixed HTTP 422 explanation', () => {
  const { result } = run({ lines: ['hello'], to: 'vi' }, {
    replies: [makeResponse(422, { error: { message: 'Extra inputs are not permitted key=secret' } })],
  });
  assert.strictEqual(result.error, 'Mistral HTTP 422: Extra inputs are not permitted');
});

t('422 validation error and 500 server error do not rotate', () => {
  const r422 = run({ lines: ['hello'], to: 'vi' }, {
    replies: [makeResponse(422, { detail: [{ msg: 'Extra inputs are not permitted' }] })],
    config: { apiKeys: ['k1', 'k2'] },
  });
  assert.strictEqual(r422.calls.length, 1);
  assert.strictEqual(r422.result.kind, 'invalidResponse');
  assert.match(r422.result.error, /Extra inputs are not permitted/);

  const r500 = run({ lines: ['hello'], to: 'vi' }, {
    replies: [makeResponse(500, { message: 'Internal error' })],
    config: { apiKeys: ['k1', 'k2'] },
  });
  assert.strictEqual(r500.calls.length, 1);
  assert.strictEqual(r500.result.kind, 'server');
});

t('retired Magistral aliases run on their replacements', () => {
  const body = (model) => run({ lines: ['hi there'], to: 'vi' }, { replies: echo, config: { model } }).calls[0].body;
  assert.strictEqual(body('magistral-medium-latest').model, 'mistral-medium-latest');
  assert.strictEqual(body('magistral-small-latest').model, 'mistral-small-latest');
});

console.log('ok ' + n + ' tests');
