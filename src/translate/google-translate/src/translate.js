// Entry of the Google Translate lyrics translator (`translate.lines`).
//
// execute({lines, to, song?}) → Response.success([{text, detected?}]), one
// item per input line, in order.
// Supports:
// 1. Free Google Translate endpoint (translate.googleapis.com / translate.google.com)
//    without requiring an API key.
// 2. Google Cloud Translation API v2 if one or more API keys are provided.
load('languages.js');

var FAILURE_RANK = { auth: 1, quota: 2, rateLimited: 3 };
var FREE_HOSTS = ['translate.googleapis.com', 'translate.google.com'];
// Chinese clauses joined by ，、· stay one piece.
var HAN_RUN = /[\u3400-\u9fff\uf900-\ufaff]+(?:[，、·][\u3400-\u9fff\uf900-\ufaff]+)*/g;
// The run stops at 30.9 s: no second pass after this, so the first answer survives.
var SECOND_PASS_DEADLINE_MS = 20000;
var SECOND_PASS_TIMEOUT_MS = 5000;
// Two hosts in turn must both fit in the 30.9 s run.
var FREE_TIMEOUT_MS = 14000;

function execute(input) {
  var lines = input && input.lines;
  if (!Array.isArray(lines)) return Response.error('The app sent no lines to translate');

  var settings = readSettings();
  var target = targetLang(String(input.to || ''));
  if (!target) return Response.error('Google Translate cannot translate into "' + input.to + '"');

  // Blank lines and symbol lines without letters (♪, "...", "(x2)") go back as they are.
  var out = lines.map(function (line) {
    return (settings.keepSymbols && !hasWords(line)) ? { text: String(line == null ? '' : line) } : null;
  });

  var todo = [];
  for (var i = 0; i < lines.length; i++) {
    if (!out[i]) todo.push(i);
  }
  if (todo.length === 0) return Response.success(out);

  var todoLines = todo.map(function (idx) {
    return String(lines[idx] == null ? '' : lines[idx]);
  });

  var response;
  if (settings.apiKeys && settings.apiKeys.length > 0) {
    response = translateCloud(todoLines, target, settings.apiKeys);
  } else {
    response = translateFree(todoLines, target, settings.serviceHost);
  }

  if (!response || response.ok === false || response.error) return response;

  var translations = response.data !== undefined ? response.data : response.ok;
  for (var k = 0; k < todo.length; k++) {
    out[todo[k]] = translations[k];
  }

  return Response.success(out);
}

/** Translates via the free Google Translate web endpoint. */
function translateFree(lines, targetLangCode, serviceHost) {
  var started = Date.now();
  var host = serviceHost || FREE_HOSTS[0];
  var result = requestFree(host, lines, targetLangCode);
  // Whatever one host refuses, the other may still answer.
  for (var h = 0; h < FREE_HOSTS.length && !Array.isArray(result); h++) {
    if (FREE_HOSTS[h] === serviceHost || FREE_HOSTS[h] === host) continue;
    var other = requestFree(FREE_HOSTS[h], lines, targetLangCode);
    if (Array.isArray(other)) {
      host = FREE_HOSTS[h];
      result = other;
    }
  }
  if (!Array.isArray(result)) return result;
  if (result.some(function (item) { return !item || typeof item.text !== 'string' || item.text.trim() === ''; })) return Response.error('Google Translate returned a line without a translation', { kind: 'invalidResponse' });
  if (Date.now() - started <= SECOND_PASS_DEADLINE_MS) translateLeftovers(host, lines, result, targetLangCode);
  return Response.success(result);
}

/**
 * Google detects one language per line: Chinese inside a line that is mostly
 * something else comes back as it was. Send those parts once more, as Chinese.
 */
function translateLeftovers(host, lines, results, targetLangCode) {
  if (/^(zh|ja|ko)/.test(targetLangCode)) return; // Han characters belong there
  var pieces = [];
  var lineNumbers = [];
  for (var i = 0; i < results.length; i++) {
    var text = results[i].text;
    // kana or a Japanese line: its kanji is not Chinese
    if (/[\u3040-\u30ff]/.test(lines[i] + text) || results[i].detected === 'ja') continue;
    var found = text.match(HAN_RUN) || [];
    for (var j = 0; j < found.length; j++) {
      pieces.push(found[j]);
      lineNumbers.push(i);
    }
  }
  if (!pieces.length) return;
  var second = requestFree(host, pieces, targetLangCode, 'zh-CN', SECOND_PASS_TIMEOUT_MS);
  if (!Array.isArray(second)) return; // the first answer is still good
  var rest = {};
  for (var k = 0; k < pieces.length; k++) {
    var n = lineNumbers[k];
    if (rest[n] === undefined) {
      rest[n] = results[n].text;
      results[n].text = '';
    }
    var at = rest[n].indexOf(pieces[k]);
    results[n].text = joinWords(joinWords(results[n].text, rest[n].slice(0, at)), second[k].text || pieces[k]);
    rest[n] = rest[n].slice(at + pieces[k].length);
  }
  for (var line in rest) results[line].text = joinWords(results[line].text, rest[line]);
}

// Chinese is written without spaces: "love爱you" must not come back glued.
// Han, kana, Thai, Burmese, Lao and Khmer take none.
var WORD_END = /(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Myanmar}\p{Script=Lao}\p{Script=Khmer}])[\p{L}\p{M}\p{N}]$/u;
var WORD_START = /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Myanmar}\p{Script=Lao}\p{Script=Khmer}])[\p{L}\p{N}]/u;
function joinWords(left, right) {
  return WORD_END.test(left) && WORD_START.test(right) ? left + ' ' + right : left + right;
}

function requestFree(host, lines, targetLangCode, sourceLangCode, timeoutMs) {
  var url = 'https://' + host + '/translate_a/t?client=gtx&sl=' + (sourceLangCode || 'auto') +
    '&tl=' + encodeURIComponent(targetLangCode);
  var body = lines.map(function (line) {
    return 'q=' + encodeURIComponent(line);
  }).join('&');

  var res;
  try {
    res = fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded;charset=utf-8',
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      body: body,
      timeout: timeoutMs || FREE_TIMEOUT_MS,
    });
  } catch (e) {
    return Response.error('Google Translate could not be reached', { kind: 'network' });
  }

  if (!res.ok) return failure(res, 'Google Translate');

  var data;
  try {
    data = res.json();
  } catch (e) {
    return Response.error('Google Translate sent a reply that is not JSON', { kind: 'invalidResponse' });
  }

  if (!Array.isArray(data) || data.length !== lines.length) {
    return Response.error('Google Translate returned ' + (Array.isArray(data) ? data.length : 'no') +
      ' translations for ' + lines.length + ' lines', { kind: 'invalidResponse' });
  }

  var results = [];
  for (var i = 0; i < lines.length; i++) {
    var item = data[i];
    var transText = Array.isArray(item) ? item[0] : (typeof item === 'string' ? item : '');
    var detected = Array.isArray(item) ? item[1] : undefined;
    if (typeof transText !== 'string' || transText.trim() === '') {
      return null;
    }
    results.push({
      text: decodeHtml(transText.trim()),
      detected: detectedTag(detected),
    });
  }
  return results;
}

/** Translates via Google Cloud Translation API v2 with automatic key rotation. */
function translateCloud(lines, targetLangCode, apiKeys) {
  var url = 'https://translation.googleapis.com/language/translate/v2';
  var body = JSON.stringify({
    q: lines,
    target: targetLangCode,
    format: 'text',
  });

  var bestFailure = null;

  for (var k = 0; k < apiKeys.length; k++) {
    var key = apiKeys[k];
    var res = fetch(url, {
      method: 'POST',
      headers: {
        'x-goog-api-key': key,
        'content-type': 'application/json',
      },
      body: body,
      timeout: 25000,
    });

    if (res.ok) {
      var data;
      try {
        data = res.json();
      } catch (e) {
        return Response.error('Google Cloud Translation sent a reply that is not JSON', { kind: 'invalidResponse' });
      }
      var list = data && data.data && data.data.translations;
      if (!Array.isArray(list) || list.length !== lines.length) {
        return Response.error('Google Cloud Translation returned ' + (Array.isArray(list) ? list.length : 'no') +
          ' translations for ' + lines.length + ' lines', { kind: 'invalidResponse' });
      }
      var results = [];
      for (var i = 0; i < lines.length; i++) {
        var item = list[i];
        if (!item || typeof item.translatedText !== 'string' || item.translatedText.trim() === '') {
          return Response.error('Google Cloud Translation returned a line without a translation', { kind: 'invalidResponse' });
        }
        results.push({
          text: decodeHtml(item.translatedText.trim()),
          detected: detectedTag(item.detectedSourceLanguage),
        });
      }
      return Response.success(results);
    }

    var fail = failure(res, 'Google Cloud Translation');
    var isKeyError = res.status === 401 || res.status === 403 || res.status === 429 || res.status === 400;
    if (!isKeyError) return fail;
    if (!bestFailure || FAILURE_RANK[fail.kind] > (FAILURE_RANK[bestFailure.kind] || 0)) {
      bestFailure = fail;
    }
  }

  return bestFailure || Response.error('All Google Cloud Translation API keys failed', { kind: 'auth' });
}

/** Maps HTTP errors to standard host error kinds. */
function failure(res, prefix) {
  var name = prefix || 'Google Translate';
  var detail = '';
  try {
    var data = res.json();
    if (data && data.error) {
      detail = ': ' + String(data.error.message || data.error).slice(0, 300);
    } else if (data && data.message) {
      detail = ': ' + String(data.message).slice(0, 300);
    }
  } catch (e) {}

  var message = name + ' HTTP ' + res.status + detail;
  var s = res.status;
  if (s === 401 || s === 403) return Response.error(message, { kind: 'auth' });
  if (s === 429) {
    var options = { kind: 'rateLimited' };
    var wait = retryAfter(res);
    if (wait !== undefined) options.retryAfterSec = wait;
    return Response.error(message, options);
  }
  if (s === 400 || s === 413 || s === 414) return Response.error(message, { kind: 'invalidResponse' });
  return Response.error(message, { kind: 'server' });
}

/** Seconds from the `Retry-After` header, when it is a plain number. */
function retryAfter(res) {
  var raw = res.header('retry-after');
  var value = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  return value >= 0 ? Math.ceil(value) : undefined;
}

/** Whether [line] has a letter in any script, repeat marks like "(x2)" aside. */
function hasWords(line) {
  if (typeof line !== 'string') return false;
  return /\p{L}/u.test(line.replace(/[(\[]?\s*[x×]\s*\d+\s*[)\]]?/gi, ''));
}

/** Decodes common HTML entities returned by translation engines. */
function decodeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/&nbsp;/g, ' ');
}

function readSettings() {
  return {
    serviceHost: readText('serviceHost', 'translate.googleapis.com'),
    apiKeys: readApiKeys(),
    keepSymbols: readBoolean('keepSymbols', true),
  };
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
