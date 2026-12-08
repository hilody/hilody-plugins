// Anthropic Claude chat (ai-chat) via the Messages API (version 2026-10-21).
// One streaming run = one model round; the app owns the tool loop.
// Contract: docs/plugin-host-api.md "Chat scripts".

load('claude.js');

var MAX_SENDS = 10;
var KEY_RE = /^[\x21-\x7e]{1,500}$/;

function readConfig() {
  function get(k) { try { return localConfig.getItem(k); } catch (e) { return null; } }
  return {
    apiKeys: get('apiKeys'),
    model: get('model'),
    effort: get('effort'),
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

function finishStream(st, allowThinking) {
  if (!st.sawMessageStop && st.stopReason === null && !st.overflow) {
    console.log('chat: stream ended without message_stop or stop_reason');
    aiFail('server');
  }
  var done = finalizeCalls(st);
  var calls = done.calls;
  var text = wellFormed(st.text);

  var finish;
  if (st.stopReason === 'model_context_window_exceeded') {
    if (text === '') aiFail('context_length');
    finish = 'length';
    calls = [];
  } else if (st.overflow || st.stopReason === 'max_tokens') {
    finish = 'length';
    calls = [];
  } else if (st.stopReason === 'refusal') {
    finish = 'blocked';
    calls = [];
  } else if (st.stopReason === 'tool_use' && calls.length > 0) {
    finish = 'tool_calls';
  } else if (calls.length > 0 && st.stopReason !== 'end_turn' && st.stopReason !== 'stop_sequence') {
    finish = 'tool_calls';
  } else {
    finish = 'stop';
    if (st.stopReason === 'end_turn' || st.stopReason === 'stop_sequence') calls = [];
  }

  if (finish === 'stop' && text === '' && st.malformed > 0) aiFail('server');
  if (finish === 'stop' && text === '') aiFail('empty');

  var result = { finish: finish, text: text };
  if (calls.length > 0) result.toolCalls = calls;
  if (st.inputTokens !== null && st.outputTokens !== null) {
    result.usage = { input: st.inputTokens, output: st.outputTokens };
  }
  var blob = makeBlob(st, done.slotToOrdinal, calls.length > 0, text !== '', allowThinking);
  if (blob !== undefined) result.provider = blob;
  console.log('chat: finish ' + finish + ' calls ' + calls.length);
  return Response.success(result);
}

function run(input) {
  if (!isObject(input) || input.v !== 1 || !Array.isArray(input.messages)) aiFail('bad_request');
  var config = readConfig();
  var keys = cleanKeys(config.apiKeys);
  if (keys.length === 0) aiFail('config');
  var model = pickModel(input, config);
  if (isServerToolModel(model)) { console.log('chat: model implies provider-side tools'); aiFail('model_not_found'); }

  var allowThinking = supportsAdaptiveThinking(model);
  var body = buildRequestBody(input, model, config);
  var json = JSON.stringify(body);
  if (utf8Len(json) > BODY_LIMIT_BYTES) aiFail('too_large');

  var attempts = Math.min(keys.length, MAX_SENDS);
  var failures = [];
  for (var i = 0; i < attempts; i++) {
    var headers = {
      'content-type': 'application/json',
      accept: 'text/event-stream',
      'x-api-key': keys[i],
      'anthropic-version': ANTHROPIC_VERSION
    };
    if (allowThinking) headers['anthropic-beta'] = THINKING_BETA;

    var res;
    try {
      res = fetch(ENDPOINT, { method: 'POST', headers: headers, body: json, stream: true });
    } catch (e) { fetchFailure(e); }

    var failure = null;
    try {
      if (res.ok) {
        var emitter = makeEmitter();
        var st = readClaudeStream(res, emitter);
        emitter.end();
        if (st.streamFailure !== null) {
          if (!st.streamFailure.rotate) aiFail(st.streamFailure.code);
          failure = { code: st.streamFailure.code };
        } else {
          return finishStream(st, allowThinking);
        }
      } else {
        failure = classifyStatus(res.status, readErrorBody(res), res.header('retry-after'));
        console.log('chat: http ' + res.status + ' -> ' + failure.code);
        if (!failure.rotate) aiFail(failure.code, failure.retryAfterSec);
      }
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
