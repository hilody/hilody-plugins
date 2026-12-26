// Mistral AI chat (ai-chat). One streaming run = one model round; the app owns
// the tool loop. Contract: docs/plugin-host-api.md "Chat scripts".
//   openai_core.js  messages, SSE stream, status table, emitter

load('openai_core.js');

var DEFAULT_MODEL = 'mistral-small-latest';
var ENDPOINT = 'https://api.mistral.ai/v1/chat/completions';
var MAX_SENDS = 10;
var ROTATE_STATUSES = [401, 402, 429];
var KEY_RE = /^[\x21-\x7e]{1,500}$/;

// Models whose name implies provider-side tools (web search, code execution).
var SERVER_TOOL_MODEL_RES = [
  /(^|[\/:])sonar/,
  /:online$/,
  /compound/,
  /-search-preview/,
  /-search-api/,
  /deep-research/,
  /web[-_]?search/,
  /live[-_]?search/
];

function isServerToolModel(model) {
  var m = String(model).toLowerCase();
  for (var i = 0; i < SERVER_TOOL_MODEL_RES.length; i++) if (SERVER_TOOL_MODEL_RES[i].test(m)) return true;
  return false;
}

function providerFor(config) {
  return {
    preset: 'mistral',
    endpoint: ENDPOINT,
    echo: function (message, blob, state) { /* Mistral Chat Completions has no replayable blob */ }
  };
}

/** Temperature (0..1.5) / max_tokens. `opts.maxTokens` already merged (options wins). */
function applyParams(prov, body, model, opts) {
  if (typeof opts.temperature === 'number' && isFinite(opts.temperature)) {
    body.temperature = Math.max(0, Math.min(1.5, opts.temperature));
  }
  if (typeof opts.maxTokens === 'number' && isFinite(opts.maxTokens) && opts.maxTokens >= 1) {
    body.max_tokens = Math.floor(opts.maxTokens);
  }
}

function makeBlob(prov, model, st, extras) {
  return undefined;
}

/**
 * Mistral's strict schema prefers empty string over null on assistant messages
 * that carry tool_calls without visible text.
 */
function sanitizeMessages(messages) {
  for (var i = 0; i < messages.length; i++) {
    var msg = messages[i];
    if (msg && msg.role === 'assistant' && msg.content === null && msg.tool_calls) {
      msg.content = '';
    }
  }
  return messages;
}

/**
 * Adapts Magistral structured SSE chunks where `delta.content` is an array of
 * `{type: "thinking"|"text", ...}` blocks into plain OpenAI-shaped strings so
 * `openai_core.js` stays unchanged. Standard string chunks pass through untouched.
 */
function normalizeMistralStream(res) {
  return {
    readLine: function () {
      var line = res.readLine();
      if (line === null || line.indexOf('data:') !== 0) return line;
      if (line.indexOf('"content":[') < 0 && line.indexOf('"content": [') < 0) return line;
      var payload = line.slice(5);
      if (payload.charAt(0) === ' ') payload = payload.slice(1);
      if (payload === '[DONE]') return line;
      var chunk;
      try { chunk = JSON.parse(payload); } catch (e) { return line; }
      if (!isObject(chunk) || !Array.isArray(chunk.choices) || chunk.choices.length === 0) return line;
      var choice = chunk.choices[0];
      if (!isObject(choice) || !isObject(choice.delta) || !Array.isArray(choice.delta.content)) return line;
      var parts = choice.delta.content;
      var text = '';
      var hasThinking = false;
      for (var i = 0; i < parts.length; i++) {
        var b = parts[i];
        if (!isObject(b)) continue;
        if (b.type === 'text' && typeof b.text === 'string') text += b.text;
        else if (b.type === 'thinking') hasThinking = true;
      }
      choice.delta.content = text;
      if (hasThinking) choice.delta.reasoning = ' ';
      return 'data: ' + JSON.stringify(chunk);
    }
  };
}

function readConfig() {
  function get(k) { try { return localConfig.getItem(k); } catch (e) { return null; } }
  return {
    apiKeys: get('apiKeys'),
    model: get('model'),
    temperature: get('temperature'),
    maxOutputTokens: get('maxOutputTokens')
  };
}

function cleanKeys(value) {
  var raw = Array.isArray(value) ? value : (typeof value === 'string' ? [value] : []);
  var keys = [];
  for (var i = 0; i < raw.length && keys.length < 20; i++) {
    if (typeof raw[i] !== 'string') continue;
    var k = raw[i].trim();
    if (KEY_RE.test(k) && keys.indexOf(k) < 0) keys.push(k);
  }
  return keys;
}

// Models the provider switched off: a saved choice or an old conversation keeps working.
var RETIRED_MODELS = {
  'magistral-medium-latest': 'mistral-medium-latest',
  'magistral-small-latest': 'mistral-small-latest',
};

function pickModel(input, config) {
  var model = typeof input.model === 'string' ? input.model.trim() : '';
  if (model === '' && typeof config.model === 'string') model = config.model.trim();
  if (model === '') model = DEFAULT_MODEL;
  if (RETIRED_MODELS.hasOwnProperty(model)) model = RETIRED_MODELS[model];
  if (model.length > 200 || /[\x00-\x1f\x7f]/.test(model)) aiFail('bad_request');
  return model;
}

function fetchFailure(e) {
  var name = e && typeof e.name === 'string' ? e.name : 'Error';
  console.log('chat: fetch failed ' + name);
  if (name === 'InvalidRequestError') aiFail('too_large');
  if (name === 'BlockedHostError' || name === 'NotConsentedError') aiFail('config');
  aiFail('server');
}

function answer(res, prov, model) {
  var emitter = makeEmitter();
  var st = readChatStream(normalizeMistralStream(res), emitter);
  emitter.end();

  var sawEnd = st.finish !== null || st.sawDone;
  if (!sawEnd && !st.overflow) { console.log('chat: stream ended without a finish'); aiFail('server'); }
  var done = finishCalls(st.calls, sawEnd);
  var calls = done.calls;
  var text = wellFormed(st.text);

  var finish;
  if (st.finish === 'error' || st.finish === 'insufficient_system_resource') aiFail('server');
  if (st.overflow || st.finish === 'length' || st.finish === 'model_length') { finish = 'length'; calls = []; }
  else if (st.finish === 'content_filter' || (st.refusal && calls.length === 0)) { finish = 'blocked'; calls = []; }
  else if (calls.length > 0) finish = 'tool_calls';
  else finish = 'stop';
  if (finish === 'stop' && text === '' && st.rc === '' && st.malformed > 0) aiFail('server');
  if (finish === 'stop' && text === '') aiFail('empty');

  var result = { finish: finish, text: text };
  if (calls.length > 0) result.toolCalls = calls;
  if (st.usage !== null) result.usage = st.usage;
  var blob = makeBlob(prov, model, st, done.extras.slice(0, calls.length));
  if (blob !== undefined) result.provider = blob;
  console.log('chat: finish ' + finish + ' calls ' + calls.length);
  return Response.success(result);
}

function shouldRotate(status, failure) {
  if (ROTATE_STATUSES.indexOf(status) >= 0) return true;
  if (status === 400 && failure.code === 'key') return true;
  return false;
}

function run(input) {
  if (!isObject(input) || input.v !== 1 || !Array.isArray(input.messages)) aiFail('bad_request');
  var config = readConfig();
  var prov = providerFor(config);
  var keys = cleanKeys(config.apiKeys);
  if (keys.length === 0) aiFail('config');
  var model = pickModel(input, config);
  if (isServerToolModel(model)) { console.log('chat: model implies provider-side tools'); aiFail('model_not_found'); }

  var tools = buildTools(input);
  // Mistral rejects OpenAI's `stream_options` (422 extra_forbidden) and includes usage by default.
  var body = { model: model, messages: sanitizeMessages(buildMessages(input, prov, {})), stream: true };
  if (tools.length > 0) {
    body.tools = tools;
    if (input.toolChoice === 'none') body.tool_choice = 'none';
  }
  var options = isObject(input.options) ? input.options : {};
  applyParams(prov, body, model, {
    temperature: typeof config.temperature === 'number' ? config.temperature : undefined,
    maxTokens: typeof options.maxOutputTokens === 'number' ? options.maxOutputTokens
      : (typeof config.maxOutputTokens === 'number' ? config.maxOutputTokens : undefined)
  });
  var json = JSON.stringify(body);
  if (utf8Len(json) > BODY_LIMIT_BYTES) aiFail('too_large');

  var attempts = Math.min(keys.length, MAX_SENDS);
  var failures = [];
  for (var i = 0; i < attempts; i++) {
    var res;
    try {
      res = fetch(prov.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream', authorization: 'Bearer ' + keys[i] },
        body: json,
        stream: true
      });
    } catch (e) { fetchFailure(e); }
    var failure = null;
    try {
      if (res.ok) return answer(res, prov, model);
      failure = classifyStatus(res.status, readErrorBody(res), res.header('retry-after'));
      console.log('chat: http ' + res.status + ' -> ' + failure.code);
      if (!shouldRotate(res.status, failure)) aiFail(failure.code, failure.retryAfterSec);
    } finally {
      try { res.close(); } catch (e2) { /* already closed */ }
    }
    failures.push(failure);
  }
  var best = bestFailure(failures);
  aiFail(best.code, best.retryAfterSec);
}

function execute(input) {
  try {
    return run(input);
  } catch (e) {
    if (e && e.aiCode) return aiError(e.aiCode, e.retryAfterSec);
    console.log('chat: unexpected ' + (e && typeof e.name === 'string' ? e.name : 'error'));
    return aiError('server');
  }
}
