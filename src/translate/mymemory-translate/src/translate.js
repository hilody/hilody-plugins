// Entry of the MyMemory lyrics translator (`translate` plugin type).
//
// execute({lines, to, song?}) -> Response.success([{text, detected?}]), one
// item per input line, in order.
// Uses MyMemory Translation API (https://api.mymemory.translated.net/get).
// Works out of the box without an API key (5,000 chars/day) or with an optional
// email address (`de` parameter) for up to 50,000 chars/day.
load('languages.js');

var API_URL = 'https://api.mymemory.translated.net/get';
var MAX_HTTP_SENDS = 10;
var MAX_BATCH_BYTES = 480;
var MAX_BATCH_CHARS = 480;

function execute(input) {
  var lines = input && input.lines;
  if (!Array.isArray(lines)) return Response.error('The app sent no lines to translate');

  var settings = readSettings();
  var targetHilody = String(input.to || '');
  var target = targetLang(targetHilody);
  if (!target) return Response.error('MyMemory Translate cannot translate into "' + input.to + '"');

  var sourceCode = sourceLang(settings.sourceLanguage);
  var explicitSourceHilody = sourceCode === 'autodetect' ? undefined : settings.sourceLanguage;

  // Empty/whitespace-only lines are always returned unchanged without API calls.
  // Symbol-only lines without letters (♪, "...", "(x2)") are also kept when keepSymbols is on.
  var out = new Array(lines.length);
  var todo = [];
  for (var i = 0; i < lines.length; i++) {
    var original = String(lines[i] == null ? '' : lines[i]);
    if (!original.trim() || (settings.keepSymbols && !hasWords(original))) {
      out[i] = { text: original };
    } else {
      out[i] = null;
      todo.push({
        idx: i,
        original: original,
        clean: sanitizeLine(original),
      });
    }
  }

  if (todo.length === 0) return Response.success(out);

  // If the user explicitly configured the same source and target language, return as-is.
  if (sourceCode !== 'autodetect' && sourceCode === target) {
    for (var s = 0; s < todo.length; s++) {
      out[todo[s].idx] = makeItem(todo[s].original, targetHilody);
    }
    return Response.success(out);
  }

  // Pack lines into chunks within MyMemory's 500-byte / 500-char limit while
  // staying within Hilody's 10 HTTP sends per call limit.
  var batches = buildBatches(todo, true);
  if (batches.length > MAX_HTTP_SENDS) {
    batches = buildBatches(todo, false);
  }
  if (batches.length > MAX_HTTP_SENDS) {
    return Response.error(
      'MyMemory Translate needs ' + batches.length + ' requests, exceeding the ' + MAX_HTTP_SENDS + '-request limit per call',
      { kind: 'invalidResponse' }
    );
  }

  var budget = { used: 0, max: MAX_HTTP_SENDS };

  for (var b = 0; b < batches.length; b++) {
    var futureBatches = batches.length - 1 - b;
    var batchRes = translateBatch(
      batches[b],
      sourceCode,
      target,
      targetHilody,
      explicitSourceHilody,
      settings,
      budget,
      futureBatches
    );
    if (batchRes.ok === false) return batchRes;
    for (var k = 0; k < batches[b].length; k++) {
      out[batches[b][k].idx] = batchRes.items[k];
    }
  }

  return Response.success(out);
}

/**
 * Packs todo items into batches whose newline-joined query fits within
 * MAX_BATCH_BYTES (when useByteLimit is true) and MAX_BATCH_CHARS.
 */
function buildBatches(items, useByteLimit) {
  var batches = [];
  var current = [];
  var currentBytes = 0;
  var currentChars = 0;

  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    var itemBytes = utf8ByteLength(item.clean);
    var itemChars = item.clean.length;

    if (current.length === 0) {
      current.push(item);
      currentBytes = itemBytes;
      currentChars = itemChars;
      continue;
    }

    var nextBytes = currentBytes + 1 + itemBytes;
    var nextChars = currentChars + 1 + itemChars;
    var fitsChars = nextChars <= MAX_BATCH_CHARS;
    var fitsBytes = !useByteLimit || nextBytes <= MAX_BATCH_BYTES;

    if (fitsChars && fitsBytes) {
      current.push(item);
      currentBytes = nextBytes;
      currentChars = nextChars;
    } else {
      batches.push(current);
      current = [item];
      currentBytes = itemBytes;
      currentChars = itemChars;
    }
  }

  if (current.length > 0) batches.push(current);
  return batches;
}

/** Translates one batch of items, splitting on line-count mismatch if budget allows. */
function translateBatch(batch, sourceCode, targetCode, targetHilody, explicitSourceHilody, settings, budget, futureBatches) {
  // Single line longer than MyMemory's 500-char limit: split into segments.
  if (batch.length === 1 && batch[0].clean.length > MAX_BATCH_CHARS) {
    return translateLongLine(batch[0], sourceCode, targetCode, targetHilody, explicitSourceHilody, settings, budget, futureBatches);
  }

  if (budget.used >= budget.max) {
    return Response.error('MyMemory Translate exceeded the maximum HTTP requests per call', { kind: 'invalidResponse' });
  }
  budget.used++;

  var query = batch.map(function (it) { return it.clean; }).join('\n');
  var res = callMyMemory(query, sourceCode, targetCode, settings);
  if (res.ok === false) return res;

  if (res.sameLanguage) {
    var sameItems = [];
    for (var s = 0; s < batch.length; s++) {
      sameItems.push(makeItem(batch[s].original, targetHilody));
    }
    return { items: sameItems };
  }

  var detected = res.detected || explicitSourceHilody;

  if (batch.length === 1) {
    return {
      items: [makeItem(decodeHtml(res.text.trim()), detected)],
    };
  }

  var parts = splitTranslatedLines(res.text, batch.length);
  if (parts.length === batch.length) {
    var mapped = [];
    for (var i = 0; i < batch.length; i++) {
      mapped.push(makeItem(decodeHtml(parts[i].trim()), detected));
    }
    return { items: mapped };
  }

  // Line count mismatch: binary-split the batch if we have enough HTTP send budget.
  if (budget.used + 2 + futureBatches <= budget.max) {
    var mid = Math.ceil(batch.length / 2);
    var left = translateBatch(
      batch.slice(0, mid),
      sourceCode,
      targetCode,
      targetHilody,
      explicitSourceHilody,
      settings,
      budget,
      futureBatches + 1
    );
    if (left.ok === false) return left;

    var right = translateBatch(
      batch.slice(mid),
      sourceCode,
      targetCode,
      targetHilody,
      explicitSourceHilody,
      settings,
      budget,
      futureBatches
    );
    if (right.ok === false) return right;

    return { items: left.items.concat(right.items) };
  }

  return Response.error(
    'MyMemory Translate returned ' + parts.length + ' lines for a batch of ' + batch.length + ' lines',
    { kind: 'invalidResponse' }
  );
}

/** Splits and translates a single line that exceeds MAX_BATCH_CHARS. */
function translateLongLine(item, sourceCode, targetCode, targetHilody, explicitSourceHilody, settings, budget, futureBatches) {
  var segments = splitLongText(item.clean, MAX_BATCH_CHARS);
  if (budget.used + segments.length + futureBatches > budget.max) {
    return Response.error('MyMemory Translate line is too long to translate within the request limit', { kind: 'invalidResponse' });
  }

  var pieces = [];
  var detected = explicitSourceHilody;
  for (var i = 0; i < segments.length; i++) {
    budget.used++;
    var res = callMyMemory(segments[i], sourceCode, targetCode, settings);
    if (res.ok === false) return res;
    if (res.sameLanguage) {
      pieces.push(segments[i]);
      if (!detected) detected = targetHilody;
    } else {
      pieces.push(decodeHtml(res.text.trim()));
      if (!detected && res.detected) detected = res.detected;
    }
  }

  return {
    items: [makeItem(pieces.join(' '), detected)],
  };
}

/** Sends one GET request to MyMemory and validates the JSON response. */
function callMyMemory(text, sourceCode, targetCode, settings) {
  var url = API_URL
    + '?q=' + encodeURIComponent(text)
    + '&langpair=' + encodeURIComponent(sourceCode + '|' + targetCode);
  if (settings.email) {
    url += '&de=' + encodeURIComponent(settings.email);
  }

  var res = fetch(url, {
    method: 'GET',
    headers: {
      'accept': 'application/json',
      'user-agent': 'Hilody-MyMemory-Translate/1.0',
    },
    timeout: 25000,
  });

  var rawText = '';
  try {
    rawText = res.text();
  } catch (e) {
    rawText = '';
  }

  var data = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch (e) {
      data = null;
    }
  }

  var rawStatus = data && data.responseStatus !== undefined && data.responseStatus !== null
    ? Number(data.responseStatus)
    : null;
  var details = data && typeof data.responseDetails === 'string' ? data.responseDetails : '';
  var translatedText = data && data.responseData && typeof data.responseData.translatedText === 'string'
    ? data.responseData.translatedText
    : '';
  var quotaFinished = Boolean(data && data.quotaFinished === true);
  var combinedMsg = (details + ' ' + translatedText).trim();

  // Detect MyMemory daily quota warnings (can arrive with HTTP 200, 403, or 429).
  if (
    quotaFinished ||
    rawStatus === 429 ||
    isQuotaWarning(combinedMsg) ||
    isQuotaWarning(rawText)
  ) {
    var quotaDetail = (details || translatedText || rawText).slice(0, 300).trim();
    return Response.error(
      'MyMemory Translate quota exceeded' + (quotaDetail ? ': ' + quotaDetail : ''),
      { kind: 'quota' }
    );
  }

  // Same source and target language (e.g. autodetect detected the target language).
  if (/PLEASE SELECT TWO DISTINCT LANGUAGES/i.test(combinedMsg)) {
    return { sameLanguage: true };
  }

  // Invalid email passed in `de` parameter.
  if (/INVALID EMAIL PROVIDED/i.test(combinedMsg)) {
    return Response.error('MyMemory Translate: invalid email provided in plugin settings', { kind: 'auth' });
  }

  // Non-2xx HTTP responses without a MyMemory quota/same-lang JSON error.
  if (!res.ok) {
    return httpFailure(res, details || translatedText);
  }

  if (!data || typeof data !== 'object') {
    return Response.error('MyMemory Translate sent a reply that is not JSON', { kind: 'invalidResponse' });
  }

  if (rawStatus !== null && !isNaN(rawStatus) && rawStatus !== 200) {
    var apiMsg = 'MyMemory Translate error ' + rawStatus + (details ? ': ' + details.slice(0, 300) : '');
    if (rawStatus >= 500) return Response.error(apiMsg, { kind: 'server' });
    return Response.error(apiMsg, { kind: 'invalidResponse' });
  }

  if (!data.responseData || typeof data.responseData.translatedText !== 'string') {
    return Response.error('MyMemory Translate sent an unexpected response structure', { kind: 'invalidResponse' });
  }

  return {
    text: data.responseData.translatedText,
    detected: detectedTag(data.responseData.detectedLanguage),
  };
}

function isQuotaWarning(str) {
  if (typeof str !== 'string' || !str) return false;
  return /MYMEMORY WARNING/i.test(str) || /YOU USED ALL AVAILABLE FREE TRANSLATIONS/i.test(str);
}

function httpFailure(res, detailText) {
  var detail = detailText ? ': ' + String(detailText).slice(0, 300) : '';
  var message = 'MyMemory Translate HTTP ' + res.status + detail;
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

function retryAfter(res) {
  var raw = res.header('retry-after');
  var value = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  return value >= 0 ? Math.ceil(value) : undefined;
}

function makeItem(text, detected) {
  var item = { text: text };
  if (detected) item.detected = detected;
  return item;
}

function sanitizeLine(line) {
  return line.replace(/\r\n|\r|\n/g, ' ');
}

function splitTranslatedLines(text, expectedCount) {
  var normalized = String(text || '').replace(/\r\n|\r/g, '\n');
  var parts = normalized.split('\n');
  if (parts.length === expectedCount + 1 && parts[parts.length - 1] === '') {
    parts.pop();
  } else if (parts.length === expectedCount + 1 && parts[0] === '') {
    parts.shift();
  }
  return parts;
}

function splitLongText(text, maxChars) {
  var segments = [];
  var rest = text;
  while (rest.length > maxChars) {
    var cut = rest.lastIndexOf(' ', maxChars);
    if (cut < Math.floor(maxChars * 0.5)) cut = maxChars;
    segments.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) segments.push(rest);
  return segments;
}

/** Exact UTF-8 byte length of a JS string (QuickJS-safe, no TextEncoder needed). */
function utf8ByteLength(str) {
  var bytes = 0;
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) {
      bytes += 1;
    } else if (c < 0x800) {
      bytes += 2;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      var next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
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
    email: readText('email', ''),
    sourceLanguage: readText('sourceLanguage', 'auto'),
    keepSymbols: readBoolean('keepSymbols', true),
  };
}

function readText(key, fallback) {
  var value = localConfig.getItem(key);
  return value === null || value === undefined || value === '' ? fallback : String(value).trim();
}

function readBoolean(key, fallback) {
  var value = localConfig.getItem(key);
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toLowerCase() === 'true';
  return fallback;
}
