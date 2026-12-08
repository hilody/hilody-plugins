// xAI Grok provider quirks for the OpenAI chat-completions core.
// Docs: https://docs.grok.com/developers/models
//       https://docs.grok.com/developers/model-capabilities/text/reasoning

var DEFAULT_MODEL = 'grok-4.20-0309-non-reasoning';
var ENDPOINT = 'https://api.x.ai/v1/chat/completions';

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
  for (var i = 0; i < SERVER_TOOL_MODEL_RES.length; i++) if (SERVER_TOOL_MODEL_RES[i].test(m)) return true;
  return false;
}

function providerFor(config) {
  return {
    preset: 'grok',
    endpoint: ENDPOINT,
    echo: function (message, blob, state) { /* Grok Chat Completions has no replayable blob */ }
  };
}

/** Per xAI docs, grok-4.3, grok-4.5, grok-4.6, grok-4.7 accept reasoning_effort; grok-4.20* do not. */
function supportsReasoningEffort(model) {
  return /^grok-(4\.[3-9]|[5-9]|[1-9]\d)/i.test(model);
}

/** Grok 4.5+ do not accept temperature; earlier models (4.20, 4.3, custom) do. */
function supportsTemperature(model) {
  return !/^grok-(4\.[5-9]|[5-9]|[1-9]\d)/i.test(model);
}

var VALID_EFFORTS = { low: 1, medium: 1, high: 1 };

/** Reasoning effort / temperature / max_tokens. `opts.maxTokens` already merged (options wins). */
function applyParams(prov, body, model, opts) {
  if (supportsReasoningEffort(model) && typeof opts.reasoningEffort === 'string' && VALID_EFFORTS[opts.reasoningEffort]) {
    body.reasoning_effort = opts.reasoningEffort;
  }
  if (supportsTemperature(model) && typeof opts.temperature === 'number' && isFinite(opts.temperature)) {
    body.temperature = Math.max(0, Math.min(2, opts.temperature));
  }
  if (typeof opts.maxTokens === 'number' && isFinite(opts.maxTokens) && opts.maxTokens >= 1) {
    body.max_tokens = Math.floor(opts.maxTokens);
  }
}

function makeBlob(prov, model, st, extras) {
  return undefined;
}
