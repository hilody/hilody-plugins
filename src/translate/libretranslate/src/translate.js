// Entry of the LibreTranslate lyrics translator (`translate` plugin type).
//
// execute({lines, to, song?}) -> Response.success([{text, detected?}]), one
// item per input line, in order.
// Supports LibreTranslate v1 batch array `q` (returning `translatedText: [...]`)
// as well as single-string `q` fallback for servers returning a string.
load('languages.js');

var FAILURE_RANK = { auth: 1, quota: 2, rateLimited: 3 };
var MAX_HTTP_SENDS = 10;

function execute(input) {
  var lines = input && input.lines;
  if (!Array.isArray(lines)) {
    return Response.error('The app sent no lines to translate', { kind: 'invalidResponse' });
  }

  var settings = readSettings();
  var target = targetLang(String(input.to || ''));
  if (!target) {
    return Response.error('LibreTranslate cannot translate into "' + input.to + '"', { kind: 'invalidResponse' });
  }

  if (!settings.rawServerUrl) {
    return Response.error('Configure your LibreTranslate Server URL in the plugin settings', { kind: 'auth' });
  }
  var endpoint = buildEndpoint(settings.rawServerUrl);
  if (!endpoint) {
    return Response.error('Invalid LibreTranslate Server URL: must be a valid https:// URL', { kind: 'invalidResponse' });
  }

  // Preserve blank lines and symbol-only lines (♪, "...", "(x2)") verbatim without sending.
  var out = lines.map(function (line) {
    return hasWords(line) ? null : { text: String(line == null ? '' : line) };
  });
  var todo = [];
  for (var i = 0; i < lines.length; i++) {
    if (!out[i]) todo.push(i);
  }
  if (todo.length === 0) return Response.success(out);

  var todoLines = todo.map(function (idx) {
    return String(lines[idx]);
  });

  var budget = { left: MAX_HTTP_SENDS };
  var keys = settings.apiKeys.length > 0 ? settings.apiKeys : [null];

  var batch = translateWithFallback(endpoint, todoLines, target, keys, budget);
  if (batch.error) {
    return Response.error(batch.error, batch.options || {});
  }

  for (var k = 0; k < todo.length; k++) {
    out[todo[k]] = batch.items[k];
  }
  return Response.success(out);
}

/**
 * Translates [todoLines] using batch array `q` first, falling back to single-string `q`
 * if the server responds with a single string or rejects array `q`.
 */
function translateWithFallback(endpoint, todoLines, target, keys, budget) {
  var first = postTranslate(endpoint, todoLines, target, keys, 0, budget);

  // If server explicitly rejects array `q` with HTTP 400, retry once as newline-joined string.
  if (first.error) {
    if (first.arrayRejected && todoLines.length >= 1 && budget.left > 0) {
      return translateAsSingleString(endpoint, todoLines, target, keys, first.keyIndex || 0, budget);
    }
    return first;
  }

  var data = first.data;
  var translated = data && data.translatedText;

  // Standard LibreTranslate batch array response.
  if (Array.isArray(translated)) {
    if (translated.length !== todoLines.length) {
      return {
        error: 'LibreTranslate returned ' + translated.length + ' translations for ' + todoLines.length + ' lines',
        options: { kind: 'invalidResponse' },
      };
    }
    var items = [];
    for (var i = 0; i < translated.length; i++) {
      if (typeof translated[i] !== 'string') {
        return {
          error: 'LibreTranslate returned a non-string translation item',
          options: { kind: 'invalidResponse' },
        };
      }
      items.push(makeItem(translated[i], extractDetected(data.detectedLanguage, i)));
    }
    return { items: items };
  }

  // Server returned a single string for `translatedText`.
  if (typeof translated === 'string') {
    var parsedString = parseSingleStringResult(translated, todoLines.length, data.detectedLanguage);
    if (parsedString) return { items: parsedString };

    // Line count did not match when array `q` returned a string; retry with single-string `q`.
    if (budget.left > 0) {
      return translateAsSingleString(endpoint, todoLines, target, keys, first.keyIndex || 0, budget);
    }
    return {
      error: 'LibreTranslate returned a single string that did not match the ' + todoLines.length + ' input lines',
      options: { kind: 'invalidResponse' },
    };
  }

  return {
    error: 'LibreTranslate returned an unexpected response without translatedText',
    options: { kind: 'invalidResponse' },
  };
}

/**
 * Fallback for LibreTranslate servers that require a single string `q`.
 * Sends lines joined with `\n`, then falls back to line-by-line if line counts mismatch
 * and the HTTP send budget allows it.
 */
function translateAsSingleString(endpoint, todoLines, target, keys, startKeyIndex, budget) {
  var joined = todoLines.join('\n');
  var res = postTranslate(endpoint, joined, target, keys, startKeyIndex, budget);
  if (res.error) return res;

  var data = res.data;
  var translated = data && data.translatedText;
  if (typeof translated === 'string') {
    var parsed = parseSingleStringResult(translated, todoLines.length, data.detectedLanguage);
    if (parsed) return { items: parsed };
  } else if (Array.isArray(translated) && translated.length === todoLines.length) {
    var arrItems = [];
    for (var a = 0; a < translated.length; a++) {
      if (typeof translated[a] !== 'string') {
        return {
          error: 'LibreTranslate returned a non-string translation item',
          options: { kind: 'invalidResponse' },
        };
      }
      arrItems.push(makeItem(translated[a], extractDetected(data.detectedLanguage, a)));
    }
    return { items: arrItems };
  }

  // If newline-joined count mismatched and we have budget for per-line calls, translate one by one.
  if (todoLines.length > 1 && budget.left >= todoLines.length) {
    var perLine = [];
    var keyIdx = res.keyIndex || startKeyIndex || 0;
    for (var j = 0; j < todoLines.length; j++) {
      var single = postTranslate(endpoint, todoLines[j], target, keys, keyIdx, budget);
      if (single.error) return single;
      keyIdx = single.keyIndex || keyIdx;
      var sData = single.data;
      var sText = sData && sData.translatedText;
      if (Array.isArray(sText) && sText.length === 1 && typeof sText[0] === 'string') {
        sText = sText[0];
      }
      if (typeof sText !== 'string') {
        return {
          error: 'LibreTranslate returned an unexpected single-line translation response',
          options: { kind: 'invalidResponse' },
        };
      }
      perLine.push(makeItem(sText, extractDetected(sData.detectedLanguage, 0)));
    }
    return { items: perLine };
  }

  return {
    error: 'LibreTranslate returned a string translation whose line count did not match ' + todoLines.length + ' lines',
    options: { kind: 'invalidResponse' },
  };
}

/**
 * Splits a single-string `translatedText` into [expectedCount] items if the line count matches.
 */
function parseSingleStringResult(translated, expectedCount, detectedLanguage) {
  if (expectedCount === 1) {
    return [makeItem(translated, extractDetected(detectedLanguage, 0))];
  }
  var parts = translated.split(/\r?\n/);
  if (parts.length !== expectedCount) return null;
  var items = [];
  for (var i = 0; i < parts.length; i++) {
    items.push(makeItem(parts[i], extractDetected(detectedLanguage, i)));
  }
  return items;
}

/**
 * Performs a POST to LibreTranslate `/translate`, rotating through [keys] on 401/403/429.
 */
function postTranslate(endpoint, qValue, target, keys, startKeyIndex, budget) {
  var bestFailure = null;
  var start = startKeyIndex >= 0 && startKeyIndex < keys.length ? startKeyIndex : 0;

  for (var k = start; k < keys.length && budget.left > 0; k++) {
    budget.left--;
    var key = keys[k];
    var payload = {
      q: qValue,
      source: 'auto',
      target: target,
      format: 'text',
    };
    if (key) {
      payload.api_key = key;
    }

    var res;
    try {
      res = fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
        timeout: 40000,
      });
    } catch (e) {
      var handled = classifyFetchThrow(e);
      if (!handled) throw e;
      if (!handled.retryableKey) return handled;
      bestFailure = pickBetterFailure(bestFailure, handled);
      continue;
    }

    if (res.ok) {
      var data;
      try {
        data = res.json();
      } catch (e) {
        return {
          error: 'LibreTranslate sent a reply that is not JSON',
          options: { kind: 'invalidResponse' },
        };
      }
      if (!data || typeof data !== 'object') {
        return {
          error: 'LibreTranslate sent an empty or non-object JSON reply',
          options: { kind: 'invalidResponse' },
        };
      }
      return { data: data, keyIndex: k };
    }

    var fail = classifyHttpFailure(res, keys, Array.isArray(qValue));
    fail.keyIndex = k;
    if (!fail.retryableKey) return fail;
    bestFailure = pickBetterFailure(bestFailure, fail);
  }

  return bestFailure || {
    error: 'LibreTranslate request failed: no usable API key or request budget exhausted',
    options: { kind: 'auth' },
  };
}

function classifyHttpFailure(res, keys, sentArray) {
  var detailText = '';
  try {
    var body = res.json();
    if (body && typeof body === 'object') {
      if (typeof body.error === 'string') {
        detailText = body.error;
      } else if (body.error && typeof body.error.message === 'string') {
        detailText = body.error.message;
      } else if (typeof body.message === 'string') {
        detailText = body.message;
      }
    }
  } catch (e) {}

  detailText = redactSecrets(String(detailText || '').trim(), keys).slice(0, 300);
  var message = 'LibreTranslate HTTP ' + res.status + (detailText ? ': ' + detailText : '');
  var s = res.status;

  if (s === 401 || s === 403) {
    return { error: message, options: { kind: 'auth' }, retryableKey: true };
  }
  if (s === 402) {
    return { error: message, options: { kind: 'quota' }, retryableKey: true };
  }
  if (s === 429) {
    var options = { kind: 'rateLimited' };
    var wait = retryAfter(res);
    if (wait !== undefined) options.retryAfterSec = wait;
    return { error: message, options: options, retryableKey: true };
  }
  if (s === 400 || s === 413 || s === 414 || s === 422) {
    var arrayRejected = sentArray && s === 400 && isArrayRejectionMessage(detailText);
    return {
      error: message,
      options: { kind: 'invalidResponse' },
      retryableKey: false,
      arrayRejected: arrayRejected,
    };
  }
  return { error: message, options: { kind: 'server' }, retryableKey: false };
}

function isArrayRejectionMessage(detail) {
  if (!detail) return false;
  return /\bq\b.*(string|str|list|array)|not a string|expected.*string|list.*not supported|array.*not supported/i.test(detail);
}

function classifyFetchThrow(e) {
  if (!e || !e.name) return null;
  var name = e.name;
  if (name === 'AbortError') return null;
  if (name === 'RateLimitedError') {
    var opts = { kind: 'rateLimited' };
    if (typeof e.retryAfterSec === 'number' && isFinite(e.retryAfterSec) && e.retryAfterSec >= 0) {
      opts.retryAfterSec = Math.ceil(e.retryAfterSec);
    }
    return { error: 'LibreTranslate rate limited', options: opts, retryableKey: true };
  }
  if (name === 'NetworkError') {
    return { error: 'LibreTranslate network error', options: { kind: 'network' }, retryableKey: false };
  }
  if (name === 'BlockedHostError' || name === 'NotConsentedError' ||
      name === 'InvalidRequestError' || name === 'InvalidResponseError' ||
      name === 'TooManyRequestsError') {
    var kind = name === 'InvalidResponseError' ? 'invalidResponse' : 'server';
    return { error: 'LibreTranslate ' + name + ': ' + String(e.message || ''), options: { kind: kind }, retryableKey: false };
  }
  return null;
}

function pickBetterFailure(current, candidate) {
  if (!current) return candidate;
  var curRank = FAILURE_RANK[(current.options && current.options.kind) || ''] || 0;
  var candRank = FAILURE_RANK[(candidate.options && candidate.options.kind) || ''] || 0;
  return candRank > curRank ? candidate : current;
}

function redactSecrets(text, keys) {
  if (!text || !Array.isArray(keys)) return text;
  var out = text;
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k && out.indexOf(k) !== -1) {
      out = out.split(k).join('[redacted]');
    }
  }
  return out;
}

function makeItem(text, detected) {
  var item = { text: String(text).trim() };
  if (detected !== undefined) item.detected = detected;
  return item;
}

function extractDetected(detectedLanguage, index) {
  if (!detectedLanguage) return undefined;
  var entry = Array.isArray(detectedLanguage) ? detectedLanguage[index] : detectedLanguage;
  if (!entry) return undefined;
  if (typeof entry === 'string') return detectedTag(entry);
  if (typeof entry === 'object' && typeof entry.language === 'string') {
    return detectedTag(entry.language);
  }
  return undefined;
}

/** Seconds from the `Retry-After` header (plain seconds or HTTP date). */
function retryAfter(res) {
  var raw = res.header('retry-after');
  if (raw === null || raw === undefined) return undefined;
  var trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  var num = Number(trimmed);
  if (isFinite(num) && num >= 0) return Math.ceil(num);
  var dateMs = Date.parse(trimmed);
  if (isFinite(dateMs)) {
    return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
  }
  return undefined;
}

/**
 * Validates and normalizes `serverUrl` to `<base>/translate`.
 * Requires `https://`, a valid host without user info or whitespace.
 * Strips trailing slashes and any redundant `/translate` suffix.
 */
function buildEndpoint(rawUrl) {
  var value = String(rawUrl || '').trim();
  if (!value || /[\s\u0000-\u001F\u007F]/.test(value)) return null;
  var match = /^https:\/\/([^/?#]+)(\/[^?#]*)?$/i.exec(value);
  if (!match) return null;

  var authority = match[1];
  if (!authority || authority.indexOf('@') !== -1) return null;
  // Reject bare colon or missing hostname (e.g. "https://:5000")
  if (authority.charAt(0) === ':' || authority.charAt(0) === '.') return null;

  var path = (match[2] || '').replace(/\/+$/, '');
  path = path.replace(/\/translate$/i, '').replace(/\/+$/, '');

  return 'https://' + authority + path + '/translate';
}

/** Whether [line] has a letter in any script, repeat marks like "(x2)" aside. */
function hasWords(line) {
  if (typeof line !== 'string') return false;
  return /\p{L}/u.test(line.replace(/[(\[]?\s*[x×]\s*\d+\s*[)\]]?/gi, ''));
}

function readSettings() {
  return {
    rawServerUrl: readText('serverUrl', '').trim(),
    apiKeys: readApiKeys(),
  };
}

function readText(key, fallback) {
  var value = localConfig.getItem(key);
  return value === null || value === undefined || value === '' ? fallback : String(value);
}

function readApiKeys() {
  var val = localConfig.getItem('apiKeys');
  if (Array.isArray(val)) {
    var list = [];
    for (var i = 0; i < val.length; i++) {
      var item = typeof val[i] === 'string' ? val[i].trim() : String(val[i] || '').trim();
      if (item && list.indexOf(item) === -1) list.push(item);
    }
    return list;
  }
  var keys = [];
  readText('apiKeys', '').split(/[\s,;]+/).forEach(function (key) {
    if (key && keys.indexOf(key) === -1) keys.push(key);
  });
  return keys;
}
