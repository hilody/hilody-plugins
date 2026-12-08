// DeepSeek provider quirks for the OpenAI chat-completions core.
//   rc  DeepSeek `reasoning_content` (must go back with tools in every later
//       request when thinking is on; truncated to the blob budget, never dropped).

var DEFAULT_MODEL = 'deepseek-flash';
var ENDPOINT = 'https://api.deepseek.com/chat/completions';

// Models whose name implies provider-side tools (web search, code execution).
var SERVER_TOOL_MODEL_RES = [
  /(^|[\/:])sonar/,
  /:online$/,
  /compound/,
  /-search-preview/,
  /-search-api/,
  /deep-research/,
  /web[-_]?search/
];

function isServerToolModel(model) {
  var m = String(model).toLowerCase();
  for (var i = 0; i < SERVER_TOOL_MODEL_RES.length; i++) if (SERVER_TOOL_MODEL_RES[i].test(m)) return true;
  return false;
}

function providerFor(config) {
  return {
    preset: 'deepseek',
    endpoint: ENDPOINT,
    thinkingOn: config.thinking !== 'off',
    echo: function (message, blob, state) { echoBlob(this, message, blob, state); }
  };
}

/** Temperature / max_tokens / thinking. `opts.maxTokens` already merged (options wins). */
function applyParams(prov, body, model, opts) {
  if (typeof opts.temperature === 'number' && isFinite(opts.temperature) && !prov.thinkingOn) {
    body.temperature = Math.max(0, Math.min(2, opts.temperature));
  }
  if (typeof opts.maxTokens === 'number' && isFinite(opts.maxTokens) && opts.maxTokens >= 1) {
    body.max_tokens = Math.floor(opts.maxTokens);
  }
  if (!prov.thinkingOn) body.thinking = { type: 'disabled' };
}

/** Adds `reasoning_content` from an earlier assistant turn's blob when thinking is on. */
function echoBlob(prov, message, blob, state) {
  if (blob.p !== 'deepseek') return;
  if (typeof blob.rc === 'string' && blob.rc !== '' && prov.thinkingOn) {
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
  var blob = { v: 1, p: 'deepseek', rc: st.rc };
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
