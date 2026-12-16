// Z.AI / Zhipu AI GLM chat (ai-chat). One streaming run = one model round; the
// app owns the tool loop. Contract: docs/plugin-host-api.md "Chat scripts".
//   openai_core.js  messages, SSE stream, status table, emitter

load('openai_core.js');

var DEFAULT_MODEL = 'glm-4.5';
var ENDPOINT_INTL = 'https://api.z.ai/api/paas/v4/chat/completions';
var ENDPOINT_CN = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';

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
  /live[-_]?search/,
  /alltools/
];

function isServerToolModel(model) {
  var m = String(model).toLowerCase();
  for (var i = 0; i < SERVER_TOOL_MODEL_RES.length; i++) if (SERVER_TOOL_MODEL_RES[i].test(m)) return true;
  return false;
}

function providerFor(config) {
  return {
    preset: 'glm',
    endpoint: config.endpointRegion === 'cn' ? ENDPOINT_CN : ENDPOINT_INTL,
    echo: function (message, blob, state) { echoBlob(this, message, blob, state); }
  };
}

/** Temperature (0..1) and max_tokens. `opts.maxTokens` already merged (options wins). */
function applyParams(prov, body, model, opts) {
  if (typeof opts.temperature === 'number' && isFinite(opts.temperature)) {
    body.temperature = Math.max(0, Math.min(1, opts.temperature));
  }
  if (typeof opts.maxTokens === 'number' && isFinite(opts.maxTokens) && opts.maxTokens >= 1) {
    body.max_tokens = Math.floor(opts.maxTokens);
  }
}

/** Replays `reasoning_content` from an earlier assistant turn's GLM blob. */
function echoBlob(prov, message, blob, state) {
  if (blob.p !== 'glm') return;
  if (typeof blob.rc === 'string' && blob.rc !== '') {
    message.reasoning_content = blob.rc;
  }
}

/** The first `n` UTF-16 units of `s`, never ending inside a surrogate pair. */
function cutReasoning(s, n) {
  if (n > 0 && n < s.length) {
    var c = s.charCodeAt(n - 1);
    if (c >= 0xD800 && c <= 0xDBFF) n--;
  }
  return s.slice(0, n);
}

/** The blob to keep with the new assistant message (<= 256 KiB), or undefined. */
function makeBlob(prov, model, st, extras) {
  if (st.rc === '') return undefined;
  var blob = { v: 1, p: 'glm', rc: st.rc };
  if (utf8Len(JSON.stringify(blob)) > BLOB_LIMIT_BYTES) {
    var full = blob.rc, lo = 0, hi = full.length;
    while (lo < hi) {
      var mid = Math.ceil((lo + hi) / 2);
      blob.rc = cutReasoning(full, mid);
      if (utf8Len(JSON.stringify(blob)) <= BLOB_LIMIT_BYTES) lo = mid; else hi = mid - 1;
    }
    blob.rc = cutReasoning(full, lo);
    console.log('chat: reasoning truncated (too large)');
    if (blob.rc === '') return undefined;
  }
  return blob;
}

function parseRetryAfter(header) {
  if (typeof header === 'string' && /^\s*\d{1,7}\s*$/.test(header)) {
    return parseInt(header, 10);
  }
  return undefined;
}

/** Maps Zhipu/Z.AI error codes first, then falls back to OpenAI status classification. */
function classifyGlmStatus(status, body, retryAfterHeader) {
  var info = errorInfo(body);
  var code = info.code;
  if (code === '1113') return { code: 'quota' };
  if (code === '1000' || code === '1001' || code === '1002' || code === '1003' || code === '1004') {
    return { code: 'key' };
  }
  if (code === '1211') return { code: 'model_not_found' };
  if (code === '1261') return { code: 'context_length' };
  if (code === '1301') return { code: 'blocked' };
  if (code === '1302' || code === '1303' || code === '1305') {
    var rl = { code: 'rate_limit' };
    var wait = parseRetryAfter(retryAfterHeader);
    if (wait !== undefined) rl.retryAfterSec = wait;
    return rl;
  }
  if (status === 429 && /balance|quota|arrears|resource package/.test(info.message)) {
    return { code: 'quota' };
  }
  return classifyStatus(status, body, retryAfterHeader);
}

function shouldRotate(status, failure) {
  if (ROTATE_STATUSES.indexOf(status) >= 0) return true;
  if (status === 400 && (failure.code === 'key' || failure.code === 'quota')) return true;
  return false;
}

function readConfig() {
  function get(k) { try { return localConfig.getItem(k); } catch (e) { return null; } }
  return {
    apiKeys: get('apiKeys'),
    endpointRegion: get('endpointRegion'),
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

function pickModel(input, config) {
  var model = typeof input.model === 'string' ? input.model.trim() : '';
  if (model === '' && typeof config.model === 'string') model = config.model.trim();
  if (model === '') model = DEFAULT_MODEL;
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
  var st = readChatStream(res, emitter);
  emitter.end();

  var sawEnd = st.finish !== null || st.sawDone;
  if (!sawEnd && !st.overflow) { console.log('chat: stream ended without a finish'); aiFail('server'); }
  var done = finishCalls(st.calls, sawEnd);
  var calls = done.calls;
  var text = wellFormed(st.text);

  var finish;
  if (st.finish === 'error' || st.finish === 'insufficient_system_resource') aiFail('server');
  if (st.overflow || st.finish === 'length') { finish = 'length'; calls = []; }
  else if (st.finish === 'content_filter' || st.finish === 'sensitive' || (st.refusal && calls.length === 0)) { finish = 'blocked'; calls = []; }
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

function run(input) {
  if (!isObject(input) || input.v !== 1 || !Array.isArray(input.messages)) aiFail('bad_request');
  var config = readConfig();
  var prov = providerFor(config);
  var keys = cleanKeys(config.apiKeys);
  if (keys.length === 0) aiFail('config');
  var model = pickModel(input, config);
  if (isServerToolModel(model)) { console.log('chat: model implies provider-side tools'); aiFail('model_not_found'); }

  var tools = buildTools(input);
  var body = { model: model, messages: buildMessages(input, prov, {}), stream: true, stream_options: { include_usage: true } };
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
      failure = classifyGlmStatus(res.status, readErrorBody(res), res.header('retry-after'));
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
