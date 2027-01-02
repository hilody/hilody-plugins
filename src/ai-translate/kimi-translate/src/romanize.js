// `romanize` entry of the AI translate plugins, the same file in all of them.
//
// execute({lines, from, ruby, song?}) → Response.success([{text, segments?}])
// with one item per input line, in order; `{text: ''}` marks a line the app
// reads on the device instead.
//
// The exchange with the model reuses translate.js (and so the two JSON keys of
// every client and schema): "t" is the romanized line, "l" (read back as
// `detected`) is the ORIGINAL line with its readings marked as [original|reading].
load('translate.js');

var ROMANIZE_NAMES = { ja: 'Japanese', zh: 'Chinese', ko: 'Korean' };

var ROMANIZE_RULES = {
  ja: {
    t: 'Japanese: "t" is Hepburn romaji in lower case, words separated by spaces, particles as pronounced (は wa, へ e, を o), long vowels written out as in kana (ou, uu).',
    marks: 'In "l" mark kanji only, never kana, with hiragana: [夜空|よぞら]に[光|ひか]る. Mark every kanji. A line without kanji comes back unmarked. Choose the reading that is sung in this context.',
  },
  zh: {
    t: 'Chinese: "t" is Hanyu Pinyin with tone marks, lower case, one space between words.',
    marks: 'In "l" mark every Hanzi on its own: [夜|yè][空|kōng]. Choose the reading of a character with several readings from its context.',
  },
  ko: {
    t: 'Korean: "t" is Revised Romanization following the pronunciation (빛나는 is binnaneun), lower case, keeping the spaces of the line.',
  },
};

// Gemma gets its JSON shape from the prompt, and the translation one calls "l"
// a language. This script runs on its own, so translating is not affected.
if (typeof GEMMA_SHAPE !== 'undefined') {
  GEMMA_SHAPE = '\n\nAnswer with only JSON: {"lines": [{"i": number, "t": text, "l": text}]}, one item per input line.';
}

function romanizePrompt(from, wantMarks) {
  var rules = ROMANIZE_RULES[from];
  return [
    'You transliterate song lyrics written in ' + ROMANIZE_NAMES[from] + '. You never translate.',
    'The user message is JSON. "lines" is a list of {"i": number, "t": text}. "song.lyrics", when present, is context only.',
    'Return only JSON: {"lines": [{"i": number, "t": text, "l": text}]}, exactly one item per input line, with the same "i". Never merge, split, drop, reorder or add lines.',
    '"t" is how the original line is sung, in the Latin alphabet only. Keep words that already are in Latin letters, numbers and punctuation.',
    wantMarks
      ? '"l" is the original line, character for character, with readings marked as [original|reading]. Removing the marks must give back exactly the original line.'
      : '"l" is the original line, character for character, without marks.',
    '',
    wantMarks ? rules.t + ' ' + rules.marks : rules.t,
  ].join('\n');
}

/** Text as compared: any space, width, composition or quote style. */
function fold(text) {
  return text.normalize('NFKC').replace(/\s/g, ' ').replace(/〜/g, '~')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
}

/** Characters with their combining marks, so NFD and NFC lines count alike. */
function chars(text) {
  return text.match(/\P{M}\p{M}*|\p{M}/gu) || [];
}

/**
 * The item for [line] from the model's [answer], or null when the answer does
 * not belong to it. Segments are cut from the original line, never from "l".
 */
function romanizedItem(line, answer, wantMarks) {
  if (!answer) return null;
  // Such a line cannot be told apart from the marks, so only "t" is taken.
  if (/[\[\]|]/.test(line)) return { text: answer.text };

  // split() keeps the groups: plain, base, reading, plain, base, reading, …
  var parts = String(answer.detected || '').split(/\[([^\[\]|]*)\|([^\[\]|]*)\]/);
  var pieces = [];
  for (var p = 0; p < parts.length; p += 3) {
    if (parts[p]) pieces.push({ base: parts[p] });
    if (p + 2 < parts.length) pieces.push({ base: parts[p + 1], ruby: parts[p + 2] });
  }
  var bases = pieces.map(function (piece) { return piece.base; }).join('');
  // Without segments the whole line is enough (NFD Hangul has no marks to group by).
  if (!wantMarks) return fold(bases) === fold(line) ? { text: answer.text } : null;
  var marked = chars(bases);
  var original = chars(line);
  if (marked.length !== original.length) return null;
  for (var i = 0; i < original.length; i++) {
    if (fold(marked[i]) !== fold(original[i])) return null;
  }
  if (parts.length === 1) return { text: answer.text };

  // Ruby only when every mark sits on Han characters and no Han is left bare.
  var complete = pieces.every(function (piece) {
    // A mark torn from its character would shift the cuts.
    if (/^\p{M}/u.test(piece.base)) return false;
    if (piece.ruby === undefined) return !/\p{Script=Han}/u.test(piece.base);
    return piece.ruby !== '' && /^[\p{Script=Han}々〇〆ヶヵ\p{Nd}]+$/u.test(piece.base) &&
      /[\p{Script=Han}〇〆]/u.test(piece.base);
  });
  if (!complete) return { text: answer.text };
  var at = 0;
  return {
    text: answer.text,
    segments: pieces.map(function (piece) {
      var length = chars(piece.base).length;
      var segment = { text: original.slice(at, at + length).join('') };
      at += length;
      if (piece.ruby !== undefined) segment.ruby = piece.ruby;
      return segment;
    }),
  };
}

// translate.js declares `execute`; declaring it again would lose to load().
execute = function (input) {
  var started = Date.now();
  var lines = input && input.lines;
  if (!Array.isArray(lines) || !lines.every(function (line) { return typeof line === 'string'; })) {
    return Response.error('The app sent no lines to transliterate');
  }
  var from = String(input.from || '');
  if (!ROMANIZE_NAMES.hasOwnProperty(from)) {
    return Response.error('This plugin cannot transliterate the language "' + from + '"');
  }

  var settings = readSettings();
  if (settings.apiKeys.length === 0) {
    return Response.error('Add an API key in the plugin settings', { kind: 'auth' });
  }
  // A custom server (baseUrl) may refuse a larger limit than the user set.
  var userTokens = settings.maxOutputTokens;
  if (!settings.baseUrl) settings.maxOutputTokens = Math.max(settings.maxOutputTokens, 8192);

  var out = lines.map(function () { return { text: '' }; });
  var todo = [];
  for (var i = 0; i < lines.length; i++) if (hasWords(lines[i])) todo.push(i);
  if (todo.length === 0) return Response.success(out);

  var wantMarks = from !== 'ko' && input.ruby !== false;
  var system = romanizePrompt(from, wantMarks);
  var lyrics = input.song && input.song.lyrics;
  var song = lyrics && lyrics.length > lines.join('\n').length ? { lyrics: lyrics } : null;

  // The host allows 10 sends per run, retries included.
  var budget = { left: 10 };
  var failed = todo;
  function take(answer) {
    failed = failed.filter(function (i) {
      var item = romanizedItem(lines[i], answer.items[i], wantMarks);
      if (item) out[i] = item;
      return !item;
    });
  }

  var first = translateLines(lines, todo, system, settings, song, budget);
  // A small model (moonshot-v1-8k) refuses the raised limit: once more with the user's.
  if (first.error && first.retryable === true && first.kind === 'invalidResponse' && settings.maxOutputTokens > userTokens &&
      budget.left > 0 && Date.now() - started <= 30000) {
    settings.maxOutputTokens = userTokens;
    first = translateLines(lines, todo, system, settings, song, budget);
  }
  if (first.error) return Response.error(first.error, errorOptions(first));
  take(first);

  // The host kills the run at 90 s: ask again only after a quick first answer.
  if (failed.length && settings.retryUntranslated && budget.left > 0 && Date.now() - started <= 30000) {
    try {
      var second = translateLines(lines, failed, system, settings, song, budget);
      if (!second.error) take(second);
    } catch (e) {
      // A network failure here must not lose the lines already read.
    }
  }

  // Short chunks (a song's last lines) would fail for one bad line, forever.
  // Counted on the whole chunk, as the app does.
  if (lines.length >= 4 && failed.length * 2 > lines.length) {
    return Response.error('The model returned no usable transliteration for ' + failed.length + ' of ' + lines.length + ' lines',
      { kind: 'invalidResponse' });
  }
  return Response.success(out);
};
