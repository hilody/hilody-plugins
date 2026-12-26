// Offline tests of src/ai-translate/kimi-translate/: `node tools/checks/translate/check_kimi_translate.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPlugin, makeResponse } = require('../../harness/translate_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-translate', 'kimi-translate');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));

/** A Kimi 200 answer returning JSON */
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

t('manifest integrity, hosts, required fields, icon, and prompt sync', () => {
  assert.strictEqual(manifest.metadata.type, 'ai-translate');
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'Kimi Translate');
  assert.strictEqual(manifest.metadata.version, 4);
  assert.strictEqual(manifest.metadata.author, 'hilody');
  assert.deepStrictEqual(manifest.metadata.hosts, ['api.moonshot.ai', 'api.moonshot.cn', 'www.kimi.com']);
  assert.strictEqual(manifest.metadata.webPage, 'https://www.kimi.com/');
  for (const h of manifest.metadata.hosts) assert.ok(!h.includes('*'));
  assert.strictEqual(manifest.script.translate, 'translate.js');

  // Required 3 ai-translate config fields + standard provider fields
  assert.strictEqual(manifest.config.model.mode, 'select');
  assert.strictEqual(manifest.config.model.format, 'single');
  assert.strictEqual(manifest.config.model.custom, true);
  assert.ok(manifest.config.model.options.some((o) => o.value === manifest.config.model.default));

  assert.strictEqual(manifest.config.style.mode, 'select');
  assert.strictEqual(manifest.config.style.format, 'single');

  assert.strictEqual(manifest.config.customInstruction.mode, 'input');
  assert.strictEqual(manifest.config.customInstruction.format, 'text');

  assert.strictEqual(manifest.config.apiKeys.mode, 'list');
  assert.strictEqual(manifest.config.apiKeys.format, 'text');
  assert.strictEqual(manifest.config.apiKeys.maxItems, 20);
  assert.strictEqual(manifest.config.apiKeys.required, true);

  assert.strictEqual(manifest.config.endpointRegion.mode, 'select');
  assert.strictEqual(manifest.config.endpointRegion.format, 'single');
  assert.strictEqual(manifest.config.endpointRegion.default, 'intl');

  assert.strictEqual(manifest.config.temperature.min, 0);
  assert.strictEqual(manifest.config.temperature.max, 1);
  assert.strictEqual(manifest.config.useSongContext.mode, 'toggle');
  assert.strictEqual(manifest.config.retryUntranslated.mode, 'toggle');
  assert.strictEqual(manifest.config.systemPrompt.format, 'multiline');

  const plugin = loadPlugin(DIR, { fetch: () => { throw new Error('unused'); } });
  assert.strictEqual(plugin.DEFAULT_SYSTEM_PROMPT, manifest.config.systemPrompt.default);

  const icon = fs.readFileSync(path.join(DIR, 'icon.png'));
  assert.ok(icon.length > 0 && icon.length <= 65536);
  assert.ok(icon.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])));
  const w = icon.readUInt32BE(16), h = icon.readUInt32BE(20);
  assert.ok(w > 0 && w <= 256 && h > 0 && h <= 256);
});

t('one item per line, blanks and symbols kept and not sent, default intl endpoint', () => {
  const { result, calls } = run({ lines: ['Hello there', '', '♪ ♪', 'Goodbye'], to: 'vi' }, { replies: echo });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://api.moonshot.ai/v1/chat/completions');
  assert.strictEqual(calls[0].body.model, 'kimi-k3.2-flash');
  assert.deepStrictEqual(calls[0].body.response_format, { type: 'json_object' });
  const sent = JSON.parse(calls[0].body.messages[1].content);
  assert.deepStrictEqual(sent.lines, [{ i: 0, t: 'Hello there' }, { i: 3, t: 'Goodbye' }]);
  assert.deepStrictEqual(result.ok, [
    { text: '[vi] Hello there', detected: 'en' },
    { text: '' },
    { text: '♪ ♪' },
    { text: '[vi] Goodbye', detected: 'en' },
  ]);
});

t('uses CN endpoint when endpointRegion is cn', () => {
  const { calls } = run({ lines: ['test line'], to: 'vi' }, {
    replies: echo,
    config: { endpointRegion: 'cn' },
  });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://api.moonshot.cn/v1/chat/completions');
});

t('song context, style, customInstruction, and temperature clamping', () => {
  const { calls } = run({
    lines: ['Under the moonlight'],
    to: 'vi',
    song: { title: 'Moonlight', artist: 'Kimi', lyrics: 'Under the moonlight\nWe dance' },
  }, {
    replies: echo,
    config: { model: 'moonshot-custom', style: 'poetic', customInstruction: 'Keep metaphors vivid', temperature: 1.5 },
  });
  assert.strictEqual(calls[0].body.temperature, 1);
  const sys = calls[0].body.messages[0].content;
  assert.ok(sys.includes('STYLE: poetic.'));
  assert.ok(sys.includes('"Moonlight" by Kimi'));
  assert.ok(sys.includes('Keep metaphors vivid'));
  const user = JSON.parse(calls[0].body.messages[1].content);
  assert.strictEqual(user.song.title, 'Moonlight');

  // useSongContext: false omits song from both system and user payload
  const noCtx = run({
    lines: ['Under the moonlight'],
    to: 'vi',
    song: { title: 'Moonlight', artist: 'Kimi', lyrics: 'Under the moonlight' },
  }, {
    replies: echo,
    config: { useSongContext: false },
  });
  assert.ok(!noCtx.calls[0].body.messages[0].content.includes('Moonlight'));
  assert.strictEqual(JSON.parse(noCtx.calls[0].body.messages[1].content).song, undefined);
});

t('thinking model omits response_format and custom models work', () => {
  const thinkRun = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [makeResponse(200, {
      choices: [{
        message: { role: 'assistant', content: '```json\n{"lines":[{"i":0,"t":"xin chào thế giới","l":"en"}]}\n```' },
        finish_reason: 'stop',
      }],
    })],
    config: { model: 'my-thinking' },
  });
  assert.strictEqual(thinkRun.calls[0].body.model, 'my-thinking');
  assert.ok(!('response_format' in thinkRun.calls[0].body));
  assert.strictEqual(thinkRun.result.ok[0].text, 'xin chào thế giới');

  const customRun = run({ lines: ['hello world'], to: 'vi' }, {
    replies: echo,
    config: { model: 'my-kimi-v1' },
  });
  assert.strictEqual(customRun.calls[0].body.model, 'my-kimi-v1');
  assert.deepStrictEqual(customRun.calls[0].body.response_format, { type: 'json_object' });
});

t('items answered out of order land on their own line; extras ignored', () => {
  const { result } = run({ lines: ['a b', 'c d'], to: 'vi' }, {
    replies: [answer([{ i: 1, t: 'D' }, { i: 7, t: 'x' }, { i: 0, t: 'B' }, { i: 0, t: 'dup' }])],
  });
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['B', 'D']);
});

t('skipped and untranslated lines are retried once alone', () => {
  const { result, calls } = run({
    lines: ['one two', 'three four', 'this line was left untranslated'],
    to: 'vi',
  }, {
    replies: [
      answer([
        { i: 0, t: 'một hai', l: 'en' },
        { i: 2, t: 'this line was left untranslated', l: 'en' },
      ]),
      answer([
        { i: 1, t: 'ba bốn', l: 'en' },
        { i: 2, t: 'dòng này đã được dịch', l: 'en' },
      ]),
    ],
  });
  assert.strictEqual(calls.length, 2);
  const sentRetry = JSON.parse(calls[1].body.messages[1].content);
  assert.deepStrictEqual(sentRetry.lines, [
    { i: 1, t: 'three four' },
    { i: 2, t: 'this line was left untranslated' },
  ]);
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['một hai', 'ba bốn', 'dòng này đã được dịch']);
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
      makeResponse(401, { error: { type: 'invalid_authentication_error', message: 'Invalid Authentication' } }),
      echo,
    ],
    config: { apiKeys: ['bad-key', 'good-key'] },
  });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0].headers.authorization, 'Bearer bad-key');
  assert.strictEqual(calls[1].headers.authorization, 'Bearer good-key');
  assert.strictEqual(result.ok[0].text, '[vi] hello world');
});

t('Moonshot 400 exceeded_current_quota_error and 402 rotate to next key as quota', () => {
  const r1 = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [
      makeResponse(400, { error: { type: 'exceeded_current_quota_error', message: 'Your account is suspended, please check your plan and billing details' } }),
      echo,
    ],
    config: { apiKeys: ['empty-key', 'funded-key'] },
  });
  assert.strictEqual(r1.calls.length, 2);
  assert.strictEqual(r1.calls[1].headers.authorization, 'Bearer funded-key');
  assert.strictEqual(r1.result.ok[0].text, '[vi] hello world');

  const r2 = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [makeResponse(402, { error: { message: 'Insufficient Balance' } })],
    config: { apiKeys: ['empty-key'] },
  });
  assert.strictEqual(r2.result.kind, 'quota');
});

t('rate limit with retry-after header reports wait time; quota 429 classifies as quota', () => {
  const r1 = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [makeResponse(429, { error: { type: 'rate_limit_reached_error', message: 'Rate limit reached' } }, { 'Retry-After': '20' })],
    config: { apiKeys: ['single-key'] },
  });
  assert.strictEqual(r1.result.kind, 'rateLimited');
  assert.strictEqual(r1.result.retryAfterSec, 20);

  const r2 = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [makeResponse(429, { error: { code: 'insufficient_quota', message: 'Quota exceeded' } })],
    config: { apiKeys: ['single-key'] },
  });
  assert.strictEqual(r2.result.kind, 'quota');
});

t('missing API keys and unknown language fail cleanly without network calls', () => {
  const noKey = run({ lines: ['hello world'], to: 'vi' }, { replies: [], config: { apiKeys: [] } });
  assert.strictEqual(noKey.calls.length, 0);
  assert.strictEqual(noKey.result.kind, 'auth');

  const badLang = run({ lines: ['hello world'], to: 'xx-invalid' }, { replies: [] });
  assert.strictEqual(badLang.calls.length, 0);
  assert.strictEqual(badLang.result.ok, false);
});

t('switched-off ids run as the default; K3 takes low effort and no temperature', () => {
  const body = run({ lines: ['hi there'], to: 'vi' }, { replies: echo, config: { model: 'moonshot-v1-8k' } }).calls[0].body;
  assert.strictEqual(body.model, 'kimi-k3.2-flash');
  assert.strictEqual(body.reasoning_effort, 'low');
  assert.ok(!('temperature' in body));
});

console.log('ok ' + n + ' tests');
