// Hilody language codes supported by LibreTranslate (Argos Translate) and the
// LibreTranslate `target` code each one maps to.
// Keep the keys equal to `translate.languages` in plugin.json.
var LIBRE_TARGETS = {
  vi: 'vi',
  en: 'en',
  ja: 'ja',
  ko: 'ko',
  'zh-Hans': 'zh',
  'zh-Hant': 'zt',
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
  no: 'nb',
  hu: 'hu',
  sk: 'sk',
  sq: 'sq',
  eu: 'eu',
};

// Case-insensitive BCP-47 aliases for common regional/script variants.
var BCP47_ALIASES = {
  zh: 'zh',
  'zh-hans': 'zh',
  'zh-cn': 'zh',
  'zh-sg': 'zh',
  zt: 'zt',
  'zh-hant': 'zt',
  'zh-tw': 'zt',
  'zh-hk': 'zt',
  'zh-mo': 'zt',
  'pt-br': 'pt',
  'pt-pt': 'pt',
  pb: 'pt',
  nb: 'nb',
  'nb-no': 'nb',
  'no-no': 'nb',
  no: 'nb',
  iw: 'he',
};

// LibreTranslate detected language codes mapped back to Hilody tags.
var LIBRE_SOURCE_TO_KANARU = {
  zh: 'zh-Hans',
  'zh-cn': 'zh-Hans',
  'zh-hans': 'zh-Hans',
  zt: 'zh-Hant',
  'zh-tw': 'zh-Hant',
  'zh-hant': 'zh-Hant',
  nb: 'no',
  pb: 'pt',
  'pt-br': 'pt',
  iw: 'he',
};

/**
 * Resolves a Hilody / BCP-47 target language code to a LibreTranslate target code,
 * or returns null when unsupported.
 */
function targetLang(to) {
  if (typeof to !== 'string') return null;
  var trimmed = to.trim();
  if (!trimmed) return null;

  if (Object.prototype.hasOwnProperty.call(LIBRE_TARGETS, trimmed)) {
    return LIBRE_TARGETS[trimmed];
  }

  var lower = trimmed.replace(/_/g, '-').toLowerCase();
  if (Object.prototype.hasOwnProperty.call(BCP47_ALIASES, lower)) {
    return BCP47_ALIASES[lower];
  }

  if (Object.prototype.hasOwnProperty.call(LIBRE_TARGETS, lower)) {
    return LIBRE_TARGETS[lower];
  }

  var base = lower.split('-')[0];
  if (Object.prototype.hasOwnProperty.call(LIBRE_TARGETS, base)) {
    return LIBRE_TARGETS[base];
  }

  return null;
}

/**
 * Maps a detected language code from LibreTranslate (e.g. "en", "zh", "zt", "nb")
 * to a normalized Hilody BCP-47 tag.
 */
function detectedTag(code) {
  if (typeof code !== 'string') return undefined;
  var tag = code.trim().replace(/_/g, '-').toLowerCase();
  if (!tag || tag === 'auto') return undefined;
  return LIBRE_SOURCE_TO_KANARU[tag] || tag;
}
