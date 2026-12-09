// Anthropic Claude Messages API client (raw HTTP, version 2026-10-21) for
// claude-chat (ai-chat contract). ES5/ES6 only, no dependencies.

var ENDPOINT = 'https://api.anthropic.com/v1/messages';
var ANTHROPIC_VERSION = '2026-10-21';
var THINKING_BETA = 'thinking-binding-controls-2026-08-01';
var DEFAULT_MODEL = 'claude-opus-5-5';
var DEFAULT_MAX_TOKENS = 64000;
var BODY_LIMIT_BYTES = 1048576 - 1024;
var BLOB_LIMIT_BYTES = 262144 - 2048;
var MAX_TOOL_CALLS = 8;
var MAX_TEXT_CHARS = 500000;
var MAX_ARG_CHARS = 200000;
var EMIT_MIN_CHARS = 256;
var EMIT_MIN_MS = 50;
var EMIT_SLICE_CHARS = 1024;
var HEARTBEAT_MS = 5000; // <= once per 5 s on thinking events and pings
var CLAUDE_TOOL_ID_RE = /^[a-zA-Z0-9_-]+$/;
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
  /web[-_]?search/,
  /code[-_]?exec/
];

function isServerToolModel(model) {
  var m = String(model).toLowerCase();
  for (var i = 0; i < SERVER_TOOL_MODEL_RES.length; i++) if (SERVER_TOOL_MODEL_RES[i].test(m)) return true;
  return false;
}

/** Adaptive thinking is enabled on every model except haiku-4-5 and older families (claude-3*, *-4-5, *-4-1, *-4-0). */
function supportsAdaptiveThinking(model) {
  var m = String(model).toLowerCase();
  if (/^claude-3($|-|\.)/.test(m)) return false;
  if (/-(4-5|4-1|4-0)($|-)/.test(m)) return false;
  return true;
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
    if (p.type === 'text' && typeof p.text === 'string' && p.text !== '') out.push(p.text);
    else if (p.type === 'data') out.push(renderDataPart(p, boundary));
  }
  return out.join('\n\n');
}

/** Claude tool_use.id / tool_result.tool_use_id must match ^[a-zA-Z0-9_-]+$. */
function claudeToolId(part) {
  if (typeof part.providerId === 'string' && CLAUDE_TOOL_ID_RE.test(part.providerId)) return part.providerId;
  var raw = String(part.id === undefined || part.id === null ? '' : part.id);
  var clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean === '' ? 'tu_0' : clean;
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

/** Builds assistant content blocks; replays thinking blocks ONLY when all checks pass (all or nothing). */
function buildAssistantBlocks(body, calls, blob, allowThinking) {
  var hasText = body.trim() !== '';
  if (allowThinking && isObject(blob) && blob.v === 1 && Array.isArray(blob.seq) && blob.seq.length > 0 &&
      utf8Len(JSON.stringify(blob)) <= BLOB_LIMIT_BYTES) {
    var textSlots = 0, prevEnd = 0, callSeen = {}, callCount = 0, valid = true;
    for (var i = 0; i < blob.seq.length; i++) {
      var e = blob.seq[i];
      if (!isObject(e)) { valid = false; break; }
      if (e.t === 'th') {
        if (typeof e.thinking !== 'string' || typeof e.signature !== 'string' || e.signature === '') { valid = false; break; }
      } else if (e.t === 'rth') {
        if (typeof e.data !== 'string' || e.data === '') { valid = false; break; }
      } else if (e.t === 'tx') {
        if (!Number.isInteger(e.s) || !Number.isInteger(e.e) ||
            e.s < 0 || e.e <= e.s || e.e > body.length) { valid = false; break; }
        if (textSlots === 0) {
          if (e.s !== 0) { valid = false; break; }
        } else {
          if (e.s < prevEnd) { valid = false; break; }
          var gap = body.slice(prevEnd, e.s);
          if (gap !== '' && gap !== '\n\n') { valid = false; break; }
        }
        if (body.slice(e.s, e.e).trim() === '') { valid = false; break; }
        prevEnd = e.e;
        textSlots++;
      } else if (e.t === 'tc') {
        if (!Number.isInteger(e.i) || e.i < 0 || e.i >= calls.length || callSeen[e.i]) { valid = false; break; }
        callSeen[e.i] = true;
        callCount++;
      } else {
        valid = false; break;
      }
    }
    var lastEntry = blob.seq[blob.seq.length - 1];
    var lastOk = isObject(lastEntry) && (lastEntry.t === 'tx' || lastEntry.t === 'tc');
    var textOk = hasText ? (textSlots > 0 && prevEnd === body.length) : (textSlots === 0);
    if (valid && lastOk && callCount === calls.length && textOk) {
      var blocks = [];
      for (var j = 0; j < blob.seq.length; j++) {
        var b = blob.seq[j];
        if (b.t === 'th') {
          blocks.push({ type: 'thinking', thinking: b.thinking, signature: b.signature });
        } else if (b.t === 'rth') {
          blocks.push({ type: 'redacted_thinking', data: b.data });
        } else if (b.t === 'tx') {
          blocks.push({ type: 'text', text: body.slice(b.s, b.e) });
        } else if (b.t === 'tc') {
          var tc = calls[b.i];
          blocks.push({ type: 'tool_use', id: claudeToolId(tc), name: tc.name, input: isObject(tc.args) ? tc.args : {} });
        }
      }
      if (blocks.length > 0) return blocks;
    }
  }
  var fallback = [];
  if (hasText) fallback.push({ type: 'text', text: body });
  for (var k = 0; k < calls.length; k++) {
    fallback.push({ type: 'tool_use', id: claudeToolId(calls[k]), name: calls[k].name, input: isObject(calls[k].args) ? calls[k].args : {} });
  }
  return fallback;
}

/**
 * Neutral messages -> Anthropic Messages API `messages`:
 * - roles alternate, first is `user`, last is never `assistant`
 * - all tool results of a round go in ONE `user` message, `tool_result` blocks first, then any text
 * - no empty text blocks
 */
function buildMessages(input, allowThinking) {
  var raw = [];
  var boundary = typeof input.boundary === 'string' ? input.boundary : '';
  var messages = input.messages;
  for (var i = 0; i < messages.length; i++) {
    var m = messages[i];
    if (!isObject(m) || !Array.isArray(m.parts)) aiFail('bad_request');
    if (m.role === 'user') {
      var uText = partsText(m.parts, boundary);
      if (uText.trim() !== '') raw.push({ role: 'user', content: [{ type: 'text', text: uText }] });
    } else if (m.role === 'assistant') {
      var calls = [];
      for (var j = 0; j < m.parts.length; j++) {
        var p = m.parts[j];
        if (isObject(p) && p.type === 'tool_call' && typeof p.name === 'string') calls.push(p);
      }
      var body = partsText(m.parts, boundary);
      var aBlocks = buildAssistantBlocks(body, calls, m.provider, allowThinking);
      if (aBlocks.length > 0) raw.push({ role: 'assistant', content: aBlocks });
    } else if (m.role === 'tool') {
      var trBlocks = [];
      for (var t = 0; t < m.parts.length; t++) {
        var r = m.parts[t];
        if (isObject(r) && r.type === 'tool_result') {
          var tr = { type: 'tool_result', tool_use_id: claudeToolId(r), content: toolResultText(r) };
          if (r.isError === true) tr.is_error = true;
          trBlocks.push(tr);
        }
      }
      if (trBlocks.length > 0) raw.push({ role: 'user', content: trBlocks });
    } else {
      aiFail('bad_request');
    }
  }

  // Merge consecutive same-role messages; for user messages, keep tool_result blocks before text blocks.
  var merged = [];
  for (var k = 0; k < raw.length; k++) {
    var cur = raw[k];
    if (merged.length > 0 && merged[merged.length - 1].role === cur.role) {
      var prev = merged[merged.length - 1];
      for (var b = 0; b < cur.content.length; b++) prev.content.push(cur.content[b]);
      if (prev.role === 'user') {
        var results = [], others = [];
        for (var c = 0; c < prev.content.length; c++) {
          if (prev.content[c].type === 'tool_result') results.push(prev.content[c]);
          else others.push(prev.content[c]);
        }
        prev.content = results.concat(others);
      }
    } else {
      merged.push(cur);
    }
  }

  // First message must be `user`; last message is never `assistant` (prefill is 400).
  while (merged.length > 0 && merged[0].role !== 'user') merged.shift();
  while (merged.length > 0 && merged[merged.length - 1].role === 'assistant') merged.pop();
  if (merged.length === 0) aiFail('bad_request');
  return merged;
}

function buildTools(input) {
  var tools = [];
  var list = Array.isArray(input.tools) ? input.tools : [];
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    if (!isObject(t) || typeof t.name !== 'string') continue;
    tools.push({
      name: t.name,
      description: typeof t.description === 'string' ? t.description : '',
      input_schema: isObject(t.parameters) ? t.parameters : { type: 'object', properties: {} },
      eager_input_streaming: true
    });
  }
  if (tools.length > 0) {
    tools[tools.length - 1].cache_control = { type: 'ephemeral' };
  }
  return tools;
}

var VALID_EFFORTS = { low: 1, medium: 1, high: 1 };

function buildRequestBody(input, model, config) {
  var thinkingModel = supportsAdaptiveThinking(model);
  var options = isObject(input.options) ? input.options : {};
  var rawMax = typeof options.maxOutputTokens === 'number' ? options.maxOutputTokens
    : (typeof config.maxOutputTokens === 'number' ? config.maxOutputTokens : DEFAULT_MAX_TOKENS);
  var maxTokens = isFinite(rawMax) && rawMax >= 1 ? Math.min(DEFAULT_MAX_TOKENS, Math.floor(rawMax)) : DEFAULT_MAX_TOKENS;

  var body = {
    model: model,
    max_tokens: maxTokens,
    stream: true,
    messages: buildMessages(input, thinkingModel)
  };
  if (typeof input.system === 'string' && input.system !== '') body.system = input.system;
  var tools = buildTools(input);
  if (tools.length > 0) {
    body.tools = tools;
    body.tool_choice = { type: input.toolChoice === 'none' ? 'none' : 'auto' };
  }
  if (thinkingModel) {
    body.thinking = {
      type: 'adaptive',
      block_binding: { prefix_mismatch_behavior: 'drop_block' }
    };
    if (typeof config.effort === 'string' && VALID_EFFORTS[config.effort]) {
      body.output_config = { effort: config.effort };
    }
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
  var info = { type: '', message: '' };
  var j;
  if (typeof body === 'string') {
    try { j = JSON.parse(body); } catch (e) { return info; }
  } else {
    j = body;
  }
  if (isObject(j) && isObject(j.error)) j = j.error;
  if (!isObject(j)) return info;
  if (typeof j.type === 'string') info.type = j.type.toLowerCase();
  if (typeof j.message === 'string') info.message = j.message.toLowerCase();
  return info;
}

function parseRetryAfter(header) {
  if (typeof header === 'string' && /^\s*\d{1,7}\s*$/.test(header)) return parseInt(header, 10);
  return undefined;
}

function classifyStatus(status, body, retryAfterHeader) {
  var info = errorInfo(body);
  if (status === 401 || status === 403) return { code: 'key', rotate: true };
  if (status === 402) return { code: 'quota', rotate: true };
  if (status === 429) {
    var out = { code: 'rate_limit', rotate: true };
    var ra = parseRetryAfter(retryAfterHeader);
    if (ra !== undefined) out.retryAfterSec = ra;
    return out;
  }
  if (status === 404) return { code: 'model_not_found', rotate: false };
  if (status === 413) return { code: 'too_large', rotate: false };
  if (status === 400) {
    if (/credit balance.*too low|credit.*balance|insufficient.*credit/.test(info.message)) return { code: 'quota', rotate: true };
    if (/prompt is too long|context.length|too many tokens|maximum context/.test(info.message)) return { code: 'context_length', rotate: false };
    return { code: 'bad_request', rotate: false };
  }
  if (status >= 500 || status === 529) return { code: 'server', rotate: false };
  if (status >= 300 && status < 400) return { code: 'config', rotate: false };
  return { code: 'bad_request', rotate: false };
}

function classifyStreamError(ev) {
  var info = errorInfo(ev);
  if (info.type === 'authentication_error' || info.type === 'permission_error') return { code: 'key', rotate: true };
  if (info.type === 'billing_error') return { code: 'quota', rotate: true };
  if (info.type === 'rate_limit_error') return { code: 'rate_limit', rotate: true };
  if (info.type === 'not_found_error') return { code: 'model_not_found', rotate: false };
  if (info.type === 'request_too_large') return { code: 'too_large', rotate: false };
  if (info.type === 'invalid_request_error') {
    if (/credit balance.*too low|credit.*balance|insufficient.*credit/.test(info.message)) return { code: 'quota', rotate: true };
    if (/prompt is too long|context.length|too many tokens|maximum context/.test(info.message)) return { code: 'context_length', rotate: false };
    return { code: 'bad_request', rotate: false };
  }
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
function readClaudeStream(res, emitter) {
  var st = {
    text: '', overflow: false,
    stopReason: null, sawMessageStop: false,
    inputTokens: null, outputTokens: null,
    blocks: {}, maxBlockIdx: -1,
    activeTextIdx: -1, sawNonTextSinceText: false,
    callList: [],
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
    if (st.activeTextIdx >= 0 && st.blocks[st.activeTextIdx] && st.blocks[st.activeTextIdx].kind === 'text') {
      st.blocks[st.activeTextIdx].end = st.text.length;
    }
  }

  function appendBlockText(idx, blk, raw) {
    if (raw === '') return;
    if (st.activeTextIdx !== idx) {
      flushHeld();
      if (st.sawNonTextSinceText && st.text.length > 0) addText('\n\n', true);
      st.sawNonTextSinceText = false;
      st.activeTextIdx = idx;
    }
    if (blk.start < 0) blk.start = st.text.length;
    addText(raw, false);
    blk.end = st.text.length;
  }

  function handle(ev) {
    var t = typeof ev.type === 'string' ? ev.type : '';
    if (t === 'ping') {
      emitter.heartbeat();
      return false;
    }
    if (t === 'error') {
      var f = classifyStreamError(ev);
      console.log('chat: stream error event -> ' + f.code);
      st.streamFailure = { code: f.code, rotate: f.rotate && !emitter.hasEmitted() && st.text === '' && st.callList.length === 0 };
      return true;
    }
    if (t === 'message_start') {
      if (isObject(ev.message) && isObject(ev.message.usage)) {
        var u = ev.message.usage;
        if (Number.isInteger(u.input_tokens)) {
          st.inputTokens = u.input_tokens
            + (Number.isInteger(u.cache_creation_input_tokens) ? u.cache_creation_input_tokens : 0)
            + (Number.isInteger(u.cache_read_input_tokens) ? u.cache_read_input_tokens : 0);
        }
        if (Number.isInteger(u.output_tokens)) st.outputTokens = u.output_tokens;
      }
      return false;
    }
    if (t === 'content_block_start') {
      var idx = typeof ev.index === 'number' ? ev.index : st.maxBlockIdx + 1;
      var cb = isObject(ev.content_block) ? ev.content_block : {};
      if (idx > st.maxBlockIdx) st.maxBlockIdx = idx;
      if (cb.type === 'text') {
        st.blocks[idx] = { kind: 'text', start: -1, end: -1 };
        if (typeof cb.text === 'string' && cb.text !== '') {
          appendBlockText(idx, st.blocks[idx], cb.text);
        }
      } else {
        flushHeld();
        st.sawNonTextSinceText = true;
        if (cb.type === 'tool_use') {
          var slot = {
            id: typeof cb.id === 'string' ? cb.id : '',
            name: typeof cb.name === 'string' ? cb.name : '',
            args: '',
            initialInput: isObject(cb.input) && Object.keys(cb.input).length > 0 ? cb.input : null
          };
          st.callList.push(slot);
          st.blocks[idx] = { kind: 'tool_use', slot: slot };
          emitter.heartbeat();
        } else if (cb.type === 'thinking') {
          st.blocks[idx] = {
            kind: 'thinking',
            thinking: typeof cb.thinking === 'string' ? cb.thinking : '',
            signature: typeof cb.signature === 'string' ? cb.signature : ''
          };
          emitter.heartbeat();
        } else if (cb.type === 'redacted_thinking') {
          st.blocks[idx] = {
            kind: 'redacted_thinking',
            data: typeof cb.data === 'string' ? cb.data : ''
          };
          emitter.heartbeat();
        }
      }
      return st.overflow;
    }
    if (t === 'content_block_delta') {
      var dIdx = typeof ev.index === 'number' ? ev.index : -1;
      var blk = st.blocks[dIdx];
      var d = isObject(ev.delta) ? ev.delta : {};
      if (d.type === 'text_delta') {
        if (typeof d.text === 'string' && d.text !== '') {
          if (!blk && dIdx >= 0) {
            blk = { kind: 'text', start: -1, end: -1 };
            st.blocks[dIdx] = blk;
            if (dIdx > st.maxBlockIdx) st.maxBlockIdx = dIdx;
          }
          if (blk) appendBlockText(dIdx, blk, d.text);
          else addText(d.text, false);
        }
      } else if (d.type === 'input_json_delta') {
        if (blk && blk.kind === 'tool_use' && typeof d.partial_json === 'string' && blk.slot.args.length < MAX_ARG_CHARS) {
          blk.slot.args += d.partial_json;
        }
        emitter.heartbeat();
      } else if (d.type === 'thinking_delta') {
        if (blk && blk.kind === 'thinking' && typeof d.thinking === 'string') blk.thinking += d.thinking;
        emitter.heartbeat();
      } else if (d.type === 'signature_delta') {
        if (blk && blk.kind === 'thinking' && typeof d.signature === 'string') blk.signature += d.signature;
        emitter.heartbeat();
      }
      return st.overflow;
    }
    if (t === 'content_block_stop') {
      if (typeof ev.index === 'number' && ev.index === st.activeTextIdx) flushHeld();
      return false;
    }
    if (t === 'message_delta') {
      if (isObject(ev.delta) && typeof ev.delta.stop_reason === 'string' && ev.delta.stop_reason !== '') {
        st.stopReason = ev.delta.stop_reason;
      }
      if (isObject(ev.usage) && Number.isInteger(ev.usage.output_tokens)) {
        st.outputTokens = ev.usage.output_tokens;
      }
      return false;
    }
    if (t === 'message_stop') {
      st.sawMessageStop = true;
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
      var ev;
      try { ev = JSON.parse(payload); } catch (e) { st.malformed++; continue; }
      if (!isObject(ev)) { st.malformed++; continue; }
      if (handle(ev)) break;
    }
  } catch (e) {
    if (e && e.aiCode) throw e;
    if (!st.sawMessageStop && st.stopReason === null) {
      console.log('chat: stream error ' + (e && e.name ? e.name : 'error'));
      aiFail('server');
    }
  }
  flushHeld();
  return st;
}

function finalizeCalls(st) {
  var calls = [];
  var slotToOrdinal = {};
  var droppedOrRenamed = false;
  for (var i = 0; i < st.callList.length; i++) {
    var s = st.callList[i];
    if (s.name === '') { droppedOrRenamed = true; continue; }
    var args;
    if (s.args.trim() === '') {
      args = s.initialInput !== null ? s.initialInput : {};
    } else {
      var parsed = true;
      try { args = JSON.parse(s.args); } catch (e) { parsed = false; }
      if (parsed && !isObject(args)) parsed = false;
      if (!parsed) args = s.args;
    }
    if (calls.length >= MAX_TOOL_CALLS) { droppedOrRenamed = true; continue; }
    if (s.name.length > 64) droppedOrRenamed = true;
    var call = { name: s.name.slice(0, 64), args: args };
    if (PROVIDER_ID_RE.test(s.id)) call.providerId = s.id;
    slotToOrdinal[i] = calls.length;
    calls.push(call);
  }
  return { calls: calls, slotToOrdinal: slotToOrdinal, droppedOrRenamed: droppedOrRenamed };
}

function makeBlob(st, done, finish, hasText, allowThinking) {
  if (!allowThinking) return undefined;
  if (finish !== 'stop' && finish !== 'tool_calls') return undefined;
  if (done.droppedOrRenamed) return undefined;
  if (finish === 'stop' && st.callList.length > 0) return undefined;
  var seq = [];
  var hasThinking = false;
  for (var idx = 0; idx <= st.maxBlockIdx; idx++) {
    var b = st.blocks[idx];
    if (!b) continue;
    if (b.kind === 'thinking') {
      if (typeof b.signature !== 'string' || b.signature === '') return undefined;
      seq.push({ t: 'th', thinking: b.thinking, signature: b.signature });
      hasThinking = true;
    } else if (b.kind === 'redacted_thinking') {
      if (typeof b.data !== 'string' || b.data === '') return undefined;
      seq.push({ t: 'rth', data: b.data });
      hasThinking = true;
    } else if (b.kind === 'text') {
      if (hasText && b.start >= 0 && b.end > b.start) {
        if (st.text.slice(b.start, b.end).trim() === '') return undefined;
        seq.push({ t: 'tx', s: b.start, e: b.end });
      }
    } else if (b.kind === 'tool_use') {
      var listIdx = st.callList.indexOf(b.slot);
      if (listIdx < 0 || !done.slotToOrdinal.hasOwnProperty(listIdx)) return undefined;
      seq.push({ t: 'tc', i: done.slotToOrdinal[listIdx] });
    }
  }
  if (!hasThinking || seq.length === 0) return undefined;
  var last = seq[seq.length - 1];
  if (last.t !== 'tx' && last.t !== 'tc') return undefined;
  var blob = { v: 1, seq: seq };
  if (utf8Len(JSON.stringify(blob)) > BLOB_LIMIT_BYTES) {
    console.log('chat: thinking blob dropped (too large)');
    return undefined;
  }
  return blob;
}
