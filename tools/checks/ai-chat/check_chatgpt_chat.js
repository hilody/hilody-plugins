// Check for src/ai-chat/chatgpt-chat (OpenAI Responses API) on the chat harness.
//   node tools/checks/ai-chat/check_chatgpt_chat.js   -> prints `ok`
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const { createChatHarness, sse } = require('../../harness/chat_harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'ai-chat', 'chatgpt-chat');
const FIX = path.join(__dirname, '..', '..', 'fixtures', 'chatgpt_chat');
const fx = (name) => fs.readFileSync(path.join(FIX, name), 'utf8');
const KEYS = ['sk-aaa-OAI111111111', 'sk-bbb-OAI222222222', 'sk-ccc-OAI333333333'];
const ALL_BODIES = [];

function harness(config, opts) {
  return createChatHarness(DIR, {
    config: Object.assign({ apiKeys: KEYS, model: 'gpt-6-luna' }, config),
    ...(opts || {}),
  });
}
function input(extra) {
  return Object.assign({
    v: 1, model: 'gpt-6-luna', boundary: 'k7f3a9c2e1',
    system: 'You are the music assistant of a player app.',
    messages: [{ role: 'user', parts: [{ type: 'text', text: 'Find indie songs' }] }],
    tools: [], toolChoice: 'auto', options: { maxOutputTokens: null },
  }, extra);
}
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
  assert.strictEqual(m.metadata.type, 'ai-chat');
  assert.strictEqual(m.metadata.name, 'ChatGPT');
  assert.strictEqual(m.metadata.version, 2);
  assert.strictEqual(m.metadata.author, 'hilody');
  assert.deepStrictEqual(m.metadata.hosts, ['api.openai.com', 'chatgpt.com']);
  assert.strictEqual(m.metadata.webPage, 'https://chatgpt.com/');
  assert.strictEqual(m.script.chat, 'chat.js');
  assert.strictEqual(m.chat.keyField, 'apiKeys');
  assert.strictEqual(m.chat.idleTimeoutSec, 90);
  const ids = m.chat.models.map((x) => x.id);
  assert.strictEqual(ids[0], 'gpt-6-luna');
  for (const retired of ['gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini']) {
    assert.ok(!ids.includes(retired), 'retired/deprecated model excluded: ' + retired);
  }
  assert.deepStrictEqual(Object.keys(m.config), ['apiKeys', 'model', 'reasoningEffort', 'maxOutputTokens']);
  assert.ok(!('temperature' in m.config), 'no temperature setting when no listed model takes it');
  assert.strictEqual(m.config.model.custom, true);
  assert.strictEqual(m.config.model.default, 'gpt-6-luna');
}

// ------------------------------------------------ request shape (Responses API)
{
  const r = okRun(
    harness({ reasoningEffort: 'auto', maxOutputTokens: 4096 }),
    input({ model: 'gpt-6-luna' }),
    [{ sse: fx('text_basic.sse') }]
  );
  assert.deepStrictEqual(r.output, { finish: 'stop', text: 'Hello world!', usage: { input: 15, output: 6 } });
  assert.strictEqual(textOf(r), 'Hello world!');
  const q = r.requests[0];
  assert.strictEqual(q.url, 'https://api.openai.com/v1/responses');
  assert.strictEqual(q.headers.authorization, 'Bearer «key#0»');
  assert.strictEqual(q.body.model, 'gpt-6-luna');
  assert.strictEqual(q.body.stream, true);
  assert.strictEqual(q.body.store, false);
  assert.deepStrictEqual(q.body.include, ['reasoning.encrypted_content']);
  assert.strictEqual(q.body.instructions, 'You are the music assistant of a player app.');
  assert.strictEqual(q.body.max_output_tokens, 4096);
  assert.ok(!('previous_response_id' in q.body), 'never previous_response_id');
  assert.ok(!('reasoning' in q.body), 'auto sends no reasoning object');
  assert.ok(!('temperature' in q.body), 'never temperature');
}
{
  // reasoningEffort medium + tools + toolChoice: none + options.maxOutputTokens wins
  const r = okRun(
    harness({ reasoningEffort: 'medium', maxOutputTokens: 2048 }),
    input({ model: 'gpt-6.2-sol', tools: [SEARCH_TOOL], toolChoice: 'none', options: { maxOutputTokens: 8192 } }),
    [{ sse: fx('text_basic.sse') }]
  );
  const b = r.requests[0].body;
  assert.strictEqual(b.model, 'gpt-6.2-sol');
  assert.deepStrictEqual(b.reasoning, { effort: 'medium' });
  assert.strictEqual(b.max_output_tokens, 8192);
  assert.strictEqual(b.tool_choice, 'none');
  assert.deepStrictEqual(b.tools, [{
    type: 'function', name: 'search_library', description: 'Search the library',
    parameters: SEARCH_TOOL.parameters, strict: false,
  }]);
}

// ------------------------- tool round trip & reasoning item order replay
{
  const r1 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: fx('reasoning_tool.sse') }]);
  assert.strictEqual(r1.output.finish, 'tool_calls');
  assert.deepStrictEqual(r1.output.toolCalls, [{ name: 'search_library', args: { query: 'indie' }, providerId: 'call_oai_1' }]);
  assert.ok(r1.output.provider && r1.output.provider.v === 1);
  assert.ok(r1.emits.some((e) => e.value.t === 'status' && e.value.s === 'thinking'));

  // Round 2: reasoning item replayed BEFORE function_call, tool result as function_call_output
  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find indie songs' }] },
      { role: 'assistant', parts: [{ type: 'tool_call', id: 't1-r1-0', providerId: 'call_oai_1', name: 'search_library', args: { query: 'indie' } }], provider: r1.output.provider },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'call_oai_1', name: 'search_library', isError: true, content: [{ type: 'text', text: 'empty' }] }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const items = r2.requests[0].body.input;
  assert.strictEqual(items[0].role, 'user');
  assert.strictEqual(items[1].type, 'reasoning');
  assert.strictEqual(items[1].encrypted_content, 'enc_blob_1_abc');
  assert.strictEqual(items[2].type, 'function_call');
  assert.strictEqual(items[2].call_id, 'call_oai_1');
  assert.strictEqual(items[3].type, 'function_call_output');
  assert.strictEqual(items[3].call_id, 'call_oai_1');
  assert.strictEqual(items[3].output, 'Error: empty');
}

// --------- interleaved reasoning + text + parallel calls exact order replay
{
  const r1 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: fx('interleaved_parallel.sse') }]);
  assert.strictEqual(r1.output.finish, 'tool_calls');
  assert.strictEqual(r1.output.text, 'Checking both.');
  assert.strictEqual(r1.output.toolCalls.length, 2);

  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Check' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Checking both.' },
          { type: 'tool_call', id: 't1-r1-0', providerId: 'call_p1', name: 'search_library', args: { query: 'a' } },
          { type: 'tool_call', id: 't1-r1-1', providerId: 'call_p2', name: 'get_queue', args: {} },
        ],
        provider: r1.output.provider,
      },
      {
        role: 'tool',
        parts: [
          { type: 'tool_result', id: 't1-r1-0', providerId: 'call_p1', name: 'search_library', isError: false, content: [{ type: 'text', text: 'ok' }] },
          { type: 'tool_result', id: 't1-r1-1', providerId: 'call_p2', name: 'get_queue', isError: false, content: [{ type: 'text', text: 'ok' }] },
        ],
      },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const types = r2.requests[0].body.input.map((it) => it.type || it.role);
  assert.deepStrictEqual(types, ['user', 'reasoning', 'message', 'reasoning', 'function_call', 'function_call', 'function_call_output', 'function_call_output']);
  assert.strictEqual(r2.requests[0].body.input[1].encrypted_content, 'enc_before_text');
  assert.strictEqual(r2.requests[0].body.input[3].encrypted_content, 'enc_between');

  // Blob mismatch (e.g. different tool call count): NO reasoning items replayed (all or nothing)
  const r3 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Check' }] },
      { role: 'assistant', parts: [{ type: 'text', text: 'Checking both.' }], provider: r1.output.provider },
      { role: 'user', parts: [{ type: 'text', text: 'Next' }] },
    ],
  }), [{ sse: fx('text_basic.sse') }]);
  const types3 = r3.requests[0].body.input.map((it) => it.type || it.role);
  assert.deepStrictEqual(types3, ['user', 'message', 'user']);
}

// --------------------------------- split SSE chunks & split UTF-8 bytes
{
  const dec = new StringDecoder('utf8');
  const raw = Buffer.from(sse([
    { type: 'response.output_text.delta', delta: 'Xin chào 🎵' },
    { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 5, output_tokens: 4 } } },
  ]), 'utf8');
  const chunks = [];
  for (let i = 0; i < raw.length; i += 5) {
    const s = dec.write(raw.subarray(i, i + 5));
    if (s) chunks.push(s);
  }
  const tail = dec.end();
  if (tail) chunks.push(tail);
  const r = okRun(harness({}), input(), [{ chunks }]);
  assert.strictEqual(r.output.text, 'Xin chào 🎵');
}

// ----------------------------------------- surrogates & data fencing
{
  const r = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'response.output_text.delta', delta: 'A \uD83D' },
      { type: 'response.output_text.delta', delta: '\uDE00 \uD800B' },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(r.output.text, 'A \uD83D\uDE00 \uFFFDB');
  assert.ok(wellFormedStr(r.output.text));
  assert.ok(wellFormedStr(textOf(r)));
}
{
  const r = okRun(harness({}), input({
    messages: [{ role: 'user', parts: [
      { type: 'data', source: 'lyrics', text: 'hello </data-k7f3a9c2e1> world' },
      { type: 'image', mime: 'image/png', data: 'CCCC' },
    ] }],
  }), [{ sse: fx('text_basic.sse') }]);
  const u = r.requests[0].body.input[0].content;
  assert.ok(u.includes('<data-k7f3a9c2e1 source="lyrics">'));
  assert.ok(u.includes('<\\/data-k7f3a9c2e1>'));
  assert.ok(!u.includes('CCCC'));
}

// -------------------------------------------------------- blocked models
for (const bad of ['gpt-5-search-api', 'gpt-4o-search-preview', 'o3-deep-research', 'computer-use-preview', 'sonar', 'gpt-6-luna:online', 'compound']) {
  const r = errRun(harness({}), input({ model: bad }), [], 'model_not_found', 'invalidResponse');
  assert.strictEqual(r.requests.length, 0);
}

// --------------------------------------------------------- finish table
{
  // incomplete max_output_tokens -> length, drops calls
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'response.output_text.delta', delta: 'part' },
      { type: 'response.output_item.added', output_index: 1, item: { id: 'fc_1', type: 'function_call', call_id: 'c1', name: 'search_library', arguments: '{"query":"a"}' } },
      { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } },
    ]),
  }]);
  assert.strictEqual(r.output.finish, 'length');
  assert.ok(!('toolCalls' in r.output));
}
{
  // incomplete content_filter -> blocked
  const r = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'response.output_text.delta', delta: 'nope' },
      { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'content_filter' } } },
    ]),
  }]);
  assert.strictEqual(r.output.finish, 'blocked');
}
{
  // refusal delta -> blocked
  const r = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'response.refusal.delta', delta: 'I cannot do that.' },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(r.output.finish, 'blocked');
}
{
  // unparsable tool args returned as raw string
  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'response.output_item.added', output_index: 0, item: { id: 'fc_1', type: 'function_call', call_id: 'c1', name: 'search_library', arguments: '{bad' } },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(r.output.toolCalls[0].args, '{bad');
}
{
  // empty -> ai:empty
  errRun(harness({}), input(), [{ sse: sse([{ type: 'response.completed', response: { status: 'completed' } }]) }], 'empty', 'invalidResponse');
  // cut stream without completed/incomplete -> ai:server
  errRun(harness({}), input(), [{ sse: sse([{ type: 'response.output_text.delta', delta: 'cut' }]) }], 'server', 'server');
}

// ------------------------------------ blob oversize (> 256 KiB dropped)
{
  const hugeEnc = 'A'.repeat(270000);
  const r = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'response.output_item.done', output_index: 0, item: { id: 'rs_big', type: 'reasoning', summary: [], encrypted_content: hugeEnc } },
      { type: 'response.output_text.delta', delta: 'ok' },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(r.output.provider, undefined, 'oversize encrypted reasoning blob dropped all-or-nothing');
}

// --------------------------------------------------- errors & rotation
{
  const r = errRun(harness({}), input(), [
    { status: 401, body: '{"error":{"message":"bad key"}}' },
    { status: 429, body: '{"error":{"code":"insufficient_quota"}}' },
    { status: 429, headers: { 'retry-after': '12' }, body: '{"error":{"message":"slow"}}' },
  ], 'rate_limit', 'rateLimited');
  assert.strictEqual(r.error.retryAfterSec, 12);
  assert.strictEqual(r.requests.length, 3);
}
{
  // In-stream rate_limit error before any output rotates to next key
  const r = okRun(harness({}), input(), [
    { sse: sse([{ type: 'error', code: 'rate_limit_exceeded', message: 'slow down' }]) },
    { sse: fx('text_basic.sse') },
  ]);
  assert.strictEqual(r.requests.length, 2);
}
{
  // In-stream error AFTER output streamed does NOT rotate
  const r = errRun(harness({}), input(), [
    { sse: sse([{ type: 'response.output_text.delta', delta: 'hi' }, { type: 'error', code: 'rate_limit_exceeded', message: 'slow' }]) },
  ], 'rate_limit', 'rateLimited');
  assert.strictEqual(r.requests.length, 1);
}
{
  const cases = [
    [{ status: 403, body: '{}' }, 'key', 'auth'],
    [{ status: 404, body: '{}' }, 'model_not_found', 'invalidResponse'],
    [{ status: 413, body: '{}' }, 'too_large', 'invalidResponse'],
    [{ status: 400, body: '{"error":{"code":"context_length_exceeded"}}' }, 'context_length', 'invalidResponse'],
    [{ status: 400, body: '{"error":{"message":"bad param"}}' }, 'bad_request', 'invalidResponse'],
    [{ status: 500, body: '{}' }, 'server', 'server'],
  ];
  for (const [spec, code, kind] of cases) {
    const r = errRun(harness({}), input(), [spec], code, kind);
    assert.strictEqual(r.requests.length, 1);
  }
}
{
  // Body cap -> too_large, 0 requests
  const huge = 'z'.repeat(1050000);
  const r = errRun(harness({}), input({ messages: [{ role: 'user', parts: [{ type: 'text', text: huge }] }] }), [], 'too_large', 'invalidResponse', 'big');
  assert.strictEqual(r.requests.length, 0);
}

for (const b of ALL_BODIES) {
  assert.strictEqual(b.store, false);
  assert.ok(!('previous_response_id' in b));
  for (const t of b.tools || []) {
    assert.strictEqual(t.type, 'function');
    assert.strictEqual(t.strict, false);
  }
}

// ------------------------------------------------ review round 1 regressions
function testToolStrictFalse() {
  const optTool = {
    name: 'find_tracks',
    description: 'Search tracks with optional limit',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'integer' } },
      required: ['query'],
    },
  };
  const r = okRun(harness({}), input({ tools: [optTool] }), [{ sse: fx('text_basic.sse') }]);
  assert.strictEqual(r.requests[0].body.tools[0].strict, false);
}

function testBlobGuardedOnDropOrDanglingReasoning() {
  // 1) incomplete max_output_tokens -> no blob even with reasoning item
  const rLen = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'response.output_item.done', output_index: 0, item: { id: 'rs_1', type: 'reasoning', summary: [], encrypted_content: 'enc_len' } },
      { type: 'response.output_item.added', output_index: 1, item: { id: 'msg_1', type: 'message', role: 'assistant', content: [] } },
      { type: 'response.output_text.delta', output_index: 1, delta: 'cut' },
      { type: 'response.output_item.done', output_index: 1, item: { id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'cut' }] } },
      { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } },
    ]),
  }]);
  assert.strictEqual(rLen.output.finish, 'length');
  assert.strictEqual(rLen.output.provider, undefined, 'no blob when finish is length');

  // 2) refusal -> blocked, no blob
  const rBlk = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'response.output_item.done', output_index: 0, item: { id: 'rs_2', type: 'reasoning', summary: [], encrypted_content: 'enc_blk' } },
      { type: 'response.refusal.delta', output_index: 1, delta: 'No.' },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(rBlk.output.finish, 'blocked');
  assert.strictEqual(rBlk.output.provider, undefined, 'no blob when finish is blocked');

  // 3) >8 tool calls (9th dropped) -> no blob
  const evs9 = [
    { type: 'response.output_item.done', output_index: 0, item: { id: 'rs_9', type: 'reasoning', summary: [], encrypted_content: 'enc_9' } },
  ];
  for (let i = 1; i <= 9; i++) {
    evs9.push({ type: 'response.output_item.done', output_index: i, item: { id: 'fc_' + i, type: 'function_call', call_id: 'call_' + i, name: 'search_library', arguments: '{"query":"q"}' } });
  }
  evs9.push({ type: 'response.completed', response: { status: 'completed' } });
  const r9 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ sse: sse(evs9) }]);
  assert.strictEqual(r9.output.toolCalls.length, 8);
  assert.strictEqual(r9.output.provider, undefined, 'no blob when a call was dropped (>8)');

  // 4) call name > 64 chars (renamed/truncated) -> no blob
  const longName = 'tool_' + 'x'.repeat(70);
  const rRen = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'response.output_item.done', output_index: 0, item: { id: 'rs_ren', type: 'reasoning', summary: [], encrypted_content: 'enc_ren' } },
      { type: 'response.output_item.done', output_index: 1, item: { id: 'fc_ren', type: 'function_call', call_id: 'call_ren', name: longName, arguments: '{}' } },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(rRen.output.toolCalls[0].name.length, 64);
  assert.strictEqual(rRen.output.provider, undefined, 'no blob when a call name was truncated');

  // 5) trailing reasoning with no following message/call -> no blob
  const rTrail = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'response.output_item.added', output_index: 0, item: { id: 'msg_0', type: 'message', role: 'assistant', content: [] } },
      { type: 'response.output_text.delta', output_index: 0, delta: 'Hi' },
      { type: 'response.output_item.done', output_index: 0, item: { id: 'msg_0', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Hi' }] } },
      { type: 'response.output_item.done', output_index: 1, item: { id: 'rs_trail', type: 'reasoning', summary: [], encrypted_content: 'enc_trail' } },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(rTrail.output.provider, undefined, 'no blob when last entry is reasoning');

  // 6) untrusted blob on replay ending with reasoning -> rejected, fallback without reasoning
  const rUntrusted = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      {
        role: 'assistant',
        parts: [{ type: 'text', text: 'Hello' }],
        provider: {
          v: 1,
          seq: [
            { t: 'm', s: 0, e: 5 },
            { t: 'r', item: { type: 'reasoning', encrypted_content: 'enc_bad', summary: [] } },
          ],
        },
      },
      { role: 'user', parts: [{ type: 'text', text: 'next' }] },
    ],
  }), [{ sse: fx('text_basic.sse') }]);
  const typesU = rUntrusted.requests[0].body.input.map((it) => it.type || it.role);
  assert.deepStrictEqual(typesU, ['user', 'message', 'user']);
  assert.strictEqual(rUntrusted.requests[0].body.input[1].content[0].text, 'Hello');
}

function testInterleavedTextOffsetsAndPhaseReplay() {
  // [reasoning 1, message A (commentary), reasoning 2, message B (final_answer), tool]
  const r1 = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{
    sse: sse([
      { type: 'response.output_item.done', output_index: 0, item: { id: 'rs_1', type: 'reasoning', summary: [], encrypted_content: 'enc_1' } },
      { type: 'response.output_item.added', output_index: 1, item: { id: 'msg_1', type: 'message', role: 'assistant', phase: 'commentary', content: [] } },
      { type: 'response.output_text.delta', output_index: 1, delta: 'Let me check.' },
      { type: 'response.output_item.done', output_index: 1, item: { id: 'msg_1', type: 'message', role: 'assistant', phase: 'commentary', content: [{ type: 'output_text', text: 'Let me check.' }] } },
      { type: 'response.output_item.done', output_index: 2, item: { id: 'rs_2', type: 'reasoning', summary: [], encrypted_content: 'enc_2' } },
      { type: 'response.output_item.added', output_index: 3, item: { id: 'msg_2', type: 'message', role: 'assistant', phase: 'final_answer', content: [] } },
      { type: 'response.output_text.delta', output_index: 3, delta: 'Here is the query.' },
      { type: 'response.output_item.done', output_index: 3, item: { id: 'msg_2', type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text: 'Here is the query.' }] } },
      { type: 'response.output_item.done', output_index: 4, item: { id: 'fc_1', type: 'function_call', call_id: 'call_x', name: 'search_library', arguments: '{"query":"indie"}' } },
      { type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 10, output_tokens: 10 } } },
    ]),
  }]);
  // R4: separator \n\n between separate message items in both streamed and final text
  assert.strictEqual(r1.output.text, 'Let me check.\n\nHere is the query.');
  assert.strictEqual(textOf(r1), 'Let me check.\n\nHere is the query.');
  assert.ok(r1.output.provider && r1.output.provider.v === 1);

  // R3: exact slices and phase replayed in original order
  const r2 = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find indie' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: r1.output.text },
          { type: 'tool_call', id: 't1-r1-0', providerId: 'call_x', name: 'search_library', args: { query: 'indie' } },
        ],
        provider: r1.output.provider,
      },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'call_x', name: 'search_library', isError: false, content: [{ type: 'text', text: 'ok' }] }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const items = r2.requests[0].body.input;
  assert.deepStrictEqual(items.map((it) => it.type || it.role), ['user', 'reasoning', 'message', 'reasoning', 'message', 'function_call', 'function_call_output']);
  assert.strictEqual(items[2].content[0].text, 'Let me check.');
  assert.strictEqual(items[2].phase, 'commentary');
  assert.strictEqual(items[4].content[0].text, 'Here is the query.');
  assert.strictEqual(items[4].phase, 'final_answer');

  // Bad offsets (edited text / out-of-range) -> fallback without reasoning, text preserved
  const rBad = okRun(harness({}), input({
    messages: [
      { role: 'user', parts: [{ type: 'text', text: 'Find indie' }] },
      {
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Edited text' },
          { type: 'tool_call', id: 't1-r1-0', providerId: 'call_x', name: 'search_library', args: { query: 'indie' } },
        ],
        provider: r1.output.provider,
      },
      { role: 'tool', parts: [{ type: 'tool_result', id: 't1-r1-0', providerId: 'call_x', name: 'search_library', isError: false, content: [{ type: 'text', text: 'ok' }] }] },
    ],
    tools: [SEARCH_TOOL],
  }), [{ sse: fx('text_basic.sse') }]);
  const itemsBad = rBad.requests[0].body.input;
  assert.deepStrictEqual(itemsBad.map((it) => it.type || it.role), ['user', 'message', 'function_call', 'function_call_output']);
  assert.strictEqual(itemsBad[1].content[0].text, 'Edited text');
}

function testAdjacentMessageItemsSeparator() {
  // Two consecutive message items with nothing between them still get \n\n
  const r = okRun(harness({}), input(), [{
    sse: sse([
      { type: 'response.output_item.added', output_index: 0, item: { id: 'm1', type: 'message', role: 'assistant', phase: 'commentary', content: [] } },
      { type: 'response.output_text.delta', output_index: 0, delta: 'First.' },
      { type: 'response.output_item.done', output_index: 0, item: { id: 'm1', type: 'message', role: 'assistant', phase: 'commentary', content: [{ type: 'output_text', text: 'First.' }] } },
      { type: 'response.output_item.added', output_index: 1, item: { id: 'm2', type: 'message', role: 'assistant', phase: 'final_answer', content: [] } },
      { type: 'response.output_text.delta', output_index: 1, delta: 'Second.' },
      { type: 'response.output_item.done', output_index: 1, item: { id: 'm2', type: 'message', role: 'assistant', phase: 'final_answer', content: [{ type: 'output_text', text: 'Second.' }] } },
      { type: 'response.completed', response: { status: 'completed' } },
    ]),
  }]);
  assert.strictEqual(r.output.text, 'First.\n\nSecond.');
  assert.strictEqual(textOf(r), 'First.\n\nSecond.');
}

function testPostTextHeartbeatOver90s() {
  // Text followed by >90s of reasoning, comment lines, and tool argument deltas
  const chunks = [
    { text: 'data: {"type":"response.output_item.added","output_index":0,"item":{"id":"m1","type":"message","role":"assistant","content":[]}}\n\n', delayMs: 0 },
    { text: 'data: {"type":"response.output_text.delta","output_index":0,"delta":"Starting work..."}\n\n', delayMs: 0 },
    { text: 'data: {"type":"response.output_item.done","output_index":0,"item":{"id":"m1","type":"message","role":"assistant","content":[{"type":"output_text","text":"Starting work..."}]}}\n\n', delayMs: 0 },
  ];
  for (let i = 0; i < 12; i++) {
    chunks.push({ text: 'data: {"type":"response.reasoning_summary_text.delta","output_index":1,"delta":"."}\n\n', delayMs: 4000 });
  }
  chunks.push({ text: ': keep-alive\n\n', delayMs: 4000 });
  chunks.push({ text: 'data: {"type":"response.output_item.added","output_index":2,"item":{"id":"fc_1","type":"function_call","call_id":"call_hb","name":"search_library","arguments":""}}\n\n', delayMs: 1000 });
  const argPieces = ['{"qu', 'ery"', ':"lo', 'ng ', 'tool ', 'args ', 'test', '1', '2', '3', '4', '5"}'];
  for (const piece of argPieces) {
    chunks.push({ text: 'data: ' + JSON.stringify({ type: 'response.function_call_arguments.delta', item_id: 'fc_1', output_index: 2, delta: piece }) + '\n\n', delayMs: 4000 });
  }
  chunks.push({ text: 'data: {"type":"response.completed","response":{"status":"completed"}}\n\n', delayMs: 1000 });

  const r = okRun(harness({}), input({ tools: [SEARCH_TOOL] }), [{ chunks }]);
  assert.ok(r.elapsedMs > 90000, 'elapsed should exceed 90s: ' + r.elapsedMs);
  assert.ok(r.maxSilenceMs <= 9000, 'maxSilenceMs should stay near 5s: ' + r.maxSilenceMs);
  const gens = r.emits.filter((e) => e.value.t === 'status' && e.value.s === 'generating');
  assert.ok(gens.length >= 10, 'expected >= 10 generating heartbeats over >90s, got ' + gens.length);
  for (let i = 1; i < gens.length; i++) {
    assert.ok(gens[i].t - gens[i - 1].t >= 5000, 'generating heartbeats must be >= 5s apart');
  }
}

testToolStrictFalse();
testBlobGuardedOnDropOrDanglingReasoning();
testInterleavedTextOffsetsAndPhaseReplay();
testAdjacentMessageItemsSeparator();
testPostTextHeartbeatOver90s();

console.log('ok');
