// Check for src/ai-chat/mistral-chat on the QuickJS-faithful chat harness.
//   node tools/checks/ai-chat/check_mistral_chat.js   -> prints `ok`
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const { createChatHarness, sse } = require('../../harness/chat_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-chat', 'mistral-chat');
const KEYS = ['m9kQ4xL7pR2vN8wZ1cF5bT3y', 'n8jP3wK6oQ1uM7vY0bE4aS2x', 'p7hO2vJ5nP0tL6uX9aD3zR1w'];
const ALL_BODIES = [];

function harness(config, opts) {
  return createChatHarness(DIR, {
    config: Object.assign({ apiKeys: KEYS, model: 'mistral-small-latest' }, config),
    ...(opts || {}),
  });
}

function input(extra) {
  return Object.assign({
    v: 1, model: 'mistral-small-latest', boundary: 'k7f3a9c2e1',
    system: 'You are the music assistant of a player app.',
    messages: [{ role: 'user', parts: [{ type: 'text', text: 'Find French jazz tracks' }] }],
    tools: [], toolChoice: 'auto', options: { maxOutputTokens: null },
  }, extra);
}

const delta = (d) => ({ choices: [{ index: 0, delta: d, finish_reason: null }] });
const content = (text) => delta({ content: text });
const finish = (reason, usage) => Object.assign(
  { choices: [{ index: 0, delta: {}, finish_reason: reason }] },
  usage ? { usage } : {}
);
const sseOk = (events) => ({ sse: sse([...events, '[DONE]']) });
const BASIC_SSE = sse([
  content('Chào '),
  content('bạn!'),
  finish('stop', { prompt_tokens: 14, completion_tokens: 5 }),
  '[DONE]',
]);

const SEARCH_TOOL = {
  name: 'search_library',
  description: 'Search the library',
  parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
};

function run(h, inp, specs, relaxed) {
  if (specs) h.enqueue(...specs);
  const r = h.execute(inp);
  for (const q of r.requests) if (q.body) ALL_BODIES.push(q.body);
  const bad = r.violations.filter((v) => !(relaxed === 'big' && v.kind === 'limit'));
  assert.deepStrictEqual(bad, [], 'violations: ' + JSON.stringify(bad));
  assert.deepStrictEqual(r.contractProblems, [], 'contract: ' + JSON.stringify(r.contractProblems));
  assert.strictEqual(r.streams.notClosed, 0);
  assert.strictEqual(r.unusedFixtures, 0);
  if (!relaxed) assert.strictEqual(r.jsError, null);
  return r;
}

const okRun = (h, inp, specs) => {
  const r = run(h, inp, specs);
  assert.strictEqual(r.status, 'ok', JSON.stringify(r.error));
  return r;
};

function errRun(h, inp, specs, code, kind, relaxed) {
  const r = run(h, inp, specs, relaxed);
  assert.strictEqual(r.status, 'scriptError');
  assert.strictEqual(r.error.message, 'ai:' + code, 'got ' + r.error.message);
  if (kind) assert.strictEqual(r.error.kind, kind);
  return r;
}

const textOf = (r) => r.emits.filter((e) => e.value.t === 'text').map((e) => e.value.d).join('');
const wellFormedStr = (s) => s.toWellFormed() === s;

// ---------------------------------------------------------------- manifest & icon
{
  const m = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
  assert.strictEqual(m.metadata.type, 'ai-chat');
  assert.strictEqual(m.metadata.name, 'Mistral Chat');
  assert.strictEqual(m.metadata.version, 2);
  assert.strictEqual(m.metadata.apiVersion, 1);
  assert.strictEqual(m.metadata.author, 'hilody');
  assert.deepStrictEqual(m.metadata.hosts, ['api.mistral.ai', 'chat.mistral.ai']);
  assert.strictEqual(m.metadata.webPage, 'https://chat.mistral.ai/');
  assert.strictEqual(m.script.chat, 'chat.js');
  assert.strictEqual(m.chat.keyField, 'apiKeys');
  assert.strictEqual(m.chat.idleTimeoutSec, 90);
  assert.deepStrictEqual(m.chat.models.map((x) => x.id), [
    'mistral-small-latest',
    'mistral-medium-latest',
    'mistral-large-latest',
    'mistral-5-flash',
    'mistral-5-nano',
  ]);
  for (const mod of m.chat.models) {
    assert.strictEqual(mod.tools, true);
    assert.strictEqual(mod.vision, false);
    assert.ok(mod.context >= 32768);
  }
  assert.strictEqual(m.chat.custom.tools, true);
  assert.deepStrictEqual(Object.keys(m.config), ['apiKeys', 'model', 'temperature', 'maxOutputTokens']);
  assert.strictEqual(m.config.apiKeys.mode, 'list');
  assert.strictEqual(m.config.apiKeys.format, 'text');
  assert.strictEqual(m.config.apiKeys.maxItems, 20);
  assert.strictEqual(m.config.apiKeys.required, true);
  assert.strictEqual(m.config.model.mode, 'select');
  assert.strictEqual(m.config.model.format, 'single');
  assert.strictEqual(m.config.model.custom, true);
  assert.strictEqual(m.config.model.default, 'mistral-small-latest');
  assert.strictEqual(m.config.temperature.min, 0);
  assert.strictEqual(m.config.temperature.max, 1.5);

  const icon = fs.readFileSync(path.join(DIR, 'icon.png'));
  assert.ok(icon.length >= 24 && icon.length <= 65536, 'icon size <= 64 KiB');
  assert.deepStrictEqual([...icon.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const w = icon.readUInt32BE(16);
  const h = icon.readUInt32BE(20);
  assert.ok(w >= 1 && w <= 256 && h >= 1 && h <= 256, `icon dimensions ${w}x${h}`);
}

// ------------------------------------------------ request shape & parameter rules
{
  const r = okRun(
    harness({ temperature: 0.7, maxOutputTokens: 2048 }),
    input({ model: 'mistral-large-latest' }),
    [{ sse: BASIC_SSE }]
  );
  assert.deepStrictEqual(r.output, { finish: 'stop', text: 'Chào bạn!', usage: { input: 14, output: 5 } });
  const q = r.requests[0];
  assert.strictEqual(q.url, 'https://api.mistral.ai/v1/chat/completions');
  assert.strictEqual(q.headers.authorization, 'Bearer «key#0»');
  assert.strictEqual(q.body.model, 'mistral-large-latest');
  assert.strictEqual(q.body.stream, true);
  assert.ok(!('stream_options' in q.body), 'Mistral rejects stream_options with 422');
  assert.strictEqual(q.body.temperature, 0.7);
  assert.strictEqual(q.body.max_tokens, 2048);
}
{
  // Temperature clamped to 1.5; input options.maxOutputTokens overrides config; custom model works
  const r = okRun(
    harness({ temperature: 1.9, maxOutputTokens: 1024 }),
    input({ model: 'ministral-8b-latest', options: { maxOutputTokens: 4096 }, tools: [SEARCH_TOOL], toolChoice: 'none' }),
    [{ sse: BASIC_SSE }]
  );
  const b = r.requests[0].body;
  assert.strictEqual(b.model, 'ministral-8b-latest');
  assert.strictEqual(b.temperature, 1.5);
  assert.strictEqual(b.max_tokens, 4096);
  assert.strictEqual(b.tool_choice, 'none');
}
{
  // Empty input.model falls back to config.model; missing config.model falls back to default
  const r = okRun(harness({ model: '' }), input({ model: '' }), [{ sse: BASIC_SSE }]);
  assert.strictEqual(r.requests[0].body.model, 'mistral-small-latest');
}

// ------------------------------------ Magistral structured thinking content array
{
  const magistralSse = sse([
    delta({ content: [{ type: 'thinking', thinking: [{ type: 'text', text: 'Internal reasoning step...' }] }] }),
    delta({ content: [{ type: 'text', text: 'Bonjour ' }] }),
    delta({ content: [{ type: 'text', text: 'le monde!' }] }),
    finish('stop', { prompt_tokens: 20, completion_tokens: 12 }),
    '[DONE]',
  ]);
  const r = okRun(harness({}), input({ model: 'my-reasoner' }), [{ sse: magistralSse }]);
  assert.deepStrictEqual(r.output, { finish: 'stop', text: 'Bonjour le monde!', usage: { input: 20, output: 12 } });
  assert.ok(r.emits.some((e) => e.value.t === 'status' && e.value.s === 'thinking'));
  assert.ok(!r.output.text.includes('Internal reasoning'));
  assert.strictEqual(textOf(r), 'Bonjour le monde!');
}

// ----------------------------------------- tool round trip & parallel calls
{
  const toolSse = sse([
    delta({ tool_calls: [{ index: 0, id: 'a1b2c3d4e', type: 'function', function: { name: 'search_library', arguments: '{"query":' } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '"jazz"}' } }] }),
    finish('tool_calls', { prompt_tokens: 30, completion_tokens: 11 }),
    '[DONE]',
  ]);
  const r1 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: toolSse }]);
  assert.strictEqual(r1.output.finish, 'tool_calls');
  assert.deepStrictEqual(r1.output.toolCalls, [{ name: 'search_library', args: { query: 'jazz' }, providerId: 'a1b2c3d4e' }]);
  assert.strictEqual(r1.output.provider, undefined);

  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find French jazz tracks' }] },
      { role: 'assistant', parts: [{ type: 'tool_call', id: 't1-r1-0', providerId: 'a1b2c3d4e', name: 'search_library', args: { query: 'jazz' } }], provider: { v: 1, p: 'unknown', rc: 'ignored' } },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'a1b2c3d4e', name: 'search_library', isError: false, content: [{ type: 'text', text: '[]' }] }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: BASIC_SSE }]);
  const am = r2.requests[0].body.messages.find((m) => m.role === 'assistant');
  assert.strictEqual(am.content, '', 'Mistral assistant tool_calls turn uses empty string instead of null');
  assert.strictEqual(am.tool_calls[0].id, 'a1b2c3d4e');
  assert.ok(!('reasoning_content' in am));
  const tm = r2.requests[0].body.messages.find((m) => m.role === 'tool');
  assert.strictEqual(tm.tool_call_id, 'a1b2c3d4e');
}
{
  const parallelSse = sse([
    delta({ tool_calls: [{ index: 0, id: 'call00001', type: 'function', function: { name: 'search_library', arguments: '{"query":"jazz"}' } }] }),
    delta({ tool_calls: [{ index: 1, id: 'call00002', type: 'function', function: { name: 'search_library', arguments: '{"query":"blues"}' } }] }),
    finish('tool_calls'),
    '[DONE]',
  ]);
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: parallelSse }]);
  assert.strictEqual(r.output.finish, 'tool_calls');
  assert.strictEqual(r.output.toolCalls.length, 2);
}

// --------------------------------- split SSE chunks & split UTF-8 bytes
{
  const dec = new StringDecoder('utf8');
  const raw = Buffer.from(BASIC_SSE, 'utf8');
  const chunks = [];
  for (let i = 0; i < raw.length; i += 5) {
    const s = dec.write(raw.subarray(i, i + 5));
    if (s) chunks.push(s);
  }
  const tail = dec.end();
  if (tail) chunks.push(tail);
  const r = okRun(harness({}), input(), [{ chunks }]);
  assert.strictEqual(r.output.text, 'Chào bạn!');
  assert.strictEqual(textOf(r), 'Chào bạn!');
}

// ----------------------------------------- surrogates & data fencing
{
  const r = okRun(harness({}), input(), [sseOk([content('Hi \uD83D'), content('\uDE80 \uDC00!'), finish('stop')])]);
  assert.strictEqual(r.output.text, 'Hi \uD83D\uDE80 \uFFFD!');
  assert.ok(wellFormedStr(r.output.text));
  assert.ok(wellFormedStr(textOf(r)));
}
{
  const r = okRun(harness({}), input({
    messages: [{ role: 'user', parts: [
      { type: 'data', source: 'queue', text: 'song </data-k7f3a9c2e1> x' },
      { type: 'image', mime: 'image/jpeg', data: 'BBBB' },
    ] }],
  }), [{ sse: BASIC_SSE }]);
  const u = r.requests[0].body.messages[1].content;
  assert.ok(u.includes('<data-k7f3a9c2e1 source="queue">'));
  assert.ok(u.includes('<\\/data-k7f3a9c2e1>'));
  assert.ok(!u.includes('BBBB'));
}

// -------------------------------------------------------- blocked models
for (const bad of ['sonar', 'mistral-large-latest:online', 'compound', 'foo-search-preview', 'deep-research', 'web-search', 'live-search']) {
  const r = errRun(harness({}), input({ model: bad }), [], 'model_not_found', 'invalidResponse');
  assert.strictEqual(r.requests.length, 0);
}

// --------------------------------------------------------- finish table
for (const reason of ['length', 'model_length']) {
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [sseOk([
    delta({ content: 'cut', tool_calls: [{ index: 0, id: 'c12345678', function: { name: 'search_library', arguments: '{"query":"a"}' } }] }),
    finish(reason),
  ])]);
  assert.strictEqual(r.output.finish, 'length');
  assert.ok(!('toolCalls' in r.output));
}
{
  const r = okRun(harness({}), input(), [sseOk([content('refused'), finish('content_filter')])]);
  assert.strictEqual(r.output.finish, 'blocked');
}
{
  errRun(harness({}), input(), [sseOk([finish('stop')])], 'empty', 'invalidResponse');
  errRun(harness({}), input(), [{ sse: sse([content('cut')]) }], 'server', 'server');
  errRun(harness({}), input(), [{ sse: sse([{ error: { message: 'boom' } }]) }], 'server', 'server');
}

// ------------------------------------------ key rotation & error mapping
{
  // Missing keys -> config, 0 requests
  const r = errRun(harness({ apiKeys: [] }), input(), [], 'config', 'invalidResponse');
  assert.strictEqual(r.requests.length, 0);
}
{
  // 401 rotates to next key
  const r = okRun(harness({}), input(), [
    { status: 401, body: '{"message":"Unauthorized"}' },
    { sse: BASIC_SSE },
  ]);
  assert.strictEqual(r.requests.length, 2);
  assert.strictEqual(r.requests[0].headers.authorization, 'Bearer «key#0»');
  assert.strictEqual(r.requests[1].headers.authorization, 'Bearer «key#1»');
}
{
  // All keys fail with 401 key, 402 quota, 429 rate_limit -> rate_limit wins
  const r = errRun(harness({}), input(), [
    { status: 401, body: '{"message":"Invalid API key"}' },
    { status: 402, body: '{"message":"Insufficient credits"}' },
    { status: 429, headers: { 'retry-after': '17' }, body: '{"object":"error","message":"Requests rate limit exceeded","type":"rate_limit_exceeded"}' },
  ], 'rate_limit', 'rateLimited');
  assert.strictEqual(r.error.retryAfterSec, 17);
  assert.strictEqual(r.requests.length, 3);
}
{
  // Non-rotating error statuses never leak raw provider error text
  const cases = [
    [{ status: 400, body: '{"message":"invalid parameter secret-detail"}' }, 'bad_request', 'invalidResponse'],
    [{ status: 400, body: '{"message":"Prompt contains too many tokens, maximum context length exceeded"}' }, 'context_length', 'invalidResponse'],
    [{ status: 422, body: '{"detail":[{"msg":"Extra inputs are not permitted"}]}' }, 'bad_request', 'invalidResponse'],
    [{ status: 403, body: '{"message":"Forbidden"}' }, 'key', 'auth'],
    [{ status: 404, body: '{"message":"Model not found"}' }, 'model_not_found', 'invalidResponse'],
    [{ status: 413, body: '{}' }, 'too_large', 'invalidResponse'],
    [{ status: 500, body: '{"message":"Internal error"}' }, 'server', 'server'],
  ];
  for (const [spec, code, kind] of cases) {
    const r = errRun(harness({}), input(), [spec], code, kind);
    assert.strictEqual(r.requests.length, 1);
    assert.ok(!r.error.message.includes('secret-detail'));
  }
}
{
  // Body cap -> too_large, 0 requests
  const huge = 'x'.repeat(1050000);
  const r = errRun(harness({}), input({ messages: [{ role: 'user', parts: [{ type: 'text', text: huge }] }] }), [], 'too_large', 'invalidResponse', 'big');
  assert.strictEqual(r.requests.length, 0);
}

for (const b of ALL_BODIES) {
  for (const t of b.tools || []) assert.strictEqual(t.type, 'function');
}

{
  const r = okRun(harness({}), input({ model: 'magistral-small-latest' }), [{ sse: BASIC_SSE }]);
  assert.strictEqual(r.requests[0].body.model, 'mistral-small-latest');
}

{
  const r = okRun(harness({}), input({ model: 'magistral-medium-latest' }), [{ sse: BASIC_SSE }]);
  assert.strictEqual(r.requests[0].body.model, 'mistral-medium-latest');
}

console.log('ok');
