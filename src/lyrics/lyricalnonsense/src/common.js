// Shared helpers for Lyrical Nonsense (UtaTime) lyrics plugin.
// Loaded via load('common.js') into the shared global execution scope.

var LN_BASE_URL = 'https://www.utatime.com';
var LN_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36';
var LN_ALLOWED_ORIGINS = [
  'https://www.utatime.com/',
  'https://www.lyrical-nonsense.com/'
];
var LN_SLUG_RE = /^[A-Za-z0-9._~%-]+\/[A-Za-z0-9._~%-]+$/;

function getHeader(res, name) {
  if (!res) return null;
  if (typeof res.header === 'function') {
    return res.header(name);
  }
  if (res.headers && typeof res.headers === 'object') {
    var lower = String(name).toLowerCase();
    for (var k in res.headers) {
      if (Object.prototype.hasOwnProperty.call(res.headers, k) && k.toLowerCase() === lower) {
        return res.headers[k];
      }
    }
  }
  return null;
}

function resolveAllowedRedirect(currentUrl, location) {
  if (typeof location !== 'string') return null;
  var loc = location.trim();
  if (!loc) return null;

  if (loc.indexOf('/') === 0 && loc.indexOf('//') !== 0) {
    var m = /^(https:\/\/[^\/]+)/i.exec(currentUrl);
    if (!m) return null;
    loc = m[1] + loc;
  }

  for (var i = 0; i < LN_ALLOWED_ORIGINS.length; i++) {
    if (loc.indexOf(LN_ALLOWED_ORIGINS[i]) === 0) {
      return loc;
    }
  }
  return null;
}

function isChallengeResponse(res, body) {
  var mitigated = getHeader(res, 'cf-mitigated');
  if (mitigated && String(mitigated).toLowerCase().indexOf('challenge') !== -1) {
    return true;
  }
  if (typeof body === 'string' && body.length > 0 && body.length < 25000) {
    if (body.indexOf('_cf_chl_opt') !== -1 || body.indexOf('Checking your browser...') !== -1) {
      return true;
    }
  }
  return false;
}

function lnFetch(url, accept) {
  var currentUrl = url;
  var maxRedirects = 2;

  for (var attempt = 0; attempt <= maxRedirects; attempt++) {
    var res = fetch(currentUrl, {
      method: 'GET',
      headers: {
        'User-Agent': LN_USER_AGENT,
        'Accept': accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,ja;q=0.8'
      },
      timeout: 15000
    });

    if (res.status >= 300 && res.status < 400) {
      var nextUrl = resolveAllowedRedirect(currentUrl, getHeader(res, 'location'));
      if (nextUrl && attempt < maxRedirects) {
        currentUrl = nextUrl;
        continue;
      }
      return {
        failure: Response.error('Lyrical Nonsense unexpected redirect HTTP ' + res.status, { kind: 'server' })
      };
    }

    if (res.status === 404) {
      return { notFound: true };
    }

    if (res.status === 429) {
      var retryHeader = getHeader(res, 'retry-after');
      var retrySec = retryHeader && /^\d+$/.test(String(retryHeader).trim())
        ? parseInt(String(retryHeader).trim(), 10)
        : undefined;
      return {
        failure: Response.error('Lyrical Nonsense rate limited', {
          kind: 'rateLimited',
          retryAfterSec: retrySec
        })
      };
    }

    var body = typeof res.text === 'function' ? res.text() : '';

    if (isChallengeResponse(res, body)) {
      return {
        failure: Response.error('Lyrical Nonsense blocked by challenge (HTTP ' + res.status + ')', { kind: 'server' })
      };
    }

    if (res.status < 200 || res.status >= 300) {
      return {
        failure: Response.error('Lyrical Nonsense HTTP ' + res.status, { kind: 'server' })
      };
    }

    return { ok: true, status: res.status, text: body };
  }

  return {
    failure: Response.error('Lyrical Nonsense too many redirects', { kind: 'server' })
  };
}

function isValidSlug(slug) {
  if (typeof slug !== 'string' || !LN_SLUG_RE.test(slug)) return false;
  if (slug.indexOf('..') !== -1 || slug.indexOf('//') !== -1) return false;
  var parts = slug.split('/');
  if (parts.length !== 2) return false;
  if (!parts[0] || !parts[1] || parts[0] === '.' || parts[1] === '.') return false;
  return true;
}

function hrefToId(href) {
  if (typeof href !== 'string') return null;
  var raw = href.trim();
  if (!raw) return null;

  // Strip allowed origins if absolute URL
  var path = raw;
  var originMatch = /^https?:\/\/(?:www\.)?(?:utatime\.com|lyrical-nonsense\.com)(\/.*)$/i.exec(raw);
  if (originMatch) {
    path = originMatch[1];
  } else if (raw.indexOf('://') !== -1 || raw.indexOf('//') === 0) {
    return null;
  }

  // Strip query string / fragment
  var qIdx = path.indexOf('?');
  if (qIdx !== -1) path = path.slice(0, qIdx);
  var hIdx = path.indexOf('#');
  if (hIdx !== -1) path = path.slice(0, hIdx);

  var globalMatch = /^\/global\/lyrics\/([^\/]+\/[^\/]+)\/?$/i.exec(path);
  if (globalMatch && isValidSlug(globalMatch[1])) {
    var gId = 'global:' + globalMatch[1];
    return gId.length <= 256 ? gId : null;
  }

  var jpMatch = /^\/lyrics\/([^\/]+\/[^\/]+)\/?$/i.exec(path);
  if (jpMatch && isValidSlug(jpMatch[1])) {
    var jId = 'jp:' + jpMatch[1];
    return jId.length <= 256 ? jId : null;
  }

  return null;
}

function idToUrl(id) {
  if (typeof id !== 'string') return null;
  var trimmed = id.trim();
  if (!trimmed || trimmed.length > 256) return null;
  if (trimmed.indexOf('://') !== -1 || trimmed.indexOf('//') === 0) return null;

  var scope = 'global';
  var slug = trimmed;

  if (trimmed.indexOf('global:') === 0) {
    scope = 'global';
    slug = trimmed.slice('global:'.length);
  } else if (trimmed.indexOf('jp:') === 0) {
    scope = 'jp';
    slug = trimmed.slice('jp:'.length);
  } else if (trimmed.indexOf(':') !== -1) {
    return null;
  }

  slug = slug.replace(/^\/+|\/+$/g, '');
  if (!isValidSlug(slug)) return null;

  if (scope === 'jp') {
    return LN_BASE_URL + '/lyrics/' + slug + '/';
  }
  return LN_BASE_URL + '/global/lyrics/' + slug + '/';
}

function stripRubyAndLineNumbers(html) {
  if (typeof html !== 'string') return '';
  return html
    .replace(/<span\b[^>]*\bclass=["'][^"']*\brt\b[^"']*["'][^>]*>[^<]*<\/span>/gi, '')
    .replace(/<rt\b[^>]*>[^<]*<\/rt>/gi, '')
    .replace(/<rp\b[^>]*>[^<]*<\/rp>/gi, '')
    .replace(/<span\b[^>]*\bclass=["'][^"']*\bline-number\b[^"']*["'][^>]*>[^<]*<\/span>/gi, '');
}

function normalizeLines(rawLines) {
  var lines = [];
  var lastEmpty = false;

  for (var i = 0; i < rawLines.length; i++) {
    var raw = String(rawLines[i] == null ? '' : rawLines[i])
      .replace(/\uFEFF/g, '')
      .replace(/\r\n?/g, '\n');

    if (raw.indexOf('\n') !== -1) {
      var sub = raw.split('\n');
      for (var j = 0; j < sub.length; j++) {
        var subLine = sub[j].trim();
        if (subLine === '') {
          if (!lastEmpty && lines.length > 0) {
            lines.push('');
            lastEmpty = true;
          }
        } else {
          lines.push(subLine);
          lastEmpty = false;
        }
      }
    } else {
      var line = raw.trim();
      if (line === '') {
        if (!lastEmpty && lines.length > 0) {
          lines.push('');
          lastEmpty = true;
        }
      } else {
        lines.push(line);
        lastEmpty = false;
      }
    }
  }

  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  return lines.join('\n');
}

function extractLyricBlock(containerEl) {
  if (!containerEl) return '';

  var lineEls = containerEl.select('.line-text');
  if (lineEls && lineEls.size() > 0) {
    var rawLines = [];
    var count = lineEls.size();
    for (var i = 0; i < count; i++) {
      var el = lineEls.get(i);
      if (!el) continue;
      rawLines.push(el.text());
    }
    return normalizeLines(rawLines);
  }

  // Fallback for pages without .line-text spans
  var fallbackText = containerEl.text();
  if (!fallbackText) return '';
  return normalizeLines(fallbackText.split('\n'));
}

function extractSectionsFromHtml(html) {
  if (typeof html !== 'string' || html.trim() === '') {
    return { original: '', romaji: '', english: '', fallback: '' };
  }

  var cleaned = stripRubyAndLineNumbers(html);
  var doc = Html.parse(cleaned);

  var origEl = doc.selectFirst('#Original .olyrictext');
  var romEl = doc.selectFirst('#Romaji .olyrictext');
  var engEl =
    doc.selectFirst('#English .olyrictext') ||
    doc.selectFirst('#EnglishOff .olyrictext') ||
    doc.selectFirst('.subcontents[id^="English"] .olyrictext');

  var original = extractLyricBlock(origEl);
  var romaji = extractLyricBlock(romEl);
  var english = extractLyricBlock(engEl);

  var fallback = '';
  if (!original && !romaji && !english) {
    fallback = extractLyricBlock(doc.selectFirst('.olyrictext'));
  }

  return {
    original: original,
    romaji: romaji,
    english: english,
    fallback: fallback
  };
}

function formatLyrics(extracted, preferred) {
  if (!extracted) return null;

  var sections = [];
  if (extracted.original) {
    sections.push({ key: 'original', label: 'Original', text: extracted.original });
  }
  if (extracted.romaji) {
    sections.push({ key: 'romaji', label: 'Romaji', text: extracted.romaji });
  }
  if (extracted.english) {
    sections.push({ key: 'english', label: 'English', text: extracted.english });
  }

  if (sections.length === 0) {
    var fb = (extracted.fallback || '').trim();
    return fb || null;
  }

  // If only one lyrics section exists (e.g. English-original song or JP-only page),
  // return it directly without adding a section label.
  if (sections.length === 1) {
    return sections[0].text.trim() || null;
  }

  var pref = typeof preferred === 'string' ? preferred.trim().toLowerCase() : 'all';

  if (pref === 'original') {
    return (extracted.original || extracted.romaji || extracted.english).trim() || null;
  }
  if (pref === 'romaji') {
    return (extracted.romaji || extracted.original || extracted.english).trim() || null;
  }
  if (pref === 'english') {
    return (extracted.english || extracted.romaji || extracted.original).trim() || null;
  }

  var out = [];
  for (var i = 0; i < sections.length; i++) {
    out.push('[' + sections[i].label + ']\n' + sections[i].text);
  }
  return out.join('\n\n').trim() || null;
}
