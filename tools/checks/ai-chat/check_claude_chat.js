// Check for src/ai-chat/claude-chat (Anthropic Messages API 2026-10-21) on the chat harness.
//   node tools/checks/ai-chat/check_claude_chat.js   -> prints `ok`
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const { createChatHarness, sse } = require('../../harness/chat_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-chat', 'claude-chat');
const FIX = path.join(__dirname, '..', '..', 'fixtures', 'claude_chat');
const fx = (name) => fs.readFileSync(path.join(FIX, name), 'utf8');
const KEYS = ['sk-aaa-ant111111111', 'sk-bbb-ant222222222', 'sk-ccc-ant333333333'];
const ALL_BODIES = [];

function harness(config, opts) {
  return createChatHarness(DIR, {
    authHeader: 'x-api-key',
    config: Object.assign({ apiKeys: KEYS, model: 'claude-opus-5-5' }, config),
    ...(opts || {}),
  });
}
function input(extra) {
  return Object.assign({
    v: 1, model: 'claude-opus-5-5', boundary: 'k7f3a9c2e1',
    system: 'You are the music assistant of a player app.',
    messages: [{ role: 'user', parts: [{ type: 'text', text: 'Find lofi tracks' }] }],
    tools: [], toolChoice: 'auto', options: { maxOutputTokens: null },
  }, extra);
}
const SEARCH_TOOL = {
  name: 'search_library',
  description: 'Search the library',
  parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
};
const QUEUE_TOOL = {
  name: 'get_queue',
  description: 'Read current queue',
  parameters: { type: 'object', properties: {} },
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
  assert.strictEqual(m.metadata.name, 'Claude Chat');
  assert.strictEqual(m.metadata.version, 2);
  assert.strictEqual(m.metadata.author, 'hilody');
  assert.strictEqual(m.metadata.webPage, 'https://claude.ai/');
  assert.strictEqual(m.script['chat.reply'], 'chat.js');
  assert.strictEqual(m.chat.keyField, 'apiKeys');
  assert.strictEqual(m.chat.idleTimeoutSec, 90);
  const expectedModels = [
    ['claude-opus-5-6', 1000000],
    ['claude-opus-5-5', 1000000],
    ['claude-fable-5-2', 1000000],
    ['claude-sonnet-5-6', 1000000],
    ['claude-sonnet-5-5', 1000000],
    ['claude-haiku-5-5', 1000000],
    ['claude-fable-5-1', 1000000],
    ['claude-fable-5', 1000000],
    ['claude-opus-5', 1000000],
    ['claude-opus-4-8', 1000000],
    ['claude-opus-4-7', 1000000],
    ['claude-opus-4-6', 1000000],
    ['claude-sonnet-5', 1000000],
    ['claude-sonnet-4-6', 1000000],
    ['claude-haiku-4-5', 200000],
  ];
  assert.deepStrictEqual(m.chat.models.map((x) => [x.id, x.context]), expectedModels);
  for (const mod of m.chat.models) {
    assert.strictEqual(mod.tools, true);
    assert.strictEqual(mod.vision, false);
  }
  assert.deepStrictEqual(Object.keys(m.config), ['apiKeys', 'model', 'effort', 'maxOutputTokens']);
  assert.ok(!('temperature' in m.config), 'no temperature setting on 2026-10-21');
  assert.strictEqual(m.config.maxOutputTokens.max, 64000);
  assert.strictEqual(m.config.model.default, 'claude-opus-5-5');
}

// ------------------------------------------------ request shape per model class
{
  // claude-opus-5-5 (thinking model): adaptive thinking + beta header + effort + tools + cache_control on last tool
  const r = okRun(
    harness({ effort: 'high' }),
    input({ model: 'claude-opus-5-5', tools: [SEARCH_TOOL, QUEUE_TOOL], toolChoice: 'auto' }),
    [{ sse: fx('text_basic.sse') }]
  );
  // usage input = 100 + 20 + 30 = 150, output = 12
  assert.deepStrictEqual(r.output, { finish: 'stop', text: 'Xin chào!', usage: { input: 150, output: 12 } });
  const q = r.requests[0];
  assert.strictEqual(q.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(q.headers['x-api-key'], '«key#0»');
  assert.strictEqual(q.headers['anthropic-version'], '2026-10-21');
  assert.strictEqual(q.headers['anthropic-beta'], 'thinking-binding-controls-2026-08-01');
  assert.strictEqual(q.body.max_tokens, 64000);
  assert.strictEqual(q.body.stream, true);
  assert.strictEqual(q.body.system, 'You are the music assistant of a player app.');
  assert.deepStrictEqual(q.body.thinking, { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
  assert.deepStrictEqual(q.body.output_config, { effort: 'high' });
  assert.deepStrictEqual(q.body.tool_choice, { type: 'auto' });
  assert.strictEqual(q.body.tools.length, 2);
  assert.strictEqual(q.body.tools[0].eager_input_streaming, true);
  assert.ok(!('cache_control' in q.body.tools[0]));
  assert.deepStrictEqual(q.body.tools[1].cache_control, { type: 'ephemeral' });
  assert.ok(!('temperature' in q.body) && !('top_p' in q.body) && !('top_k' in q.body));
}
{
  // effort=auto omits output_config; toolChoice=none sends {type:'none'}; no tools omits tool_choice
  const r1 = okRun(harness({ effort: 'auto', maxOutputTokens: 8192 }), input({ tools: [SEARCH_TOOL], toolChoice: 'none' }), [{ sse: fx('text_basic.sse') }]);
  assert.ok(!('output_config' in r1.requests[0].body));
  assert.deepStrictEqual(r1.requests[0].body.tool_choice, { type: 'none' });
  assert.strictEqual(r1.requests[0].body.max_tokens, 8192);

  const r2 = okRun(harness({}), input({ tools: [], options: { maxOutputTokens: 4096 } }), [{ sse: fx('text_basic.sse') }]);
  assert.ok(!('tools' in r2.requests[0].body) && !('tool_choice' in r2.requests[0].body));
  assert.strictEqual(r2.requests[0].body.max_tokens, 4096);
}
{
  // Excluded models (haiku-4-5, claude-3-7-sonnet, claude-opus-4-1): NO thinking, NO beta header, NO effort, NO thinking replay
  for (const excluded of ['claude-haiku-4-5', 'claude-3-7-sonnet', 'claude-opus-4-1', 'claude-sonnet-4-0']) {
    const r = okRun(
      harness({ effort: 'high' }),
      input({
        model: excluded,
        messages: [
          { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
          { role: 'assistant', parts: [{ type: 'text', text: 'hello' }], provider: { v: 1, seq: [{ t: 'th', thinking: 'x', signature: 's' }, { t: 'tx' }] } },
          { role: 'user', parts: [{ type: 'text', text: 'more' }] },
        ],
      }),
      [{ sse: fx('text_basic.sse') }]
    );
    const q = r.requests[0];
    assert.ok(!('anthropic-beta' in q.headers), excluded + ' has no beta header');
    assert.ok(!('thinking' in q.body), excluded + ' has no thinking');
    assert.ok(!('output_config' in q.body), excluded + ' has no output_config');
    assert.deepStrictEqual(q.body.messages[1].content, [{ type: 'text', text: 'hello' }], 'no thinking block replayed');
  }
}

// ---------- thinking + redacted_thinking + parallel tool calls + blob replay
{
  const r1 = okRun(harness({}), input({ tools: [SEARCH_TOOL, QUEUE_TOOL] }), [{ sse: fx('thinking_parallel_tools.sse') }]);
  assert.strictEqual(r1.output.finish, 'tool_calls');
  assert.strictEqual(r1.output.text, 'Searching now.');
  assert.deepStrictEqual(r1.output.toolCalls, [
    { name: 'search_library', args: { query: 'lofi' }, providerId: 'toolu_abc_1' },
    { name: 'get_queue', args: {}, providerId: 'toolu_abc_2' },
  ]);
  assert.ok(r1.output.provider && r1.output.provider.v === 1);
  assert.ok(r1.emits.some((e) => e.value.t === 'status' && e.value.s === 'thinking'));

  // Round 2: exact block order replayed; all tool_results in ONE user message before any text; raw string arg becomes {}
  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find lofi tracks' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Searching now.' },
          { type: 'tool_call', id: 't1-r1-0', providerId: 'toolu_abc_1', name: 'search_library', args: { query: 'lofi' } },
          { type: 'tool_call', id: 't1-r1-1', providerId: 'toolu_abc_2', name: 'get_queue', args: '{raw-string-from-history' },
        ],
        provider: r1.output.provider,
      },
      {
        role: 'tool',
        parts: [
          { type: 'tool_result', id: 't1-r1-0', providerId: 'toolu_abc_1', name: 'search_library', isError: false, content: [{ type: 'text', text: '[]' }] },
          { type: 'tool_result', id: 't1-r1-1', providerId: 'toolu_abc_2', name: 'get_queue', isError: true, content: [{ type: 'text', text: 'bad args' }] },
        ],
      },
      { role: 'user', parts: [{ type: 'text', text: 'Also check recent.' }] },
    ],
    tools: [SEARCH_TOOL, QUEUE_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);

  const msgs = r2.requests[0].body.messages;
  assert.strictEqual(msgs.length, 3);
  assert.deepStrictEqual(msgs[1].content.map((b) => b.type), ['thinking', 'redacted_thinking', 'text', 'tool_use', 'tool_use']);
  assert.strictEqual(msgs[1].content[0].signature, 'sig_part1_part2');
  assert.strictEqual(msgs[1].content[1].data, 'redacted_xyz_999');
  assert.deepStrictEqual(msgs[1].content[4].input, {}, 'raw string args become {} in history');
  // User turn merges tool_results FIRST, then text
  assert.strictEqual(msgs[2].role, 'user');
  assert.deepStrictEqual(msgs[2].content.map((b) => b.type), ['tool_result', 'tool_result', 'text']);
  assert.strictEqual(msgs[2].content[1].is_error, true);
  const ids = ['toolu_abc_1', 'toolu_abc_2'];
  assert.deepStrictEqual(msgs[1].content.slice(3).map((b) => b.id), ids);
  assert.deepStrictEqual(msgs[2].content.slice(0, 2).map((b) => b.tool_use_id), ids);

  // Blob mismatch: NO thinking blocks replayed (all or nothing)
  const r3 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      { role: 'assistant', parts: [{ type: 'text', text: 'Searching now.' }], provider: r1.output.provider },
      { role: 'user', parts: [{ type: 'text', text: 'next' }] },
    ],
  }), [{ sse: fx('text_basic.sse') }]);
  assert.deepStrictEqual(r3.requests[0].body.messages[1].content, [{ type: 'text', text: 'Searching now.' }]);
}

// --------------------- tool_use.id sanitization & role alternation rules
{
  const r = okRun(harness({}), input({
    messages: [
      { role: 'assistant', parts: [{ type: 'text', text: 'leading assistant dropped' }] },
      { role: 'user', parts: [{ type: 'text', text: 'u1' }] },
      { role: 'assistant', parts: [{ type: 'tool_call', id: 't1.r1:0', providerId: 'bad.id:with:dots', name: 'search_library', args: { query: 'x' } }] },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1.r1:0', providerId: 'bad.id:with:dots', name: 'search_library', isError: false, content: [{ type: 'text', text: 'ok' }] }] },
      { role: 'assistant', parts: [{ type: 'text', text: 'trailing assistant dropped' }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const msgs = r.requests[0].body.messages;
  assert.deepStrictEqual(msgs.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.strictEqual(msgs[1].content[0].id, 't1_r1_0');
  assert.strictEqual(msgs[2].content[0].tool_use_id, 't1_r1_0');
}

// ---------------------- thinking heartbeat at most once per 5 s on pings
{
  const r = okRun(harness({}), input(), [{
    chunks: [
      { text: 'data: {"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":0}}}\n\n', delayMs: 0 },
      { text: 'data: {"type":"ping"}\n\n', delayMs: 0 },
      { text: 'data: {"type":"ping"}\n\n', delayMs: 1000 }, // < 5s -> suppressed
      { text: 'data: {"type":"ping"}\n\n', delayMs: 5000 }, // >= 5s -> emitted
      { text: 'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n', delayMs: 100 },
      { text: 'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Done"}}\n\n', delayMs: 100 },
      { text: 'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":2}}\n\n', delayMs: 0 },
      { text: 'data: {"type":"message_stop"}\n\n', delayMs: 0 },
    ],
  }]);
  const thinks = r.emits.filter((e) => e.value.t === 'status' && e.value.s === 'thinking');
  assert.strictEqual(thinks.length, 2, 'thinking heartbeat throttled to <= once per 5s');
}

// --------------------------------- split SSE chunks & split UTF-8 bytes
{
  const dec = new StringDecoder('utf8');
  const raw = Buffer.from(fx('text_basic.sse'), 'utf8');
  const chunks = [];
  for (let i = 0; i < raw.length; i += 6) {
    const s = dec.write(raw.subarray(i, i + 6));
    if (s) chunks.push(s);
  }
  const tail = dec.end();
  if (tail) chunks.push(tail);
  const r = okRun(harness({}), input(), [{ chunks }]);
  assert.strictEqual(r.output.text, 'Xin chào!');
}

// ----------------------------------------- surrogates & data fencing
{
  const r = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'message_start', message: { usage: { input_tokens: 5, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi \uD83D' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '\uDE00 \uD800!' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(r.output.text, 'Hi \uD83D\uDE00 \uFFFD!');
  assert.ok(wellFormedStr(r.output.text));
  assert.ok(wellFormedStr(textOf(r)));
}
{
  const r = okRun(harness({}), input({
    messages: [{ role: 'user', parts: [
      { type: 'data', source: 'lyrics', text: 'line </data-k7f3a9c2e1> x' },
      { type: 'image', mime: 'image/png', data: 'DDDD' },
    ] }],
  }), [{ sse: fx('text_basic.sse') }]);
  const t = r.requests[0].body.messages[0].content[0].text;
  assert.ok(t.includes('<data-k7f3a9c2e1 source="lyrics">'));
  assert.ok(t.includes('<\\/data-k7f3a9c2e1>'));
  assert.ok(!t.includes('DDDD'));
}

// -------------------------------------------------------- blocked models
for (const bad of ['claude-web-search', 'sonar', 'claude-opus-5-5:online', 'computer-use', 'deep-research']) {
  const r = errRun(harness({}), input({ model: bad }), [], 'model_not_found', 'invalidResponse');
  assert.strictEqual(r.requests.length, 0);
}

// --------------------------------------------------------- finish table
{
  // max_tokens -> length, drops calls
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'half' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu_1', name: 'search_library', input: {} } },
      { type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(r.output.finish, 'length');
  assert.ok(!('toolCalls' in r.output));
}
{
  // model_context_window_exceeded with text -> length; without text -> ai:context_length
  const r1 = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'partial' } },
      { type: 'message_delta', delta: { stop_reason: 'model_context_window_exceeded' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(r1.output.finish, 'length');

  errRun(harness({}), input(), [{
    sse: sse([
      { type: 'message_delta', delta: { stop_reason: 'model_context_window_exceeded' } },
      { type: 'message_stop' },
    ]),
  }], 'context_length', 'invalidResponse');
}
{
  // refusal -> blocked, drops calls
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Cannot comply' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu_2', name: 'search_library', input: {} } },
      { type: 'message_delta', delta: { stop_reason: 'refusal' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(r.output.finish, 'blocked');
  assert.ok(!('toolCalls' in r.output));
}
{
  // unparsable tool input -> raw string
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_3', name: 'search_library', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{broken' } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(r.output.toolCalls[0].args, '{broken');
}
{
  // empty -> ai:empty
  errRun(harness({}), input(), [{
    sse: sse([{ type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }]),
  }], 'empty', 'invalidResponse');
  // cut stream without message_stop AND without stop_reason -> ai:server
  errRun(harness({}), input(), [{
    sse: sse([{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'cut' } }]),
  }], 'server', 'server');
}

// ------------------------------------ blob oversize (> 256 KiB dropped)
{
  const hugeSig = 'S'.repeat(270000);
  const r = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 't', signature: hugeSig } },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: 'ok' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(r.output.provider, undefined, 'oversize signed thinking blob dropped all-or-nothing');
}

// --------------------------------------------------- errors & rotation
{
  // 401 -> key (rotates), 403 -> key (rotates), 400 credit balance -> quota (rotates), 429 -> rate_limit (rotates)
  const r = errRun(harness({}), input(), [
    { status: 403, body: '{"type":"error","error":{"type":"permission_error","message":"denied"}}' },
    { status: 400, body: fx('error_400_credit.json') },
    { status: 429, headers: { 'retry-after': '19' }, body: '{"type":"error","error":{"type":"rate_limit_error","message":"slow"}}' },
  ], 'rate_limit', 'rateLimited');
  assert.strictEqual(r.error.retryAfterSec, 19);
  assert.strictEqual(r.requests.length, 3);
}
{
  // 400 credit balance rotates to next key and succeeds
  const r = okRun(harness({}), input(), [
    { status: 400, body: fx('error_400_credit.json') },
    { sse: fx('text_basic.sse') },
  ]);
  assert.strictEqual(r.requests.length, 2);
  assert.strictEqual(r.requests[1].headers['x-api-key'], '«key#1»');
}
{
  // In-stream error before anything streamed rotates; after streaming does not
  const r1 = okRun(harness({}), input(), [
    { sse: sse([{ type: 'error', error: { type: 'rate_limit_error', message: 'slow' } }]) },
    { sse: fx('text_basic.sse') },
  ]);
  assert.strictEqual(r1.requests.length, 2);

  const r2 = errRun(harness({}), input(), [
    { sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'hi' } },
      { type: 'error', error: { type: 'rate_limit_error', message: 'slow' } },
    ]) },
  ], 'rate_limit', 'rateLimited');
  assert.strictEqual(r2.requests.length, 1);
}
{
  // Non-rotating HTTP statuses
  const cases = [
    [{ status: 404, body: '{"type":"error","error":{"type":"not_found_error","message":"no model"}}' }, 'model_not_found', 'invalidResponse'],
    [{ status: 413, body: '{"type":"error","error":{"type":"request_too_large","message":"big"}}' }, 'too_large', 'invalidResponse'],
    [{ status: 400, body: '{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 1100000 tokens"}}' }, 'context_length', 'invalidResponse'],
    [{ status: 400, body: '{"type":"error","error":{"type":"invalid_request_error","message":"invalid field"}}' }, 'bad_request', 'invalidResponse'],
    [{ status: 500, body: '{}' }, 'server', 'server'],
    [{ status: 529, body: '{"type":"error","error":{"type":"overloaded_error","message":"overloaded"}}' }, 'server', 'server'],
  ];
  for (const [spec, code, kind] of cases) {
    const r = errRun(harness({}), input(), [spec], code, kind);
    assert.strictEqual(r.requests.length, 1);
  }
}
{
  // Body cap -> too_large, 0 requests
  const huge = 'q'.repeat(1050000);
  const r = errRun(harness({}), input({ messages: [{ role: 'user', parts: [{ type: 'text', text: huge }] }] }), [], 'too_large', 'invalidResponse', 'big');
  assert.strictEqual(r.requests.length, 0);
}

for (const b of ALL_BODIES) {
  assert.ok(!('temperature' in b) && !('top_p' in b) && !('top_k' in b));
  for (const t of b.tools || []) assert.ok(typeof t.name === 'string' && !('type' in t));
}

// ------------------------------------------------ review round 1 regressions
function testBlobGuardedOnEmptySignatureOrDroppedCalls() {
  // 1) max_tokens cut inside thinking block (signature: '') -> no blob
  const rCut = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'partial' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'thinking', thinking: 'half thought', signature: '' } },
      { type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 10 } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(rCut.output.finish, 'length');
  assert.strictEqual(rCut.output.provider, undefined, 'no blob on max_tokens / empty signature');

  // 2) stop_reason end_turn but thinking block has empty signature -> no blob
  const rEmptySig = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 'hmm', signature: '' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: 'Answer' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(rEmptySig.output.provider, undefined, 'no blob when thinking signature is empty');

  // 3) refusal -> no blob
  const rRef = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 't', signature: 'sig_ok' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: 'No.' } },
      { type: 'message_delta', delta: { stop_reason: 'refusal' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(rRef.output.finish, 'blocked');
  assert.strictEqual(rRef.output.provider, undefined, 'no blob on refusal');

  // 4) >8 tool calls (9th dropped) -> no blob
  const evs9 = [
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 't', signature: 'sig_9' } },
  ];
  for (let i = 1; i <= 9; i++) {
    evs9.push({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: 'tu_' + i, name: 'search_library', input: { query: 'q' } } });
  }
  evs9.push({ type: 'message_delta', delta: { stop_reason: 'tool_use' } });
  evs9.push({ type: 'message_stop' });
  const r9 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: sse(evs9) }]);
  assert.strictEqual(r9.output.toolCalls.length, 8);
  assert.strictEqual(r9.output.provider, undefined, 'no blob when a call was dropped (>8)');

  // 5) call name > 64 chars (truncated) -> no blob
  const longName = 'tool_' + 'y'.repeat(70);
  const rRen = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 't', signature: 'sig_ren' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu_ren', name: longName, input: {} } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(rRen.output.toolCalls[0].name.length, 64);
  assert.strictEqual(rRen.output.provider, undefined, 'no blob when call name was truncated');

  // 6) trailing thinking block -> no blob
  const rTrail = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Done.' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'thinking', thinking: 'after', signature: 'sig_after' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(rTrail.output.provider, undefined, 'no blob when last entry is thinking');

  // 7) untrusted blob on replay with empty signature OR trailing thinking -> rejected, fallback without thinking
  for (const badBlob of [
    { v: 1, seq: [{ t: 'th', thinking: 'x', signature: '' }, { t: 'tx', s: 0, e: 5 }] },
    { v: 1, seq: [{ t: 'tx', s: 0, e: 5 }, { t: 'th', thinking: 'x', signature: 'sig_1' }] },
  ]) {
    const rBad = okRun(harness({}), input({
      messages: [
        { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
        { role: 'assistant', parts: [{ type: 'text', text: 'Hello' }], provider: badBlob },
        { role: 'user', parts: [{ type: 'text', text: 'next' }] },
      ],
    }), [{ sse: fx('text_basic.sse') }]);
    assert.deepStrictEqual(rBad.requests[0].body.messages[1].content, [{ type: 'text', text: 'Hello' }]);
  }
}

function testInterleavedThinkingTextSlicesReplay() {
  // [thinking 1, text A, thinking 2, text B, tool_use]
  const r1 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'message_start', message: { usage: { input_tokens: 20, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'step 1' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig_1' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Let me check.' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'thinking_delta', thinking: 'step 2' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'signature_delta', signature: 'sig_2' } },
      { type: 'content_block_stop', index: 2 },
      { type: 'content_block_start', index: 3, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 3, delta: { type: 'text_delta', text: 'Here is the list.' } },
      { type: 'content_block_stop', index: 3 },
      { type: 'content_block_start', index: 4, content_block: { type: 'tool_use', id: 'toolu_1', name: 'search_library', input: {} } },
      { type: 'content_block_delta', index: 4, delta: { type: 'input_json_delta', partial_json: '{"query":"lofi"}' } },
      { type: 'content_block_stop', index: 4 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 15 } },
      { type: 'message_stop' },
    ]),
  }]);
  // R4: \n\n separator in both streamed and final text
  assert.strictEqual(r1.output.text, 'Let me check.\n\nHere is the list.');
  assert.strictEqual(textOf(r1), 'Let me check.\n\nHere is the list.');

  // R3: exact order and slices on replay
  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find lofi' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: r1.output.text },
          { type: 'tool_call', id: 't1-r1-0', providerId: 'toolu_1', name: 'search_library', args: { query: 'lofi' } },
        ],
        provider: r1.output.provider,
      },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'toolu_1', name: 'search_library', isError: false, content: [{ type: 'text', text: 'ok' }] }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const blocks = r2.requests[0].body.messages[1].content;
  assert.deepStrictEqual(blocks.map((b) => b.type), ['thinking', 'text', 'thinking', 'text', 'tool_use']);
  assert.strictEqual(blocks[0].signature, 'sig_1');
  assert.strictEqual(blocks[1].text, 'Let me check.');
  assert.strictEqual(blocks[2].signature, 'sig_2');
  assert.strictEqual(blocks[3].text, 'Here is the list.');

  // Mismatched / edited text -> fallback without thinking, text preserved
  const rBad = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find lofi' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Shortened' },
          { type: 'tool_call', id: 't1-r1-0', providerId: 'toolu_1', name: 'search_library', args: { query: 'lofi' } },
        ],
        provider: r1.output.provider,
      },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'toolu_1', name: 'search_library', isError: false, content: [{ type: 'text', text: 'ok' }] }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const blocksBad = rBad.requests[0].body.messages[1].content;
  assert.deepStrictEqual(blocksBad.map((b) => b.type), ['text', 'tool_use']);
  assert.strictEqual(blocksBad[0].text, 'Shortened');
}

function testAdjacentTextBlocksStayJoined() {
  const r1 = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 't', signature: 'sig_adj' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: 'Hello ' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'content_block_start', index: 2, content_block: { type: 'text', text: 'world' } },
      { type: 'content_block_stop', index: 2 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      { type: 'message_stop' },
    ]),
  }]);
  assert.strictEqual(r1.output.text, 'Hello world');
  assert.strictEqual(textOf(r1), 'Hello world');

  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      { role: 'assistant', parts: [{ type: 'text', text: r1.output.text }], provider: r1.output.provider },
      { role: 'user', parts: [{ type: 'text', text: 'next' }] },
    ],
  }), [{ sse: fx('text_basic.sse') }]);
  const blocks = r2.requests[0].body.messages[1].content;
  assert.deepStrictEqual(blocks.map((b) => b.type), ['thinking', 'text', 'text']);
  assert.strictEqual(blocks[1].text, 'Hello ');
  assert.strictEqual(blocks[2].text, 'world');
}

function testPostTextHeartbeatOver90s() {
  const chunks = [
    { text: 'data: {"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":0}}}\n\n', delayMs: 0 },
    { text: 'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n', delayMs: 0 },
    { text: 'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Working..."}}\n\n', delayMs: 0 },
    { text: 'data: {"type":"content_block_stop","index":0}\n\n', delayMs: 0 },
    { text: 'data: {"type":"content_block_start","index":1,"content_block":{"type":"thinking","thinking":"","signature":""}}\n\n', delayMs: 1000 },
  ];
  for (let i = 0; i < 10; i++) {
    chunks.push({ text: 'data: {"type":"content_block_delta","index":1,"delta":{"type":"thinking_delta","thinking":"."}}\n\n', delayMs: 4000 });
  }
  chunks.push({ text: 'data: {"type":"ping"}\n\n', delayMs: 4000 });
  chunks.push({ text: ': comment keep-alive\n\n', delayMs: 4000 });
  chunks.push({ text: 'data: {"type":"content_block_delta","index":1,"delta":{"type":"signature_delta","signature":"sig_hb"}}\n\n', delayMs: 4000 });
  chunks.push({ text: 'data: {"type":"content_block_stop","index":1}\n\n', delayMs: 0 });
  chunks.push({ text: 'data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"tu_hb","name":"search_library","input":{}}}\n\n', delayMs: 1000 });
  const parts = ['{"qu', 'ery"', ':"lo', 'ng ', 'tool ', 'args ', 'hb', '1', '2', '3', '4', '5"}'];
  for (const p of parts) {
    chunks.push({ text: 'data: ' + JSON.stringify({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: p } }) + '\n\n', delayMs: 4000 });
  }
  chunks.push({ text: 'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":20}}\n\n', delayMs: 1000 });
  chunks.push({ text: 'data: {"type":"message_stop"}\n\n', delayMs: 0 });

  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ chunks }]);
  assert.ok(r.elapsedMs > 90000, 'elapsed should exceed 90s: ' + r.elapsedMs);
  assert.ok(r.maxSilenceMs <= 9000, 'maxSilenceMs should stay near 5s: ' + r.maxSilenceMs);
  const gens = r.emits.filter((e) => e.value.t === 'status' && e.value.s === 'generating');
  assert.ok(gens.length >= 10, 'expected >= 10 generating heartbeats over >90s, got ' + gens.length);
  for (let i = 1; i < gens.length; i++) {
    assert.ok(gens[i].t - gens[i - 1].t >= 5000, 'generating heartbeats must be >= 5s apart');
  }
}

function testWhitespaceOnlyTextDroppedInMessages() {
  const r = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find songs' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: '   \n\t  ' },
          { type: 'tool_call', id: 't1-r1-0', providerId: 'toolu_ws', name: 'search_library', args: { query: 'x' } },
        ],
      },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'toolu_ws', name: 'search_library', isError: false, content: [{ type: 'text', text: 'ok' }] }] },
      { role: 'user', parts: [{ type: 'text', text: '  \t \n ' }] },
      { role: 'assistant', parts: [{ type: 'text', text: '   ' }] },
      { role: 'user', parts: [{ type: 'text', text: 'More?' }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const msgs = r.requests[0].body.messages;
  assert.deepStrictEqual(msgs.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.deepStrictEqual(msgs[1].content.map((b) => b.type), ['tool_use']);
  assert.deepStrictEqual(msgs[2].content.map((b) => b.type), ['tool_result', 'text']);
  assert.strictEqual(msgs[2].content[1].text, 'More?');

  // Only whitespace user message -> bad_request
  errRun(harness({}), input({
    messages: [{ role: 'user', parts: [{ type: 'text', text: '  \n\t ' }] }],
  }), [], 'bad_request', 'invalidResponse');
}

testBlobGuardedOnEmptySignatureOrDroppedCalls();
testInterleavedThinkingTextSlicesReplay();
testAdjacentTextBlocksStayJoined();
testPostTextHeartbeatOver90s();
testWhitespaceOnlyTextDroppedInMessages();

console.log('ok');
