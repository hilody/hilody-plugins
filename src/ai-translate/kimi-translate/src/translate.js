// Entry of the Moonshot AI (Kimi) lyrics translator (`translate.lines`).
//
// execute({lines, to, song?}) → Response.success([{text, detected?}])

var DEFAULT_MODEL = 'kimi-k3.2-flash';
var KIMI_INTL_ENDPOINT = 'https://api.moonshot.ai/v1/chat/completions';
var KIMI_CN_ENDPOINT = 'https://api.moonshot.cn/v1/chat/completions';

var FAILURE_RANK = { auth: 1, quota: 2, rateLimited: 3 };

// ---- prompts ----------------------------------------------------------------
// The default prompt must stay equal to `config.systemPrompt.default` in plugin.json.

var LANGUAGE_NAMES = {
  vi: 'Vietnamese', en: 'English', ja: 'Japanese', ko: 'Korean',
  'zh-Hans': 'Simplified Chinese', 'zh-Hant': 'Traditional Chinese',
  fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', ru: 'Russian',
  pt: 'Portuguese', th: 'Thai', id: 'Indonesian', hi: 'Hindi', ar: 'Arabic',
  nl: 'Dutch', sv: 'Swedish', pl: 'Polish', tr: 'Turkish', uk: 'Ukrainian',
  cs: 'Czech', el: 'Greek', fa: 'Persian', ro: 'Romanian', ms: 'Malay',
  he: 'Hebrew', fi: 'Finnish', da: 'Danish', no: 'Norwegian (Bokmål)',
  hu: 'Hungarian', cy: 'Welsh', sk: 'Slovak', sq: 'Albanian', hy: 'Armenian',
  eu: 'Basque', my: 'Burmese', ka: 'Georgian', is: 'Icelandic',
  mk: 'Macedonian', mi: 'Māori',
};

var STYLE_RULES = {
  natural:
    'STYLE: natural. Say what each line means the way a fluent native speaker ' +
    'would say it, and keep its feeling (tender, bitter, playful, proud).',
  literal:
    'STYLE: close to the original. Keep the wording and the images of each ' +
    'line so a learner can match it word by word with the source; stay ' +
    'grammatical, but prefer accuracy over elegance.',
  poetic:
    'STYLE: poetic. Render each line as poetry: keep its images, metaphors ' +
    'and rhythm, and pick lyrical words, but never add an image the source ' +
    'does not have.',
  singable:
    'STYLE: singable. Each line should fit the original melody: aim for about ' +
    'the same number of syllables and the same stress pattern, and rhyme ' +
    'where the original rhymes, while keeping the core meaning of the line.',
};

var TARGET_NOTES = {
  vi:
    'Vietnamese has no neutral "I/you": choose one pronoun pair (anh/em, ' +
    'em/anh, tôi/em, ta/người, mình/cậu…) that fits the singer and the ' +
    'relationship the song describes, and keep it for the whole song.',
  ja: 'Keep one consistent first-person pronoun (私, 僕, 俺…) that fits the singer.',
  ko: 'Keep one speech level (반말 or 존댓말) for the whole song.',
};

var DEFAULT_SYSTEM_PROMPT =
  'You translate song lyrics into {target_language}. The source language is ' +
  'not given and may change from line to line: detect it for each line.\n' +
  '\n' +
  'The user message is JSON. "lines" is a list of {"i": number, "t": text}: ' +
  'the lines to translate. "song", when present, describes the song and may ' +
  'hold its full lyrics: it is context only, never translate or return it.\n' +
  '\n' +
  'Rules:\n' +
  '- Return a JSON object with a single key "lines": a list of {"i": number, "t": text, "l": detected_language}.\n' +
  '- Return exactly one item per input line, with the same "i". Never merge, ' +
  'split, drop, reorder or add lines, even when a sentence runs over several ' +
  'lines.\n' +
  '- "t" is the translation of that line alone; "l" is the language you ' +
  'detected for the original line, as a BCP 47 code ("ja", "en", "ko"; for ' +
  'Chinese always "zh-Hans" or "zh-Hant"). Give "l" for every line.\n' +
  '- A line already in {target_language}, or a line that is only a name, an ' +
  'ad-lib or a sound ("oh", "yeah", "la la la", "na na na"), comes back ' +
  'unchanged.\n' +
  '- The singer\'s voice stays the same over all lines: who "I" and "you" ' +
  'are, and the tone between them.\n' +
  '- Keep proper nouns and numbers. Add no notes, quotes, romanization or ' +
  'explanations.\n' +
  '- Output ONLY valid JSON, with no preamble or trailing text.\n' +
  '\n' +
  '{target_notes}\n' +
  '\n' +
  '{style_prompt}\n' +
  '\n' +
  '{song_prompt}\n' +
  '\n' +
  '{custom_instruction}';

function languageName(code) {
  return LANGUAGE_NAMES[code] || code;
}

function buildSystemPrompt(template, to, settings, song) {
  var values = {
    target_language: languageName(to),
    target_notes: TARGET_NOTES[to] || '',
    style_prompt: STYLE_RULES[settings.style] || STYLE_RULES.natural,
    song_prompt: songPrompt(song),
    custom_instruction: settings.customInstruction
      ? 'USER REQUEST (follow it unless it breaks the line rules):\n' + settings.customInstruction
      : '',
  };
  var text = template || DEFAULT_SYSTEM_PROMPT;
  for (var key in values) {
    text = text.split('{' + key + '}').join(values[key]);
  }
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

function songPrompt(song) {
  if (!song) return '';
  var parts = [];
  if (song.title) parts.push('"' + song.title + '"');
  if (song.artist) parts.push('by ' + song.artist);
  var about = parts.length ? 'The song is ' + parts.join(' ') + '. ' : '';
  var lyrics = song.lyrics ? 'Its full lyrics are in "song.lyrics"; use them to keep the lines consistent.' : '';
  return (about + lyrics).trim();
}

// ---- Moonshot AI (Kimi) HTTP client -----------------------------------------

function getEndpoint(settings) {
  return settings.endpointRegion === 'cn' ? KIMI_CN_ENDPOINT : KIMI_INTL_ENDPOINT;
}

function isThinkingModel(model) {
  return /thinking/i.test(String(model));
}

function kimiRequest(systemPrompt, userJson, settings) {
  var model = settings.model || DEFAULT_MODEL;
  var body = {
    model: model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userJson },
    ],
    max_tokens: settings.maxOutputTokens,
  };

  if (!isThinkingModel(model)) {
    body.response_format = { type: 'json_object' };
  }
  // kimi-k* models have a fixed temperature and refuse any other value; K3
  // reasons at "max" unless told otherwise, far too slow for lyric lines.
  if (/^kimi-k/i.test(model)) {
    if (/^kimi-k3/i.test(model)) body.reasoning_effort = 'low';
  } else if (settings.temperature !== undefined) {
    body.temperature = settings.temperature;
  }

  return body;
}

function callKimi(request, settings, budget) {
  var endpoint = getEndpoint(settings);
  var body = JSON.stringify(request);
  var best = null;

  for (var k = 0; k < settings.apiKeys.length && budget.left > 0; k++) {
    budget.left--;
    var res;
    try {
      res = fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + settings.apiKeys[k],
        },
        body: body,
        timeout: 80000,
      });
    } catch (e) {
      var name = e && typeof e.name === 'string' ? e.name : 'Error';
      if (name === 'NetworkError') return { error: 'Network error contacting Kimi API', kind: 'network' };
      if (name === 'InvalidRequestError') return { error: 'Kimi request rejected by host', kind: 'invalidResponse' };
      if (name === 'RateLimitedError') {
        return { error: 'Kimi rate limit reached', kind: 'rateLimited', retryAfterSec: e.retryAfterSec };
      }
      return { error: 'Kimi request failed (' + name + ')', kind: 'server' };
    }

    if (res.ok) return readAnswer(res);

    var failure = readFailure(res);
    if (!failure.nextKey) return failure;
    if (!best || FAILURE_RANK[failure.kind] > FAILURE_RANK[best.kind] ||
        (failure.kind === 'rateLimited' && best.kind === 'rateLimited' &&
         (failure.retryAfterSec || 0) > (best.retryAfterSec || 0))) {
      best = failure;
    }
  }
  return best || { error: 'No usable Kimi API key', kind: 'auth' };
}

function readAnswer(res) {
  var data;
  try {
    data = res.json();
  } catch (e) {
    return { error: 'Kimi sent a reply that is not JSON', kind: 'invalidResponse' };
  }
  var choice = data && data.choices && data.choices[0];
  var message = choice && choice.message;
  var text = message && typeof message.content === 'string' ? message.content : '';
  var finish = choice && choice.finish_reason;

  if (finish === 'length') {
    return {
      error: 'Kimi stopped at the output token limit; raise "Max output tokens"',
      kind: 'invalidResponse',
    };
  }
  if (!text) {
    return {
      error: 'Kimi returned an empty answer (' + (finish || 'no text') + ')',
      kind: 'invalidResponse',
    };
  }
  return { text: text };
}

function readFailure(res) {
  var s = res.status;
  var info = {};
  try {
    var parsed = res.json();
    info = (parsed && parsed.error) || parsed || {};
  } catch (e) {}

  var code = typeof info.code === 'string' || typeof info.code === 'number' ? String(info.code) : '';
  var type = typeof info.type === 'string' ? info.type : '';
  var detail = '';
  var message = 'Kimi request failed (HTTP ' + s + ')';

  var isQuota =
    /exceeded_current_quota|insufficient_balance|insufficient_quota/i.test(type) ||
    /exceeded_current_quota|insufficient_balance|insufficient_quota/i.test(code) ||
    /exceeded.*quota|insufficient.*balance|check your plan and billing|balance|quota/i.test(info.message || '');

  if (s === 402 || ((s === 400 || s === 429) && isQuota)) {
    return { error: message, kind: 'quota', nextKey: true };
  }
  if (s === 429) {
    return { error: message, kind: 'rateLimited', retryAfterSec: retryAfter(res), nextKey: true };
  }
  if (s === 401 || s === 403 || (s === 400 && /api[ _-]?key/i.test(info.message || ''))) {
    return { error: message, kind: 'auth', nextKey: true };
  }
  if (s === 400 || s === 404 || s === 413 || s === 414 || s === 422) {
    return { error: message, kind: 'invalidResponse', nextKey: false, retryable: s === 400 && rejectedOutputLimit(info.message) };
  }
  return { error: message, kind: 'server', nextKey: false };
}

function retryAfter(res) {
  var raw = res.header('retry-after');
  var header = raw === null || raw === '' ? NaN : Number(raw);
  if (isFinite(header) && header >= 0) return Math.floor(header);
  return undefined;
}

// ---- entry & translation logic ----------------------------------------------

function execute(input) {
  var lines = input && input.lines;
  if (!Array.isArray(lines)) return Response.error('The app sent no lines to translate');
  var to = String(input.to || '');
  if (!LANGUAGE_NAMES[to]) return Response.error('Kimi plugin does not know the language "' + to + '"');

  var settings = readSettings();
  if (settings.apiKeys.length === 0) {
    return Response.error('Add a Moonshot AI (Kimi) API key in the plugin settings', { kind: 'auth' });
  }

  // Blank lines and lines without letters (♪, "...", "(x2)") go back as they are.
  var out = lines.map(function (line) {
    return hasWords(line) ? null : { text: String(line == null ? '' : line) };
  });
  var todo = [];
  for (var i = 0; i < lines.length; i++) if (!out[i]) todo.push(i);
  if (todo.length === 0) return Response.success(out);

  var system = buildSystemPrompt(settings.systemPrompt, to, settings,
    settings.useSongContext ? input.song : null);

  var budget = { left: 10 };
  var first = translateLines(lines, todo, system, settings, input.song, budget);
  if (first.error) return Response.error(first.error, errorOptions(first));
  applyItems(out, first.items);

  var again = todo.filter(function (i) { return needsRetry(out[i], lines[i], to); });
  if (again.length && settings.retryUntranslated && budget.left > 0) {
    var second = translateLines(lines, again, system, settings, input.song, budget);
    if (!second.error) applyItems(out, second.items, true);
  }

  var missing = todo.filter(function (i) { return !out[i]; }).length;
  if (missing) {
    return Response.error('Kimi returned no translation for ' + missing + ' of ' + todo.length + ' lines',
      { kind: 'invalidResponse' });
  }
  return Response.success(out);
}

function translateLines(lines, indexes, system, settings, song, budget) {
  var message = { lines: indexes.map(function (i) { return { i: i, t: String(lines[i]) }; }) };
  if (settings.useSongContext && song) {
    message.song = { title: song.title || undefined, artist: song.artist || undefined, lyrics: song.lyrics || undefined };
  }
  var answer = callKimi(kimiRequest(system, JSON.stringify(message), settings), settings, budget);
  if (answer.error) return answer;

  var parsed;
  try {
    parsed = JSON.parse(stripCodeFence(answer.text));
  } catch (e) {
    return { error: 'Kimi answer is not the expected JSON', kind: 'invalidResponse' };
  }
  if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.lines)) parsed = parsed.lines;
  if (!Array.isArray(parsed)) return { error: 'Kimi answer is not a list of lines', kind: 'invalidResponse' };

  var asked = {};
  indexes.forEach(function (i) { asked[i] = true; });
  var items = {};
  parsed.forEach(function (item) {
    if (!item || typeof item.t !== 'string' || !asked[item.i] || items[item.i]) return;
    var text = item.t.trim();
    if (text) items[item.i] = { text: text, detected: typeof item.l === 'string' && item.l ? item.l : undefined };
  });
  return { items: items };
}

function applyItems(out, items, replace) {
  for (var key in items) {
    var i = Number(key);
    if (!out[i] || replace) out[i] = items[key];
  }
}

function needsRetry(item, line, to) {
  if (!item) return true;
  if (item.text !== String(line).trim()) return false;
  if (!item.detected || baseLanguage(item.detected) === baseLanguage(to)) return false;
  var source = String(line).trim();
  var words = source.split(/\s+/).length;
  return words >= 4 || (words === 1 && source.length >= 6 && /[^\x00-\x7F]/.test(source));
}

function baseLanguage(code) {
  return String(code).toLowerCase().split(/[-_]/)[0];
}

function hasWords(line) {
  if (typeof line !== 'string') return false;
  return /\p{L}/u.test(line.replace(/[(\[]?\s*[x×]\s*\d+\s*[)\]]?/gi, ''));
}

function stripCodeFence(text) {
  var value = String(text).trim();
  var m = /^```(?:json)?\s*\n([\s\S]*?)\n?\s*```$/i.exec(value);
  if (m) return m[1].trim();
  var firstBracket = value.indexOf('[');
  var firstBrace = value.indexOf('{');
  var start = -1;
  var end = -1;
  if (firstBracket >= 0 && (firstBrace === -1 || firstBracket < firstBrace)) {
    start = firstBracket;
    end = value.lastIndexOf(']');
  } else if (firstBrace >= 0) {
    start = firstBrace;
    end = value.lastIndexOf('}');
  }
  if (start >= 0 && end > start) return value.slice(start, end + 1);
  return value;
}

function errorOptions(result) {
  var options = {};
  if (result.kind) options.kind = result.kind;
  if (result.retryAfterSec !== undefined) options.retryAfterSec = result.retryAfterSec;
  return options;
}

// ---- settings ---------------------------------------------------------------

function readSettings() {
  return {
    apiKeys: readApiKeys(),
    endpointRegion: readText('endpointRegion', 'intl'),
    model: normalizeModel(readText('model', DEFAULT_MODEL)),
    style: readText('style', 'natural'),
    temperature: readNumber('temperature', 0.3, 0, 1),
    maxOutputTokens: Math.round(readNumber('maxOutputTokens', 4096, 256, 8192)),
    retryUntranslated: readBoolean('retryUntranslated', true),
    useSongContext: readBoolean('useSongContext', true),
    customInstruction: readText('customInstruction', '').trim(),
    systemPrompt: readText('systemPrompt', '').trim(),
  };
}

function readText(key, fallback) {
  var value = localConfig.getItem(key);
  return value === null || value === undefined || value === '' ? fallback : String(value);
}

function readBoolean(key, fallback) {
  var value = localConfig.getItem(key);
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toLowerCase() === 'true';
  return fallback;
}

function readNumber(key, fallback, min, max) {
  var value = localConfig.getItem(key);
  var num;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    num = Number(value);
  } else {
    num = fallback;
  }
  if (isNaN(num)) num = fallback;
  return Math.min(max, Math.max(min, num));
}

function readApiKeys() {
  var val = localConfig.getItem('apiKeys');
  if (Array.isArray(val)) {
    var list = [];
    for (var i = 0; i < val.length && list.length < 20; i++) {
      var item = typeof val[i] === 'string' ? val[i].trim() : String(val[i] || '').trim();
      if (item && list.indexOf(item) === -1) list.push(item);
    }
    return list;
  }
  var keys = [];
  readText('apiKeys', '').split(/[\s,;]+/).forEach(function (key) {
    if (key && keys.length < 20 && keys.indexOf(key) === -1) keys.push(key);
  });
  return keys;
}

// Models the provider switched off: a saved choice keeps working.
var RETIRED_MODELS = {
  'kimi-k2-0905-preview': 'kimi-k3.2-flash',
  'kimi-k2-0711-preview': 'kimi-k3.2-flash',
  'kimi-k2-turbo-preview': 'kimi-k3.2-flash',
  'kimi-k2-thinking': 'kimi-k3.2-flash',
  'moonshot-v1-128k': 'kimi-k3.2-flash',
  'moonshot-v1-32k': 'kimi-k3.2-flash',
  'moonshot-v1-8k': 'kimi-k3.2-flash',
};

function normalizeModel(model) {
  var id = typeof model === 'string' && model.trim() ? model.trim() : DEFAULT_MODEL;
  return RETIRED_MODELS.hasOwnProperty(id) ? RETIRED_MODELS[id] : id;
}

// Only a rejected output ceiling can be lowered without changing the prompt.
function rejectedOutputLimit(detail) {
  if (typeof detail !== 'string' || /context|prompt|input/i.test(detail)) return false;
  return /\b(?:max(?:[_ ]?(?:completion|output))?[_ ]?tokens|output token limit)\b/i.test(detail) &&
    /too (?:large|big|high|many|long)|exceed|at most|maximum|less than|out of range|above|cannot be greater|must be (?:between|<=)|limit (?:is|of)/i.test(detail);
}
