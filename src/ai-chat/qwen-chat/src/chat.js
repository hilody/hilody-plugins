// Alibaba Cloud DashScope (Qwen) chat (ai-chat). One streaming run = one model
// round; the app owns the tool loop. Contract: docs/plugin-host-api.md "Chat scripts".
//   openai_core.js  messages, SSE stream, status table, emitter

load('openai_core.js');

var DEFAULT_MODEL = 'qwen-plus';
var ENDPOINT_INTL = 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions';
var ENDPOINT_CN = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';

var MAX_SENDS = 10;
var ROTATE_STATUSES = [401, 402, 429];
var KEY_RE = /^[\x21-\x7e]{1,500}$/;

// Models whose name implies provider-side tools (web search, live search, code execution).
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
  for (var i = 0; i < SERVER_TOOL_MODEL_RES.length; i++) {
    if (SERVER_TOOL_MODEL_RES[i].test(m)) return true;
  }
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

function providerFor(config) {
  var region = typeof config.endpointRegion === 'string' ? config.endpointRegion.trim().toLowerCase() : 'intl';
  return {
    preset: 'qwen',
    endpoint: region === 'cn' ? ENDPOINT_CN : ENDPOINT_INTL,
    echo: function (message, blob, state) { /* DashScope compatible-mode has no replayable blob */ }
  };
}

function applyParams(prov, body, model, opts) {
  if (typeof opts.temperature === 'number' && isFinite(opts.temperature)) {
    body.temperature = Math.max(0, Math.min(2, opts.temperature));
  }
  if (typeof opts.maxTokens === 'number' && isFinite(opts.maxTokens) && opts.maxTokens >= 1) {
    body.max_tokens = Math.floor(opts.maxTokens);
  }
}

function makeBlob(prov, model, st, extras) {
  return undefined;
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
  'qwen-turbo': 'qwen3.8-flash',
  'qwq-plus': 'qwen3.8-flash',
  'qwen3-235b-a22b': 'qwen3.7-plus',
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

function classifyQwenStatus(status, body, retryAfterHeader) {
  var base = classifyStatus(status, body, retryAfterHeader);
  var info = errorInfo(body);
  var isDashScopeQuota = info.code === 'arrearage' ||
    info.code.indexOf('allocationquota') >= 0 ||
    info.type.indexOf('allocationquota') >= 0;

  if (status === 400 || status === 422) {
    if (info.code === 'data_inspection_failed') return { code: 'blocked' };
    if (isDashScopeQuota) return { code: 'quota' };
    if (info.code === 'invalidapikey' || info.code === 'invalid_api_key') return { code: 'key' };
    if (info.code === 'model_not_found' || info.code === 'modelnotfound') return { code: 'model_not_found' };
    if (base.code === 'bad_request' && /range of input length|input length.*exceed/.test(info.message)) {
      return { code: 'context_length' };
    }
  } else if (status === 429) {
    if (isDashScopeQuota || /free tier.*exhausted|allocation quota/.test(info.message)) {
      return { code: 'quota' };
    }
  } else if (status === 403) {
    if (isDashScopeQuota) return { code: 'quota' };
  }
  return base;
}

function shouldRotate(status, failure) {
  if (ROTATE_STATUSES.indexOf(status) >= 0) return true;
  if (failure.code === 'quota') return true;
  if (status === 400 && failure.code === 'key') return true;
  return false;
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
      failure = classifyQwenStatus(res.status, readErrorBody(res), res.header('retry-after'));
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
