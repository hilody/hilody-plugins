// Hilody language codes that MyMemory Translate supports, and the API code
// each one maps to. Keep the keys equal to `translate.languages` in plugin.json.
var MYMEMORY_TARGETS = {
  vi: 'vi',
  en: 'en',
  ja: 'ja',
  ko: 'ko',
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  fr: 'fr',
  de: 'de',
  es: 'es',
  it: 'it',
  ru: 'ru',
  pt: 'pt',
  th: 'th',
  id: 'id',
  hi: 'hi',
  ar: 'ar',
  nl: 'nl',
  sv: 'sv',
  pl: 'pl',
  tr: 'tr',
  uk: 'uk',
  cs: 'cs',
  el: 'el',
  fa: 'fa',
  ro: 'ro',
  ms: 'ms',
  he: 'he',
  fi: 'fi',
  da: 'da',
  no: 'no',
  hu: 'hu',
  cy: 'cy',
  sk: 'sk',
  sq: 'sq',
  hy: 'hy',
  eu: 'eu',
  my: 'my',
  ka: 'ka',
  is: 'is',
  mk: 'mk',
  mi: 'mi',
};

// MyMemory detected language codes mapped to Hilody language codes.
var MYMEMORY_SOURCE_TO_KANARU = {
  'zh-cn': 'zh-Hans',
  'zh-sg': 'zh-Hans',
  'zh-hans': 'zh-Hans',
  'zh': 'zh-Hans',
  'zh-tw': 'zh-Hant',
  'zh-hk': 'zh-Hant',
  'zh-mo': 'zh-Hant',
  'zh-hant': 'zh-Hant',
  'iw': 'he',
  'jw': 'jv',
  'tl': 'fil',
  'nb': 'no',
  'nn': 'no',
};

/** MyMemory target code for Hilody code [to], or null when unsupported. */
function targetLang(to) {
  if (!to || !Object.prototype.hasOwnProperty.call(MYMEMORY_TARGETS, to)) return null;
  return MYMEMORY_TARGETS[to];
}

/** MyMemory source code for config value [from]; defaults to 'autodetect'. */
function sourceLang(from) {
  if (!from || from === 'auto' || from === 'autodetect') return 'autodetect';
  if (Object.prototype.hasOwnProperty.call(MYMEMORY_TARGETS, from)) {
    return MYMEMORY_TARGETS[from];
  }
  return 'autodetect';
}

/**
 * Maps a detected source language code from MyMemory (e.g. 'en', 'en-GB',
 * 'zh-CN', 'zh-TW') to Hilody's canonical BCP-47 tag.
 */
function detectedTag(code) {
  if (typeof code !== 'string' || !code) return undefined;
  var tag = code.trim().replace(/_/g, '-').toLowerCase();
  if (!tag || tag === 'autodetect') return undefined;
  if (Object.prototype.hasOwnProperty.call(MYMEMORY_SOURCE_TO_KANARU, tag)) {
    return MYMEMORY_SOURCE_TO_KANARU[tag];
  }
  var dash = tag.indexOf('-');
  if (dash > 0) {
    var base = tag.slice(0, dash);
    if (Object.prototype.hasOwnProperty.call(MYMEMORY_SOURCE_TO_KANARU, base)) {
      return MYMEMORY_SOURCE_TO_KANARU[base];
    }
    return base;
  }
  return tag;
}
