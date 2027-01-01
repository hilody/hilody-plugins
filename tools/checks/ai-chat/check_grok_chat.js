// Check for src/ai-chat/grok-chat on the QuickJS-faithful chat harness.
//   node tools/checks/ai-chat/check_grok_chat.js   -> prints `ok`
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const { createChatHarness, sse } = require('../../harness/chat_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-chat', 'grok-chat');
const FIX = path.join(__dirname, '..', '..', 'fixtures', 'grok_chat');
const fx = (name) => fs.readFileSync(path.join(FIX, name), 'utf8');
const KEYS = ['xai-aaa-1111111111', 'xai-bbb-2222222222', 'xai-ccc-3333333333'];
const ALL_BODIES = [];

function harness(config, opts) {
  return createChatHarness(DIR, {
    config: Object.assign({ apiKeys: KEYS, model: 'grok-4.20-0309-non-reasoning' }, config),
    ...(opts || {}),
  });
}
function input(extra) {
  return Object.assign({
    v: 1, model: 'grok-4.20-0309-non-reasoning', boundary: 'k7f3a9c2e1',
    system: 'You are the music assistant of a player app.',
    messages: [{ role: 'user', parts: [{ type: 'text', text: 'Find jazz tracks' }] }],
    tools: [], toolChoice: 'auto', options: { maxOutputTokens: null },
  }, extra);
}
const delta = (d) => ({ choices: [{ index: 0, delta: d, finish_reason: null }] });
const content = (text) => delta({ content: text });
const finish = (reason) => ({ choices: [{ index: 0, delta: {}, finish_reason: reason }] });
const sseOk = (events) => ({ sse: sse([...events, '[DONE]']) });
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
const okRun = (h, inp, specs) => { const r = run(h, inp, specs); assert.strictEqual(r.status, 'ok', JSON.stringify(r.error)); return r; };
function errRun(h, inp, specs, code, kind, relaxed) {
  const r = run(h, inp, specs, relaxed);
  assert.strictEqual(r.status, 'scriptError');
  assert.strictEqual(r.error.message, 'ai:' + code, 'got ' + r.error.message);
  if (kind) assert.strictEqual(r.error.kind, kind);
  return r;
}
const textOf = (r) => r.emits.filter((e) => e.value.t === 'text').map((e) => e.value.d).join('');
const wellFormedStr = (s) => s.toWellFormed() === s;

// ---------------------------------------------------------------- manifest
{
  const m = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
  assert.strictEqual(m.metadata.usesAi, true);
  assert.strictEqual(m.metadata.name, 'Grok Chat');
  assert.strictEqual(m.metadata.version, 2);
  assert.strictEqual(m.metadata.author, 'hilody');
  assert.strictEqual(m.metadata.webPage, 'https://grok.com/');
  assert.strictEqual(m.script['chat.reply'], 'chat.js');
  assert.strictEqual(m.chat.keyField, 'apiKeys');
  assert.strictEqual(m.chat.idleTimeoutSec, 90);
  assert.deepStrictEqual(m.chat.models.map((x) => [x.id, x.context]), [
    ['grok-4.20-0309-non-reasoning', 1000000],
    ['grok-4.20-0309-reasoning', 1000000],
    ['grok-4.3', 1000000],
    ['grok-4.5', 500000],
    ['grok-4.6', 500000],
    ['grok-4.7', 500000],
  ]);
  for (const mod of m.chat.models) {
    assert.strictEqual(mod.tools, true);
    assert.strictEqual(mod.vision, false);
  }
  assert.deepStrictEqual(Object.keys(m.config), ['apiKeys', 'model', 'reasoningEffort', 'temperature', 'maxOutputTokens']);
  assert.strictEqual(m.config.model.custom, true);
  assert.strictEqual(m.config.model.default, 'grok-4.20-0309-non-reasoning');
  assert.ok(!('preset' in m.config) && !('baseUrl' in m.config));
}

// ------------------------------------------------ request shape per model class
{
  // grok-4.20-0309-non-reasoning: supports temperature, does NOT send reasoning_effort
  const r = okRun(
    harness({ reasoningEffort: 'high', temperature: 0.7, maxOutputTokens: 2048 }),
    input({ model: 'grok-4.20-0309-non-reasoning' }),
    [{ sse: fx('text_basic.sse') }]
  );
  assert.deepStrictEqual(r.output, { finish: 'stop', text: 'Chào bạn!', usage: { input: 14, output: 5 } });
  const q = r.requests[0];
  assert.strictEqual(q.url, 'https://api.x.ai/v1/chat/completions');
  assert.strictEqual(q.headers.authorization, 'Bearer «key#0»');
  assert.strictEqual(q.body.temperature, 0.7);
  assert.strictEqual(q.body.max_tokens, 2048);
  assert.ok(!('reasoning_effort' in q.body), 'grok-4.20 does not accept reasoning_effort');
}
{
  // grok-4.20-0309-reasoning: supports temperature, does NOT send reasoning_effort
  const r = okRun(
    harness({ reasoningEffort: 'high', temperature: 0.5 }),
    input({ model: 'grok-4.20-0309-reasoning' }),
    [{ sse: fx('text_basic.sse') }]
  );
  assert.strictEqual(r.requests[0].body.temperature, 0.5);
  assert.ok(!('reasoning_effort' in r.requests[0].body));
}
{
  // grok-4.3: supports BOTH reasoning_effort and temperature
  const r = okRun(
    harness({ reasoningEffort: 'medium', temperature: 0.4 }),
    input({ model: 'grok-4.3' }),
    [{ sse: fx('text_basic.sse') }]
  );
  assert.strictEqual(r.requests[0].body.reasoning_effort, 'medium');
  assert.strictEqual(r.requests[0].body.temperature, 0.4);
}
{
  // grok-4.7 (and 4.5, 4.6): supports reasoning_effort, omits temperature; auto sends no reasoning_effort
  const r1 = okRun(
    harness({ reasoningEffort: 'high', temperature: 0.8 }),
    input({ model: 'grok-4.7', options: { maxOutputTokens: 4096 }, tools: [SEARCH_TOOL], toolChoice: 'none' }),
    [{ sse: fx('text_basic.sse') }]
  );
  assert.strictEqual(r1.requests[0].body.reasoning_effort, 'high');
  assert.ok(!('temperature' in r1.requests[0].body), 'grok-4.5+ omits temperature');
  assert.strictEqual(r1.requests[0].body.max_tokens, 4096);
  assert.strictEqual(r1.requests[0].body.tool_choice, 'none');

  const r2 = okRun(harness({ reasoningEffort: 'auto' }), input({ model: 'grok-4.5' }), [{ sse: fx('text_basic.sse') }]);
  assert.ok(!('reasoning_effort' in r2.requests[0].body), 'auto sends nothing');
}

// ----------------------------------------- tool round trip & parallel calls
{
  const r1 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: fx('tool_call.sse') }]);
  assert.strictEqual(r1.output.finish, 'tool_calls');
  assert.deepStrictEqual(r1.output.toolCalls, [{ name: 'search_library', args: { query: 'jazz' }, providerId: 'call_gx_1' }]);
  assert.strictEqual(r1.output.provider, undefined);
  assert.ok(r1.emits.some((e) => e.value.t === 'status' && e.value.s === 'thinking'));

  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find jazz tracks' }] },
      { role: 'assistant', parts: [{ type: 'tool_call', id: 't1-r1-0', providerId: 'call_gx_1', name: 'search_library', args: { query: 'jazz' } }], provider: { v: 1, p: 'unknown', rc: 'ignored' } },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'call_gx_1', name: 'search_library', isError: false, content: [{ type: 'text', text: '[]' }] }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const am = r2.requests[0].body.messages.find((m) => m.role === 'assistant');
  assert.strictEqual(am.tool_calls[0].id, 'call_gx_1');
  const tm = r2.requests[0].body.messages.find((m) => m.role === 'tool');
  assert.strictEqual(tm.tool_call_id, 'call_gx_1');
  assert.ok(!('reasoning_content' in am));
}
{
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: fx('parallel_calls.sse') }]);
  assert.strictEqual(r.output.finish, 'tool_calls');
  assert.strictEqual(r.output.toolCalls.length, 2);
}

// --------------------------------- split SSE chunks & split UTF-8 bytes
{
  const dec = new StringDecoder('utf8');
  const raw = Buffer.from(fx('text_basic.sse'), 'utf8');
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
  }), [{ sse: fx('text_basic.sse') }]);
  const u = r.requests[0].body.messages[1].content;
  assert.ok(u.includes('<data-k7f3a9c2e1 source="queue">'));
  assert.ok(u.includes('<\\/data-k7f3a9c2e1>'));
  assert.ok(!u.includes('BBBB'));
}

// -------------------------------------------------------- blocked models
for (const bad of ['grok-live-search', 'grok-web-search', 'sonar', 'grok-4.7:online', 'compound', 'foo-search-preview', 'deep-research']) {
  const r = errRun(harness({}), input({ model: bad }), [], 'model_not_found', 'invalidResponse');
  assert.strictEqual(r.requests.length, 0);
}

// --------------------------------------------------------- finish table
{
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [sseOk([
    delta({ content: 'cut', tool_calls: [{ index: 0, id: 'c1', function: { name: 'search_library', arguments: '{"query":"a"}' } }] }),
    finish('length'),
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

// ------------------------------------------ HTTP 400 bad key ROTATES!
{
  // xAI returns HTTP 400 with "Incorrect API key provided" -> classified as `key` and rotates to next key!
  const r = okRun(harness({}), input(), [
    { status: 400, body: fx('error_400_key.json') },
    { sse: fx('text_basic.sse') },
  ]);
  assert.strictEqual(r.requests.length, 2);
  assert.strictEqual(r.requests[0].headers.authorization, 'Bearer «key#0»');
  assert.strictEqual(r.requests[1].headers.authorization, 'Bearer «key#1»');
}
{
  // All keys fail with 400 bad key, 429 rate_limit, 402 quota -> rate_limit wins
  const r = errRun(harness({}), input(), [
    { status: 400, body: fx('error_400_key.json') },
    { status: 402, body: '{"error":"no credits"}' },
    { status: 429, headers: { 'retry-after': '23' }, body: '{"error":"rate limit"}' },
  ], 'rate_limit', 'rateLimited');
  assert.strictEqual(r.error.retryAfterSec, 23);
  assert.strictEqual(r.requests.length, 3);
}
{
  // Regular 400 bad_request does NOT rotate
  const cases = [
    [{ status: 400, body: '{"error":"invalid parameter"}' }, 'bad_request', 'invalidResponse'],
    [{ status: 400, body: '{"error":"maximum context length exceeded"}' }, 'context_length', 'invalidResponse'],
    [{ status: 403, body: '{}' }, 'key', 'auth'],
    [{ status: 404, body: '{}' }, 'model_not_found', 'invalidResponse'],
    [{ status: 413, body: '{}' }, 'too_large', 'invalidResponse'],
    [{ status: 500, body: '{}' }, 'server', 'server'],
  ];
  for (const [spec, code, kind] of cases) {
    const r = errRun(harness({}), input(), [spec], code, kind);
    assert.strictEqual(r.requests.length, 1);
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

console.log('ok');
