// Offline tests of src/ai-translate/claude-translate/: `node tools/checks/translate/check_claude_translate.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { loadPlugin, makeResponse } = require('../../harness/translate_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-translate', 'claude-translate');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));

/** An Anthropic Claude 200 answer returning JSON */
const answer = (items, extra = {}) => makeResponse(200, {
  content: [{ type: 'text', text: JSON.stringify({ lines: items }) }],
  stop_reason: 'end_turn',
  ...extra,
});

/** Echo translator */
const echo = (req) => {
  const parsed = JSON.parse(req.body.messages[0].content);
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
  const plugin = loadPlugin(DIR, { fetch, config: { apiKeys: 'k1', ...config } });
  return { result: plugin.execute(input), calls, plugin };
}

let n = 0;
const t = (name, f) => { try { f(); n++; } catch (e) { console.error('FAIL', name); throw e; } };

t('manifest integrity and default options', () => {
  assert.strictEqual(manifest.metadata.usesAi, true);
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.script['translate.lines'], 'translate.js');
  assert.ok(manifest.config.model.options.some((o) => o.value === manifest.config.model.default));
});

t('one item per line, blanks and symbols kept and not sent', () => {
  const { result, calls } = run({ lines: ['Hello there', '', '♪ ♪', 'Goodbye'], to: 'vi' }, { replies: echo });
  assert.strictEqual(calls.length, 1);
  const sent = JSON.parse(calls[0].body.messages[0].content);
  assert.deepStrictEqual(sent.lines, [{ i: 0, t: 'Hello there' }, { i: 3, t: 'Goodbye' }]);
  assert.deepStrictEqual(result.ok, [
    { text: '[vi] Hello there', detected: 'en' },
    { text: '' },
    { text: '♪ ♪' },
    { text: '[vi] Goodbye', detected: 'en' },
  ]);
});

t('items answered out of order land on their own line; extras ignored', () => {
  const { result } = run({ lines: ['a b', 'c d'], to: 'vi' }, {
    replies: [answer([{ i: 1, t: 'D' }, { i: 7, t: 'x' }, { i: 0, t: 'B' }, { i: 0, t: 'dup' }])],
  });
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['B', 'D']);
});

t('skipped line is asked again alone, then filled', () => {
  const { result, calls } = run({ lines: ['one two', 'three four'], to: 'vi' }, {
    replies: [answer([{ i: 0, t: 'một hai' }]), answer([{ i: 1, t: 'ba bốn' }])],
  });
  assert.strictEqual(calls.length, 2);
  const sentRetry = JSON.parse(calls[1].body.messages[0].content);
  assert.deepStrictEqual(sentRetry.lines, [{ i: 1, t: 'three four' }]);
  assert.deepStrictEqual(result.ok.map((x) => x.text), ['một hai', 'ba bốn']);
});

t('token limit reached reports length error', () => {
  const { result } = run({ lines: ['one two'], to: 'vi' }, {
    replies: [makeResponse(200, { content: [{ type: 'text', text: '...' }], stop_reason: 'max_tokens' })],
  });
  assert.strictEqual(result.kind, 'invalidResponse');
  assert.match(result.error, /token limit/i);
});

t('Claude 400 credit balance reports quota', () => {
  const { result } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [makeResponse(400, { error: { message: 'Your credit balance is too low key=secret' } })],
  });
  assert.strictEqual(result.kind, 'quota');
  assert.doesNotMatch(result.error, /secret/);
});

t('Claude 400 credit balance rotates keys', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    config: { apiKeys: 'empty, funded' },
    replies: [makeResponse(400, { error: { message: 'Your credit balance is too low' } }), echo],
  });
  assert.deepStrictEqual(calls.map(c => c.headers['x-api-key']), ['empty', 'funded']);
  assert.strictEqual(result.ok[0].text, '[vi] hello world');
});

t('auth error rotates through keys until success', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [
      makeResponse(401, { error: { message: 'Invalid x-api-key' } }),
      echo,
    ],
    config: { apiKeys: 'bad-key, good-key' },
  });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0].headers['x-api-key'], 'bad-key');
  assert.strictEqual(calls[1].headers['x-api-key'], 'good-key');
  assert.strictEqual(result.ok[0].text, '[vi] hello world');
});

t('rate limit with retry-after header reports wait time', () => {
  const { result } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [makeResponse(429, { error: { message: 'Rate limit exceeded' } }, { 'Retry-After': '30' })],
    config: { apiKeys: 'single-key' },
  });
  assert.strictEqual(result.kind, 'rateLimited');
  assert.strictEqual(result.retryAfterSec, 30);
});

t('a rate limit is shown over an earlier overload', () => {
  const { result } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [makeResponse(529, { error: { message: 'overloaded' } }), makeResponse(429, { error: { message: 'slow down' } })],
    config: { apiKeys: 'k1, k2' },
  });
  assert.strictEqual(result.kind, 'rateLimited');
});

t('overloaded 529 rotates to next key', () => {
  const { result, calls } = run({ lines: ['hello world'], to: 'vi' }, {
    replies: [
      makeResponse(529, { error: { message: 'Anthropic API is temporarily overloaded' } }),
      echo,
    ],
    config: { apiKeys: 'k1, k2' },
  });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(result.ok[0].text, '[vi] hello world');
});

{
  const m = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'src', 'ai-translate/claude-translate', 'plugin.json'), 'utf8'));
  assert.strictEqual(m.metadata.webPage, 'https://claude.ai/');
}

t('new models run without temperature; retired Claude 3 ids fall back', () => {
  const body = (model) => run({ lines: ['hi there'], to: 'vi' }, { replies: echo, config: { model } }).calls[0].body;
  assert.strictEqual(body('claude-opus-5-6').model, 'claude-opus-5-6');
  assert.ok(!('temperature' in body('claude-sonnet-5-6')));
  assert.strictEqual(body('claude-3-7-sonnet-latest').model, 'claude-opus-5-5');
});

t('no credit (402 or 400) moves to the next key', () => {
  for (const [status, message] of [[402, 'billing'], [400, 'Your credit balance is too low']]) {
    const { result, calls } = run({ lines: ['hi there'], to: 'vi' }, {
      replies: [makeResponse(status, { error: { message } }), echo],
      config: { apiKeys: 'a, b' },
    });
    assert.strictEqual(calls.length, 2);
    assert.ok(result.ok);
  }
});

t('models that always think: low effort, no temperature', () => {
  const body = (model) => run({ lines: ['hi there'], to: 'vi' }, { replies: echo, config: { model } }).calls[0].body;
  for (const model of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5']) {
    assert.deepStrictEqual(body(model).output_config, { effort: 'low' }, model);
    assert.ok(!('temperature' in body(model)), model);
  }
  assert.ok(!('output_config' in body('claude-haiku-4-5')));
});

t('a plain 400 does not try the next key', () => {
  const { result, calls } = run({ lines: ['hi there'], to: 'vi' }, {
    replies: [makeResponse(400, { error: { message: 'bad field' } }), echo],
    config: { apiKeys: 'a, b' },
  });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(result.kind, 'invalidResponse');
});

console.log('ok ' + n + ' tests');
