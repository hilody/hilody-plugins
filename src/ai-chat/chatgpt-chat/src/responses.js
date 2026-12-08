// OpenAI Responses API client for chatgpt-chat (ai-chat contract).
// Why Responses API instead of /v1/chat/completions:
//   OpenAI docs state that gpt-6-luna only supports Chat Completions function
//   calling with reasoning_effort="none", and gpt-6.1-sol / gpt-6.1-terra
//   require the Responses API for tool calling.
// Stateless mode: store: false, include: ["reasoning.encrypted_content"],
// reasoning items kept in the provider blob and replayed in original order,
// never previous_response_id. ES5/ES6 only, no dependencies.

var ENDPOINT = 'https://api.openai.com/v1/responses';
var DEFAULT_MODEL = 'gpt-6-luna';
var BODY_LIMIT_BYTES = 1048576 - 1024;
var BLOB_LIMIT_BYTES = 262144 - 2048;
var MAX_TOOL_CALLS = 8;
var MAX_TEXT_CHARS = 500000;
var MAX_ARG_CHARS = 200000;
var EMIT_MIN_CHARS = 256;
var EMIT_MIN_MS = 50;
var EMIT_SLICE_CHARS = 1024;
var HEARTBEAT_MS = 5000;
var PROVIDER_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
var DATA_SOURCE_RE = /^[a-z_]{1,32}$/;
var BOUNDARY_RE = /^[A-Za-z0-9]{4,64}$/;

var ERROR_KIND = {
  key: 'auth', quota: 'quota', rate_limit: 'rateLimited', config: 'invalidResponse',
  bad_request: 'invalidResponse', model_not_found: 'invalidResponse', context_length: 'invalidResponse',
  too_large: 'invalidResponse', blocked: 'invalidResponse', empty: 'invalidResponse', server: 'server'
};

var SERVER_TOOL_MODEL_RES = [
  /(^|[\/:])sonar/,
  /:online$/,
  /compound/,
  /-search-preview/,
  /-search-api/,
  /deep-research/,
  /computer-use/,
  /web[-_]?search/
];

function isServerToolModel(model) {
  var m = String(model).toLowerCase();
  for (var i = 0; i < SERVER_TOOL_MODEL_RES.length; i++) if (SERVER_TOOL_MODEL_RES[i].test(m)) return true;
  return false;
}

// ------------------------------------------------------------------ errors
function aiFail(code, retryAfterSec) {
  var e = { aiCode: code };
  if (retryAfterSec !== undefined) e.retryAfterSec = retryAfterSec;
  throw e;
}

function aiError(code, retryAfterSec) {
  var options = { kind: ERROR_KIND[code] || 'server' };
  if (code === 'rate_limit' && typeof retryAfterSec === 'number' && retryAfterSec >= 0) {
    options.retryAfterSec = Math.floor(retryAfterSec);
  }
  return Response.error('ai:' + code, options);
}

// ------------------------------------------------------------------- utils
function utf8Len(s) {
  var n = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length &&
             s.charCodeAt(i + 1) >= 0xDC00 && s.charCodeAt(i + 1) <= 0xDFFF) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

function wellFormed(s) {
  if (!/[\ud800-\udfff]/.test(s)) return s;
  var out = '', changed = false;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) {
      var d = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (d >= 0xDC00 && d <= 0xDFFF) { out += s.charAt(i) + s.charAt(i + 1); i++; } else { out += '\uFFFD'; changed = true; }
    } else if (c >= 0xDC00 && c <= 0xDFFF) { out += '\uFFFD'; changed = true; }
    else out += s.charAt(i);
  }
  return changed ? out : s;
}

function isObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

// ---------------------------------------------------------------- messages
function renderDataPart(part, boundary) {
  var source = typeof part.source === 'string' ? part.source : '';
  if (!DATA_SOURCE_RE.test(source)) aiFail('bad_request');
  if (!BOUNDARY_RE.test(boundary)) aiFail('bad_request');
  var close = '</data-' + boundary;
  var text = String(part.text === undefined || part.text === null ? '' : part.text).split(close).join('<\\/data-' + boundary);
  return '<data-' + boundary + ' source="' + source + '">' + text + '</data-' + boundary + '>';
}

function partsText(parts, boundary) {
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    if (!isObject(p)) continue;
    if (p.type === 'text' && typeof p.text === 'string') out.push(p.text);
    else if (p.type === 'data') out.push(renderDataPart(p, boundary));
  }
  return out.join('\n\n');
}

function callId(part) {
  if (typeof part.providerId === 'string' && PROVIDER_ID_RE.test(part.providerId)) return part.providerId;
  return String(part.id);
}

function toolResultText(part) {
  var out = [];
  var content = Array.isArray(part.content) ? part.content : [];
  for (var i = 0; i < content.length; i++) {
    if (isObject(content[i]) && content[i].type === 'text' && typeof content[i].text === 'string') out.push(content[i].text);
  }
  var text = out.join('\n');
  return text === '' ? '(empty result)' : text;
}

function toolCallArguments(args) {
  if (typeof args === 'string') return args;
  try { return JSON.stringify(args === undefined || args === null ? {} : args); } catch (e) { return '{}'; }
}

/** Keeps only the replayable fields of a Responses API reasoning item. */
function sanitizeReasoningItem(item) {
  if (!isObject(item) || item.type !== 'reasoning') return null;
  if (typeof item.encrypted_content !== 'string' || item.encrypted_content === '') return null;
  var out = { type: 'reasoning', encrypted_content: item.encrypted_content };
  if (typeof item.id === 'string' && item.id !== '') out.id = item.id;
  out.summary = Array.isArray(item.summary) ? item.summary : [];
  return out;
}

/**
 * Replays an assistant turn into Responses API input items.
 * When `blob` matches the turn's text presence and tool calls (and fits the
 * blob budget), reasoning items are replayed in their exact original order;
 * otherwise NO reasoning items from this turn are replayed (all or nothing).
 */
function appendAssistantItems(out, body, calls, blob) {
  var hasText = body !== '';
  var replayed = false;
  if (isObject(blob) && blob.v === 1 && Array.isArray(blob.seq) && blob.seq.length > 0 &&
      utf8Len(JSON.stringify(blob)) <= BLOB_LIMIT_BYTES) {
    var mCount = 0, prevEnd = 0, cSeen = {}, cCount = 0, valid = true;
    for (var i = 0; i < blob.seq.length; i++) {
      var entry = blob.seq[i];
      if (!isObject(entry)) { valid = false; break; }
      if (entry.t === 'r') {
        if (!sanitizeReasoningItem(entry.item)) { valid = false; break; }
      } else if (entry.t === 'm') {
        if (!Number.isInteger(entry.s) || !Number.isInteger(entry.e) ||
            entry.s < 0 || entry.e <= entry.s || entry.e > body.length) { valid = false; break; }
        if (mCount === 0) {
          if (entry.s !== 0) { valid = false; break; }
        } else {
          if (entry.s < prevEnd) { valid = false; break; }
          var gap = body.slice(prevEnd, entry.s);
          if (gap !== '' && gap !== '\n\n') { valid = false; break; }
        }
        if (entry.phase !== undefined && (typeof entry.phase !== 'string' || entry.phase === '')) { valid = false; break; }
        prevEnd = entry.e;
        mCount++;
      } else if (entry.t === 'c') {
        if (!Number.isInteger(entry.i) || entry.i < 0 || entry.i >= calls.length || cSeen[entry.i]) { valid = false; break; }
        cSeen[entry.i] = true;
        cCount++;
      } else {
        valid = false; break;
      }
    }
    var lastEntry = blob.seq[blob.seq.length - 1];
    var lastOk = isObject(lastEntry) && (lastEntry.t === 'm' || lastEntry.t === 'c');
    var textOk = hasText ? (mCount > 0 && prevEnd === body.length) : (mCount === 0);
    if (valid && lastOk && cCount === calls.length && textOk) {
      for (var j = 0; j < blob.seq.length; j++) {
        var e = blob.seq[j];
        if (e.t === 'r') {
          out.push(sanitizeReasoningItem(e.item));
        } else if (e.t === 'm') {
          var msg = { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: body.slice(e.s, e.e) }] };
          if (typeof e.phase === 'string' && e.phase !== '') msg.phase = e.phase;
          out.push(msg);
        } else if (e.t === 'c') {
          var tc = calls[e.i];
          out.push({ type: 'function_call', call_id: callId(tc), name: tc.name, arguments: toolCallArguments(tc.args) });
        }
      }
      replayed = true;
    }
  }
  if (!replayed) {
    if (hasText) out.push({ type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: body }] });
    for (var k = 0; k < calls.length; k++) {
      out.push({ type: 'function_call', call_id: callId(calls[k]), name: calls[k].name, arguments: toolCallArguments(calls[k].args) });
    }
  }
}

function buildInputItems(input) {
  var out = [];
  var boundary = typeof input.boundary === 'string' ? input.boundary : '';
  var messages = input.messages;
  for (var i = 0; i < messages.length; i++) {
    var m = messages[i];
    if (!isObject(m) || !Array.isArray(m.parts)) aiFail('bad_request');
    if (m.role === 'user') {
      var text = partsText(m.parts, boundary);
      if (text !== '') out.push({ role: 'user', content: text });
    } else if (m.role === 'assistant') {
      var calls = [];
      for (var j = 0; j < m.parts.length; j++) {
        var p = m.parts[j];
        if (isObject(p) && p.type === 'tool_call' && typeof p.name === 'string') calls.push(p);
      }
      var body = partsText(m.parts, boundary);
      if (body === '' && calls.length === 0) continue;
      appendAssistantItems(out, body, calls, m.provider);
    } else if (m.role === 'tool') {
      for (var t = 0; t < m.parts.length; t++) {
        var r = m.parts[t];
        if (isObject(r) && r.type === 'tool_result') {
          out.push({
            type: 'function_call_output',
            call_id: callId(r),
            output: (r.isError === true ? 'Error: ' : '') + toolResultText(r)
          });
        }
      }
    } else {
      aiFail('bad_request');
    }
  }
  return out;
}

function buildTools(input) {
  var tools = [];
  var list = Array.isArray(input.tools) ? input.tools : [];
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    if (!isObject(t) || typeof t.name !== 'string') continue;
    tools.push({
      type: 'function',
      name: t.name,
      description: typeof t.description === 'string' ? t.description : '',
      parameters: isObject(t.parameters) ? t.parameters : { type: 'object', properties: {} },
      strict: false
    });
  }
  return tools;
}

var VALID_EFFORTS = { low: 1, medium: 1, high: 1 };

function buildRequestBody(input, model, config) {
  var body = {
    model: model,
    input: buildInputItems(input),
    stream: true,
    store: false,
    include: ['reasoning.encrypted_content']
  };
  if (typeof input.system === 'string' && input.system !== '') body.instructions = input.system;
  var tools = buildTools(input);
  if (tools.length > 0) {
    body.tools = tools;
    if (input.toolChoice === 'none') body.tool_choice = 'none';
  }
  if (typeof config.reasoningEffort === 'string' && VALID_EFFORTS[config.reasoningEffort]) {
    body.reasoning = { effort: config.reasoningEffort };
  }
  var options = isObject(input.options) ? input.options : {};
  var maxTokens = typeof options.maxOutputTokens === 'number' ? options.maxOutputTokens
    : (typeof config.maxOutputTokens === 'number' ? config.maxOutputTokens : undefined);
  if (typeof maxTokens === 'number' && isFinite(maxTokens) && maxTokens >= 1) {
    body.max_output_tokens = Math.floor(maxTokens);
  }
  return body;
}

// ----------------------------------------------------------------- emitter
function makeEmitter() {
  var buf = '', last = 0, lastEmit = 0, thinking = false, generating = false, emitted = false;

  function slice(max) {
    var cut = Math.min(max, buf.length);
    var c = buf.charCodeAt(cut - 1);
    if (c >= 0xD800 && c <= 0xDBFF) cut = cut - 1;
    if (cut <= 0) return '';
    var s = buf.slice(0, cut);
    buf = buf.slice(cut);
    return s;
  }
  function flush(force) {
    var now = Date.now();
    while (buf.length > 0 && (force || buf.length >= EMIT_MIN_CHARS || now - last >= EMIT_MIN_MS)) {
      var s = slice(EMIT_SLICE_CHARS);
      if (s === '') break;
      emit({ t: 'text', d: s });
      emitted = true;
      last = now;
      lastEmit = now;
      if (!force && buf.length < EMIT_MIN_CHARS) break;
    }
  }
  return {
    text: function (delta) {
      if (delta === '') return;
      if (!generating) { generating = true; lastEmit = Date.now(); emit({ t: 'status', s: 'generating' }); }
      buf += delta;
      flush(false);
    },
    heartbeat: function () {
      var now = Date.now();
      if (!generating) {
        if (!thinking || now - lastEmit >= HEARTBEAT_MS) {
          thinking = true;
          lastEmit = now;
          emit({ t: 'status', s: 'thinking' });
        }
      } else if (now - lastEmit >= HEARTBEAT_MS) {
        lastEmit = now;
        emit({ t: 'status', s: 'generating' });
      }
    },
    hasEmitted: function () { return emitted; },
    end: function () { flush(true); buf = ''; }
  };
}

// ------------------------------------------------------------------ errors
function readErrorBody(res) {
  try {
    var t = res.text();
    return typeof t === 'string' ? t.slice(0, 8000) : '';
  } catch (e) { return ''; }
}

function errorInfo(body) {
  var info = { code: '', type: '', message: '' };
  var j;
  if (typeof body === 'string') {
    try { j = JSON.parse(body); } catch (e) { return info; }
  } else {
    j = body;
  }
  if (Array.isArray(j) && j.length > 0) j = j[0];
  if (isObject(j) && j.error !== undefined) j = j.error;
  if (typeof j === 'string') { info.message = j.toLowerCase(); return info; }
  if (!isObject(j)) return info;
  if (typeof j.code === 'string' || typeof j.code === 'number') info.code = String(j.code).toLowerCase();
  if (typeof j.type === 'string') info.type = j.type.toLowerCase();
  if (typeof j.message === 'string') info.message = j.message.toLowerCase();
  return info;
}

var QUOTA_CODES = ['insufficient_quota', 'credit_balance_exhausted', 'billing_hard_limit_reached', 'organization_usage_limit_exceeded'];

function classifyStatus(status, body, retryAfterHeader) {
  var info = errorInfo(body);
  if (status === 401 || status === 403) return { code: 'key' };
  if (status === 402) return { code: 'quota' };
  if (status === 429) {
    if (QUOTA_CODES.indexOf(info.code) >= 0 || QUOTA_CODES.indexOf(info.type) >= 0) return { code: 'quota' };
    var out = { code: 'rate_limit' };
    if (typeof retryAfterHeader === 'string' && /^\s*\d{1,7}\s*$/.test(retryAfterHeader)) out.retryAfterSec = parseInt(retryAfterHeader, 10);
    return out;
  }
  if (status === 404) return { code: 'model_not_found' };
  if (status === 413) return { code: 'too_large' };
  if (status === 400 || status === 422) {
    if (/api[ _-]?key/.test(info.message) || /api[ _-]?key/.test(info.code)) return { code: 'key' };
    if (info.code === 'context_length_exceeded' || /context.length|maximum context|too many tokens/.test(info.message)) return { code: 'context_length' };
    return { code: 'bad_request' };
  }
  if (status >= 500 || status === 408) return { code: 'server' };
  if (status >= 300 && status < 400) return { code: 'config' };
  return { code: 'bad_request' };
}

function classifyStreamError(obj) {
  var info = errorInfo(obj);
  if (QUOTA_CODES.indexOf(info.code) >= 0 || QUOTA_CODES.indexOf(info.type) >= 0) return { code: 'quota', rotate: true };
  if (info.code === 'rate_limit_exceeded' || info.type === 'rate_limit_error') return { code: 'rate_limit', rotate: true };
  if (info.code === 'invalid_api_key' || info.type === 'authentication_error') return { code: 'key', rotate: true };
  if (info.code === 'context_length_exceeded' || /context.length|maximum context|too many tokens/.test(info.message)) return { code: 'context_length', rotate: false };
  if (info.code === 'model_not_found') return { code: 'model_not_found', rotate: false };
  return { code: 'server', rotate: false };
}

function bestFailure(failures) {
  var order = ['rate_limit', 'quota', 'key'];
  for (var o = 0; o < order.length; o++) {
    var best = null;
    for (var i = 0; i < failures.length; i++) {
      var f = failures[i];
      if (f.code !== order[o]) continue;
      if (best === null || (order[o] === 'rate_limit' && (f.retryAfterSec || 0) > (best.retryAfterSec || 0))) best = f;
    }
    if (best !== null) return best;
  }
  return failures[failures.length - 1];
}

// ------------------------------------------------------------------ stream
function readResponsesStream(res, emitter) {
  var st = {
    text: '', refusal: false, overflow: false,
    terminal: null, incompleteReason: null, usage: null,
    callsByKey: {}, callList: [],
    outputSlots: {}, maxOutputIdx: -1, activeTextIdx: -1,
    streamFailure: null, malformed: 0
  };

  var held = '';
  function addText(raw, last) {
    var piece = held + raw;
    held = '';
    if (!last && piece !== '') {
      var c = piece.charCodeAt(piece.length - 1);
      if (c >= 0xD800 && c <= 0xDBFF) { held = piece.charAt(piece.length - 1); piece = piece.slice(0, -1); }
    }
    piece = wellFormed(piece);
    if (piece === '') return;
    if (st.text.length + piece.length > MAX_TEXT_CHARS) { st.overflow = true; }
    else { st.text += piece; emitter.text(piece); }
  }

  function flushHeld() {
    if (held === '') return;
    addText('', true);
    if (st.activeTextIdx >= 0 && st.outputSlots[st.activeTextIdx] && st.outputSlots[st.activeTextIdx].t === 'm') {
      st.outputSlots[st.activeTextIdx].end = st.text.length;
    }
  }

  function ensureMsgSlot(idx) {
    if (st.outputSlots[idx] && st.outputSlots[idx].t === 'm') return st.outputSlots[idx];
    var slot = { t: 'm', start: -1, end: -1 };
    recordSlot(idx, slot);
    return slot;
  }

  function ensureCall(itemId, outputIdx) {
    var key = typeof itemId === 'string' && itemId !== '' ? 'id:' + itemId
      : (typeof outputIdx === 'number' ? 'idx:' + outputIdx : null);
    if (key !== null && st.callsByKey.hasOwnProperty(key)) return st.callsByKey[key];
    var slot = { id: itemId || '', callId: '', name: '', args: '', outputIdx: typeof outputIdx === 'number' ? outputIdx : -1 };
    st.callList.push(slot);
    if (key !== null) st.callsByKey[key] = slot;
    if (typeof outputIdx === 'number') st.callsByKey['idx:' + outputIdx] = slot;
    return slot;
  }

  function recordSlot(idx, entry) {
    if (typeof idx !== 'number' || idx < 0) return;
    st.outputSlots[idx] = entry;
    if (idx > st.maxOutputIdx) st.maxOutputIdx = idx;
  }

  function captureUsage(resp) {
    if (!isObject(resp) || !isObject(resp.usage)) return;
    var u = resp.usage;
    if (Number.isInteger(u.input_tokens) && Number.isInteger(u.output_tokens)) {
      st.usage = { input: u.input_tokens, output: u.output_tokens };
    }
  }

  function handle(ev) {
    var t = typeof ev.type === 'string' ? ev.type : '';
    if (t === 'error') {
      var f = classifyStreamError(ev);
      console.log('chat: stream error event -> ' + f.code);
      st.streamFailure = { code: f.code, rotate: f.rotate && !emitter.hasEmitted() && st.text === '' && st.callList.length === 0 };
      return true;
    }
    if (t === 'response.failed') {
      var errObj = isObject(ev.response) ? ev.response.error : ev.error;
      var f2 = classifyStreamError(errObj || ev);
      console.log('chat: response.failed -> ' + f2.code);
      st.streamFailure = { code: f2.code, rotate: f2.rotate && !emitter.hasEmitted() && st.text === '' && st.callList.length === 0 };
      return true;
    }
    if (t === 'response.output_text.delta') {
      if (typeof ev.delta === 'string' && ev.delta !== '') {
        var mIdx = typeof ev.output_index === 'number' ? ev.output_index : (st.activeTextIdx >= 0 ? st.activeTextIdx : st.maxOutputIdx + 1);
        var mSlot = ensureMsgSlot(mIdx);
        if (st.activeTextIdx !== mIdx) {
          flushHeld();
          if (st.text.length > 0) addText('\n\n', true);
          st.activeTextIdx = mIdx;
        }
        if (mSlot.start < 0) mSlot.start = st.text.length;
        addText(ev.delta, false);
        mSlot.end = st.text.length;
      }
      return st.overflow;
    }
    if (t === 'response.refusal.delta') {
      if (typeof ev.delta === 'string' && ev.delta !== '') { st.refusal = true; addText(ev.delta, false); }
      return st.overflow;
    }
    if (t === 'response.reasoning_summary_text.delta' || t === 'response.reasoning_text.delta' ||
        t === 'response.reasoning_summary_part.added' || t === 'response.created' || t === 'response.in_progress') {
      emitter.heartbeat();
      return false;
    }
    if (t === 'response.output_item.added') {
      var item = isObject(ev.item) ? ev.item : {};
      var idx = typeof ev.output_index === 'number' ? ev.output_index : st.maxOutputIdx + 1;
      if (item.type === 'reasoning') {
        recordSlot(idx, { t: 'r', item: null });
        emitter.heartbeat();
      } else if (item.type === 'function_call') {
        var slot = ensureCall(item.id, idx);
        if (typeof item.call_id === 'string' && item.call_id !== '') slot.callId = item.call_id;
        if (typeof item.name === 'string' && item.name !== '') slot.name = item.name;
        if (typeof item.arguments === 'string' && item.arguments !== '' && slot.args === '') slot.args = item.arguments.slice(0, MAX_ARG_CHARS);
        recordSlot(idx, { t: 'c', slot: slot });
        emitter.heartbeat();
      } else if (item.type === 'message') {
        var addedMsg = ensureMsgSlot(idx);
        if (typeof item.phase === 'string' && item.phase !== '') addedMsg.phase = item.phase;
      }
      return false;
    }
    if (t === 'response.function_call_arguments.delta') {
      var cs = ensureCall(ev.item_id, ev.output_index);
      if (typeof ev.delta === 'string' && cs.args.length < MAX_ARG_CHARS) cs.args += ev.delta;
      emitter.heartbeat();
      return false;
    }
    if (t === 'response.function_call_arguments.done') {
      var cd = ensureCall(ev.item_id, ev.output_index);
      if (typeof ev.arguments === 'string' && cd.args === '') cd.args = ev.arguments.slice(0, MAX_ARG_CHARS);
      emitter.heartbeat();
      return false;
    }
    if (t === 'response.output_item.done') {
      var doneItem = isObject(ev.item) ? ev.item : {};
      var dIdx = typeof ev.output_index === 'number' ? ev.output_index : st.maxOutputIdx + 1;
      if (doneItem.type === 'reasoning') {
        recordSlot(dIdx, { t: 'r', item: sanitizeReasoningItem(doneItem) });
      } else if (doneItem.type === 'function_call') {
        var ds = ensureCall(doneItem.id, dIdx);
        if (typeof doneItem.call_id === 'string' && doneItem.call_id !== '') ds.callId = doneItem.call_id;
        if (typeof doneItem.name === 'string' && doneItem.name !== '') ds.name = doneItem.name;
        if (typeof doneItem.arguments === 'string' && ds.args === '') ds.args = doneItem.arguments.slice(0, MAX_ARG_CHARS);
        recordSlot(dIdx, { t: 'c', slot: ds });
      } else if (doneItem.type === 'message') {
        if (st.activeTextIdx === dIdx) flushHeld();
        var doneMsg = ensureMsgSlot(dIdx);
        if (typeof doneItem.phase === 'string' && doneItem.phase !== '') doneMsg.phase = doneItem.phase;
      }
      return false;
    }
    if (t === 'response.completed') {
      st.terminal = 'completed';
      captureUsage(ev.response);
      return true;
    }
    if (t === 'response.incomplete') {
      st.terminal = 'incomplete';
      if (isObject(ev.response) && isObject(ev.response.incomplete_details) && typeof ev.response.incomplete_details.reason === 'string') {
        st.incompleteReason = ev.response.incomplete_details.reason;
      }
      captureUsage(ev.response);
      return true;
    }
    return false;
  }

  try {
    for (;;) {
      var line = res.readLine();
      if (line === null) break;
      if (line === '') continue;
      if (line.charAt(0) === ':') { emitter.heartbeat(); continue; }
      if (line.indexOf('data:') !== 0) continue;
      var payload = line.slice(5);
      if (payload.charAt(0) === ' ') payload = payload.slice(1);
      if (payload === '[DONE]') break;
      var ev;
      try { ev = JSON.parse(payload); } catch (e) { st.malformed++; continue; }
      if (!isObject(ev)) { st.malformed++; continue; }
      if (handle(ev)) break;
    }
  } catch (e) {
    if (e && e.aiCode) throw e;
    if (st.terminal === null) { console.log('chat: stream error ' + (e && e.name ? e.name : 'error')); aiFail('server'); }
  }
  flushHeld();
  return st;
}

function finalizeCalls(st, complete) {
  var calls = [];
  var slotToOrdinal = {};
  var droppedOrRenamed = false;
  for (var i = 0; i < st.callList.length; i++) {
    var s = st.callList[i];
    if (s.name === '') { droppedOrRenamed = true; continue; }
    var args, parsed = true;
    if (s.args.trim() === '') args = {};
    else {
      try { args = JSON.parse(s.args); } catch (e) { parsed = false; }
      if (parsed && !isObject(args)) parsed = false;
      if (!parsed) args = s.args;
    }
    if (!parsed && !complete) { droppedOrRenamed = true; continue; }
    if (calls.length >= MAX_TOOL_CALLS) { droppedOrRenamed = true; continue; }
    if (s.name.length > 64) droppedOrRenamed = true;
    var call = { name: s.name.slice(0, 64), args: args };
    if (PROVIDER_ID_RE.test(s.callId)) call.providerId = s.callId;
    slotToOrdinal[i] = calls.length;
    calls.push(call);
  }
  return { calls: calls, slotToOrdinal: slotToOrdinal, droppedOrRenamed: droppedOrRenamed };
}

function makeBlob(st, done, finish, hasText) {
  if (finish !== 'stop' && finish !== 'tool_calls') return undefined;
  if (done.droppedOrRenamed) return undefined;
  if (finish === 'stop' && st.callList.length > 0) return undefined;
  var seq = [];
  var hasBlobData = false;
  for (var idx = 0; idx <= st.maxOutputIdx; idx++) {
    var entry = st.outputSlots[idx];
    if (!entry) continue;
    if (entry.t === 'r') {
      if (!entry.item) return undefined;
      seq.push({ t: 'r', item: entry.item });
      hasBlobData = true;
    } else if (entry.t === 'm') {
      if (hasText && entry.start >= 0 && entry.end > entry.start) {
        var mObj = { t: 'm', s: entry.start, e: entry.end };
        if (typeof entry.phase === 'string' && entry.phase !== '') {
          mObj.phase = entry.phase;
          hasBlobData = true;
        }
        seq.push(mObj);
      }
    } else if (entry.t === 'c') {
      var listIdx = st.callList.indexOf(entry.slot);
      if (listIdx < 0 || !done.slotToOrdinal.hasOwnProperty(listIdx)) return undefined;
      seq.push({ t: 'c', i: done.slotToOrdinal[listIdx] });
    }
  }
  if (!hasBlobData || seq.length === 0) return undefined;
  var last = seq[seq.length - 1];
  if (last.t !== 'm' && last.t !== 'c') return undefined;
  var blob = { v: 1, seq: seq };
  if (utf8Len(JSON.stringify(blob)) > BLOB_LIMIT_BYTES) {
    console.log('chat: reasoning blob dropped (too large)');
    return undefined;
  }
  return blob;
}
