/**
 * Shared helpers for the Hilody Koemimi streaming plugin.
 * Classic QuickJS global script (no import/export, no Promises, sync fetch only).
 */

var KOEMIMI_BASE = "https://koemimi.com";
var KOEMIMI_SOURCE_NAME = "Koemimi";
var KOEMIMI_ALLOWED_HOSTS = {
    "koemimi.com": true,
    "www.koemimi.com": true,
    "audio.koemimi.com": true
};
var KOEMIMI_HEADERS = {
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Cookie": "koe_age=1"
};

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    RATE_LIMITED: "rateLimited",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported",
    INVALID_RESPONSE: "invalidResponse"
};

var ALLOWED_VOICE_LANGS = {
    "all": true,
    "ja": true,
    "zh": true,
    "en": true,
    "ko": true
};

var ALLOWED_CATEGORIES = {
    "female": "Female voice",
    "male": "Male voice",
    "couple": "Couple"
};

var STATIC_GENRES = [
    { title: "Solo play", input: "genre:solo", group: "Genres" },
    { title: "ASMR & sounds", input: "genre:asmr", group: "Genres" },
    { title: "Roleplay", input: "genre:situation", group: "Genres" },
    { title: "JOI & instructions", input: "genre:support", group: "Genres" },
    { title: "Degradation & teasing", input: "genre:verbal", group: "Genres" },
    { title: "Sleep aid & comfort", input: "genre:sleep", group: "Genres" },
    { title: "Two voices", input: "genre:together", group: "Genres" },
    { title: "Confessions & stories", input: "genre:story", group: "Genres" },
    { title: "Other", input: "genre:other", group: "Genres" },
    { title: "Female voice", input: "cat:female", group: "Voice Type" },
    { title: "Male voice", input: "cat:male", group: "Voice Type" },
    { title: "Couple", input: "cat:couple", group: "Voice Type" },
    { title: "Japanese", input: "lang:ja", group: "Voice Language" },
    { title: "Chinese", input: "lang:zh", group: "Voice Language" },
    { title: "Korean", input: "lang:ko", group: "Voice Language" },
    { title: "English", input: "lang:en", group: "Voice Language" }
];

var SEARCH_FILTERS = [
    { title: "Female voice", input: "cat:female" },
    { title: "Male voice", input: "cat:male" },
    { title: "Couple", input: "cat:couple" }
];

var KIND_WORDS_RE = /^(?:nghệ sĩ|album|playlist|danh sách phát|đĩa nhạc|đĩa đơn|single|ep|bài hát|track|song|video|videos|artist|thể loại|genre)(?:\s*\(\d+\s*(?:bài hát|bài|tracks?|songs?)\))?$/i;
var KIND_PHRASE_RE = /^(?:nghệ sĩ|album|playlist|danh sách phát|đĩa nhạc|đĩa đơn|single|ep|bài hát|track|song|video|artist|thể loại|genre) (?:trên|của) /i;
var COUNT_ONLY_RE = /^\d[\d.,\s]*\s*(?:bài hát|bài|đài phát sóng|đài phát|đài|tracks?|songs?|stations?)$/i;
var ARTIST_DURATION_RE = /^\d{1,2}:\d{2}(?::\d{2})?$/;
var ARTIST_COMPACT_COUNT_RE = /^\d[\d.,]*\s*(?:K|M|B|T|N|Tr|Tỉ)$/i;
var ARTIST_METRIC_COUNT_RE = /^\d[\d.,\s]*(?:K|M|B|T|N|Tr|Tỉ)?\s*(?:views?|plays?|subscribers?|subs?|watching|videos?|bài hát|bài|tracks?|songs?|stations?|lượt\s*xem|lượt\s*phát|lượt\s*nghe|người\s*đăng\s*ký|đang\s*xem)$/i;
var ARTIST_METRIC_WORD_RE = /^(?:no\s+views?|không\s+có\s+lượt\s+xem|views?|plays?|lượt\s*xem|lượt\s*phát|lượt\s*nghe)$/i;
var ARTIST_RELATIVE_DATE_RE = /^(?:(?:streamed|premiered|updated)\s+)?\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mos|month|months|y|yr|yrs|year|years)\s*ago$|^(?:(?:phát\s+trực\s+tiếp|công\s+chiếu|cập\s+nhật)\s+)?\d+\s*(?:giây|phút|giờ|ngày|tuần|tháng|năm)\s*trước$|^(?:today|yesterday|just\s+now|hôm\s+nay|hôm\s+qua|vừa\s+xong)$/i;

function trimText(v) {
    if (v == null) return "";
    return String(v)
        .replace(/[\x00-\x1f\x7f]/g, " ")
        .replace(/\u00a0/g, " ")
        .replace(/\s+/g, " ")
        .replace(/^\s+|\s+$/g, "");
}

function decodeHtmlEntities(str) {
    if (!str) return "";
    return String(str)
        .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
            var code = parseInt(hex, 16);
            if (!isFinite(code) || code <= 0 || code > 0x10ffff) return "";
            if (code >= 0xd800 && code <= 0xdfff) return "";
            if (code <= 0xffff) return String.fromCharCode(code);
            code -= 0x10000;
            return String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
        })
        .replace(/&#(\d+);/g, function (_, dec) {
            var code = parseInt(dec, 10);
            if (!isFinite(code) || code <= 0 || code > 0x10ffff) return "";
            if (code >= 0xd800 && code <= 0xdfff) return "";
            if (code <= 0xffff) return String.fromCharCode(code);
            code -= 0x10000;
            return String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
        })
        .replace(/&quot;/g, "\"")
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&");
}

function stripHtmlTags(html) {
    if (!html) return "";
    return trimText(
        decodeHtmlEntities(
            String(html)
                .replace(/<!--[\s\S]*?-->/g, "")
                .replace(/<svg[\s\S]*?<\/svg>/gi, "")
                .replace(/<[^>]+>/g, " ")
        )
    );
}

function cleanDescription(html) {
    if (!html) return "";
    var text = decodeHtmlEntities(
        String(html)
            .replace(/<!--[\s\S]*?-->/g, "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/p>/gi, "\n\n")
            .replace(/<[^>]+>/g, "")
    );
    text = text
        .replace(/\r\n?/g, "\n")
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/^\s+|\s+$/g, "");
    if (text.length > 4800) {
        text = text.slice(0, 4800);
    }
    return text;
}

function getVoiceLang() {
    var v = "";
    try {
        if (typeof localConfig !== "undefined" && localConfig && typeof localConfig.getItem === "function") {
            v = trimText(localConfig.getItem("voice_lang") || "").toLowerCase();
        }
    } catch (_) {}
    if (ALLOWED_VOICE_LANGS[v]) return v;
    return "all";
}

function getUrlHost(url) {
    var m = String(url || "").match(/^https:\/\/([^\/:?#]+)/i);
    return m && m[1] ? m[1].toLowerCase() : "";
}

function sanitizeHttpsUrl(raw, requireAllowedHost) {
    var s = trimText(raw);
    if (!s) return "";
    if (/^http:\/\//i.test(s)) {
        s = "https://" + s.slice(7);
    }
    if (!/^https:\/\//i.test(s)) return "";
    // Reject userinfo or explicit port in authority
    var m = s.match(/^https:\/\/([^\/?#]+)(.*)$/i);
    if (!m) return "";
    var auth = m[1];
    var rest = m[2] || "";
    if (auth.indexOf("@") !== -1 || auth.indexOf(":") !== -1) return "";
    var host = auth.toLowerCase();
    if (requireAllowedHost && !KOEMIMI_ALLOWED_HOSTS[host]) return "";
    // Ensure printable ASCII only
    var encodedRest = rest.replace(/[\s<>"{}|\\^`\[\]]/g, function (ch) {
        return encodeURIComponent(ch);
    }).replace(/[^\x21-\x7e]/g, function (ch) {
        return encodeURIComponent(ch);
    });
    var finalUrl = "https://" + host + encodedRest;
    if (finalUrl.length > 2000) return "";
    return finalUrl;
}

function makeClipId(clipId) {
    var clean = extractClipId(clipId);
    return clean ? ("clip:" + clean) : "";
}

function extractClipId(raw) {
    var s = trimText(raw);
    if (s.indexOf("clip:") === 0) s = s.slice(5);
    if (/^[A-Za-z0-9_-]{4,64}$/.test(s)) return s;
    return "";
}

function makeUserId(userId) {
    var clean = extractUserId(userId);
    return clean ? ("user:" + clean) : "";
}

function extractUserId(raw) {
    var s = trimText(raw);
    if (s.indexOf("user:") === 0) s = s.slice(5);
    if (/^[A-Za-z0-9_-]{4,64}$/.test(s)) return s;
    return "";
}

function parseKoemimiUrl(rawUrl) {
    var s = trimText(rawUrl);
    var m = s.match(/^https?:\/\/(?:www\.)?koemimi\.com\/(?:(?:en|ja|ko|zh|zh-hant)\/)?(c|u)\/([A-Za-z0-9_-]{4,64})(?:[\/?#]|$)/i);
    if (!m) return null;
    return {
        type: m[1].toLowerCase() === "u" ? "user" : "clip",
        id: m[2]
    };
}

function sanitizeArtistName(raw) {
    var s = trimText(raw);
    if (!s) return "Anonymous";
    // Strip embedded URLs
    if (/https?:\/\/|\bwww\./i.test(s)) {
        s = trimText(s.replace(/https?:\/\/\S+|\bwww\.\S+/gi, ""));
    }
    // Fix trailing or malformed separators
    s = s.replace(/,\s{2,}/g, ", ").replace(/,\s*&/g, " &").replace(/[,&]+\s*$/, "");
    s = trimText(s);
    if (!s) return "Anonymous";
    if (s.toLowerCase() === KOEMIMI_SOURCE_NAME.toLowerCase()) return "Anonymous";
    if (ARTIST_DURATION_RE.test(s)) return "Anonymous";
    if (ARTIST_COMPACT_COUNT_RE.test(s) || ARTIST_METRIC_COUNT_RE.test(s) || ARTIST_METRIC_WORD_RE.test(s) || COUNT_ONLY_RE.test(s)) {
        return "Anonymous";
    }
    if (ARTIST_RELATIVE_DATE_RE.test(s)) return "Anonymous";
    if (KIND_WORDS_RE.test(s)) return "Anonymous";
    if (s.length > 60) {
        s = trimText(s.slice(0, 60));
    }
    var clean = s.replace(/\b(?:ft|feat|mr|mrs|ms|dr|jr|sr|st|vs|vol|no|inc|ltd|co|prod)\./gi, "");
    if (clean.length > 25 && (/[a-z\u00C0-\u024F]{3,}\.\s+\S/i.test(clean) || /\s\S+.*\s\S+\.$/.test(clean))) {
        s = trimText(s.replace(/\.+$/, ""));
        if (s.length > 25) s = trimText(s.slice(0, 25));
    }
    var segs = s.split(/\s*(?:,|&|\band\b|\bvà\b|\bft\.?|\bfeat\.?)\s*/i);
    for (var i = 0; i < segs.length; i++) {
        if (trimText(segs[i]).length > 55) return "Anonymous";
    }
    return s || "Anonymous";
}

function buildSafeSubtitle(parts, artist, album) {
    if (!Array.isArray(parts) || parts.length === 0) return "";
    var artistLower = trimText(artist).toLowerCase();
    var albumLower = trimText(album).toLowerCase();
    var sourceLower = KOEMIMI_SOURCE_NAME.toLowerCase();
    var artistParts = {};
    if (artistLower) {
        artistParts[artistLower] = true;
        var splitA = artistLower.split(/\s*(?:,|&|\band\b|\bvà\b|\bx\b|\u00d7)\s*/i);
        for (var a = 0; a < splitA.length; a++) {
            var ap = trimText(splitA[a]);
            if (ap.length >= 2) artistParts[ap] = true;
        }
    }
    var out = [];
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
        var seg = trimText(parts[i]).replace(/\s*·\s*/g, " ");
        seg = trimText(seg);
        if (!seg) continue;
        var low = seg.toLowerCase();
        if (seen[low]) continue;
        if (low === sourceLower) continue;
        if (artistLower && (low === artistLower || artistParts[low])) continue;
        if (albumLower && low === albumLower) continue;
        if (KIND_WORDS_RE.test(seg) || KIND_PHRASE_RE.test(seg) || COUNT_ONLY_RE.test(seg)) continue;
        if (/^(?:và\s+|,\s*)/i.test(seg)) continue;
        seen[low] = true;
        out.push(seg);
    }
    var joined = out.join(" · ");
    if (joined.length > 280) joined = joined.slice(0, 280);
    return joined;
}

function parseDurationMs(str) {
    var s = trimText(str);
    var m = s.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    var sec = 0;
    if (m[3] != null) {
        sec = parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
    } else {
        sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    }
    if (!isFinite(sec) || sec <= 0 || sec >= 86400) return null;
    return sec * 1000;
}

function parsePlayCount(str) {
    var s = trimText(str).replace(/,/g, "");
    var m = s.match(/(\d+)/);
    if (!m) return null;
    var n = parseInt(m[1], 10);
    if (!isFinite(n) || n < 0) return null;
    return n;
}

function mimeTypeFromAudioUrl(url) {
    var u = String(url || "").toLowerCase().split("?")[0];
    if (/\.mp3$/.test(u)) return "audio/mpeg";
    if (/\.webm$/.test(u)) return "audio/webm";
    if (/\.m4a$|\.mp4$/.test(u)) return "audio/mp4";
    return "audio/mp4";
}

function fetchHtml(pathOrUrl) {
    var target = String(pathOrUrl || "");
    if (target.indexOf("https://") !== 0) {
        target = KOEMIMI_BASE + (target.charAt(0) === "/" ? target : "/" + target);
    }
    var hops = 0;
    while (hops <= 3) {
        var res;
        try {
            res = fetch(target, { headers: KOEMIMI_HEADERS, timeout: 15000 });
        } catch (err) {
            var name = err && err.name ? String(err.name) : "";
            if (name === "RateLimitedError") {
                return { ok: false, error: "Koemimi rate limited", kind: ERROR_KIND.RATE_LIMITED };
            }
            return { ok: false, error: "Koemimi network error: " + (err && err.message ? err.message : "fetch failed"), kind: ERROR_KIND.NETWORK };
        }
        if (res.status >= 300 && res.status < 400) {
            var loc = res.header("location");
            if (!loc || hops >= 3) {
                return { ok: false, error: "Koemimi redirect failed (HTTP " + res.status + ")", kind: ERROR_KIND.SERVER };
            }
            if (loc.indexOf("http://") === 0 || loc.indexOf("https://") === 0) {
                var nextUrl = sanitizeHttpsUrl(loc, true);
                if (!nextUrl) {
                    return { ok: false, error: "Koemimi redirected to unsupported host", kind: ERROR_KIND.UNAVAILABLE };
                }
                target = nextUrl;
            } else {
                target = KOEMIMI_BASE + (loc.charAt(0) === "/" ? loc : "/" + loc);
            }
            hops++;
            continue;
        }
        if (res.status === 404 || res.status === 410) {
            return { ok: false, error: "Koemimi item not found (HTTP " + res.status + ")", kind: ERROR_KIND.UNAVAILABLE };
        }
        if (res.status === 429) {
            var retry = parseInt(res.header("retry-after") || "0", 10);
            return { ok: false, error: "Koemimi rate limited", kind: ERROR_KIND.RATE_LIMITED, retryAfterSec: isFinite(retry) && retry > 0 ? retry : undefined };
        }
        if (!res.ok) {
            return { ok: false, error: "Koemimi HTTP " + res.status, kind: ERROR_KIND.SERVER };
        }
        var html = res.text();
        if (!html || html.length < 100) {
            return { ok: false, error: "Empty response from Koemimi", kind: ERROR_KIND.INVALID_RESPONSE };
        }
        return { ok: true, html: html, url: res.url || target };
    }
    return { ok: false, error: "Too many redirects from Koemimi", kind: ERROR_KIND.SERVER };
}

function extractOlByTestId(html, testId) {
    var escaped = String(testId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    var re = new RegExp("<ol[^>]*data-testid=\"" + escaped + "\"[^>]*>([\\s\\S]*?)<\\/ol>", "i");
    var m = String(html || "").match(re);
    return m ? m[1] : "";
}

function extractNextPage(html) {
    var pagerMatch = String(html || "").match(/<nav[^>]*data-testid="pager"[^>]*>([\s\S]*?)<\/nav>/i);
    if (!pagerMatch) return null;
    var pager = pagerMatch[1];
    var linkMatch = pager.match(/<a[^>]*data-testid="pager-next"[^>]*>/i) || pager.match(/<a[^>]*rel="next"[^>]*>/i);
    if (!linkMatch) return null;
    var hrefMatch = linkMatch[0].match(/href="([^"]+)"/i);
    if (!hrefMatch) return null;
    var href = decodeHtmlEntities(hrefMatch[1]);
    var pageMatch = href.match(/[?&]page=(\d+)/);
    if (!pageMatch) return null;
    var pageNum = parseInt(pageMatch[1], 10);
    return isFinite(pageNum) && pageNum > 1 ? String(pageNum) : null;
}

function parsePageNumber(nextToken) {
    if (nextToken == null) return 1;
    var n = parseInt(String(nextToken), 10);
    return isFinite(n) && n >= 2 ? n : 1;
}

function extractUserIdFromAvatar(avatarUrl) {
    var m = String(avatarUrl || "").match(/^https:\/\/audio\.koemimi\.com\/i\/([A-Za-z0-9_-]{4,64})-[A-Za-z0-9_-]+\.[a-z0-9]+$/i);
    return m && m[1] ? m[1] : "";
}

function parseClipRow(rowHtml, opts) {
    var options = opts || {};
    var idMatch = rowHtml.match(/data-clip-id="([A-Za-z0-9_-]{4,64})"/);
    if (!idMatch) return null;
    var clipId = idMatch[1];

    var titleMatch = rowHtml.match(/<span class="rt">([\s\S]*?)<\/span>/);
    var title = titleMatch ? stripHtmlTags(titleMatch[1]) : "";
    if (!title) return null;
    if (title.length > 290) title = trimText(title.slice(0, 290));

    var durMatch = rowHtml.match(/<span class="rd num">([\s\S]*?)<\/span>/);
    var durationMs = durMatch ? parseDurationMs(stripHtmlTags(durMatch[1])) : null;

    var plays = null;
    var playsMatch = rowHtml.match(/<span[^>]*data-testid="row-plays"[^>]*>/);
    if (playsMatch) {
        var ariaM = playsMatch[0].match(/aria-label="([^"]+)"/);
        if (ariaM) plays = parsePlayCount(ariaM[1]);
    }

    var rmMatch = rowHtml.match(/<span class="rm num">([\s\S]*?)<\/span>\s*<span class="rtg"/);
    if (!rmMatch) {
        rmMatch = rowHtml.match(/<span class="rm num">([\s\S]*?)<\/span>\s*<\/span>/);
    }
    var rmHtml = rmMatch ? rmMatch[1] : "";

    var catLabel = "";
    var catMatch = rmHtml.match(/data-cat="([a-z]+)"/i);
    if (catMatch && ALLOWED_CATEGORIES[catMatch[1].toLowerCase()]) {
        catLabel = ALLOWED_CATEGORIES[catMatch[1].toLowerCase()];
    }

    var avatarUrl = "";
    var imgMatch = rmHtml.match(/<img[^>]*src="(https:\/\/audio\.koemimi\.com\/i\/[^"]+)"/i);
    if (imgMatch) {
        avatarUrl = sanitizeHttpsUrl(decodeHtmlEntities(imgMatch[1]), true);
    }

    // Poster name is the first plain <span>...</span> inside rmHtml (skipping <span class="av ...">...</span>)
    var rmNoAv = rmHtml.replace(/<span[^>]*class="av[^"]*"[^>]*>[\s\S]*?<\/span>/gi, "");
    var spanMatches = [];
    var spanRe = /<span>([\s\S]*?)<\/span>/g;
    var sm;
    while ((sm = spanRe.exec(rmNoAv)) !== null) {
        spanMatches.push(stripHtmlTags(sm[1]));
    }
    var rawArtist = options.forceArtist || (spanMatches.length > 0 ? spanMatches[0] : "Anonymous");
    var artist = sanitizeArtistName(rawArtist);

    var userId = options.forceUserId || extractUserIdFromAvatar(avatarUrl);

    var genreLabel = "";
    var rtgMatch = rowHtml.match(/<span class="rtg"[^>]*>([\s\S]*?)<\/span>\s*<\/span>/);
    if (rtgMatch) {
        var firstTag = rtgMatch[1].match(/<span>([^<]+)<\/span>/);
        if (firstTag) {
            var ft = stripHtmlTags(firstTag[1]);
            if (ft && ft.charAt(0) !== "#") genreLabel = ft;
        }
    }

    var subtitle = buildSafeSubtitle([catLabel, genreLabel], artist, "");

    var card = {
        kind: "track",
        id: makeClipId(clipId),
        title: title,
        artist: artist,
        webUrl: KOEMIMI_BASE + "/en/c/" + clipId
    };
    if (userId) {
        card.artists = [{ id: makeUserId(userId), title: artist }];
    }
    if (subtitle) card.subtitle = subtitle;
    if (durationMs != null) card.durationMs = durationMs;
    if (plays != null) card.plays = plays;
    if (avatarUrl) card.artworkUrl = avatarUrl;
    else if (options.fallbackArtworkUrl) card.artworkUrl = options.fallbackArtworkUrl;

    return card;
}

function parseClipList(listHtml, opts) {
    if (!listHtml) return [];
    var rows = listHtml.match(/<li class="vrow"[\s\S]*?<\/li>/g) || [];
    var out = [];
    var seen = {};
    for (var i = 0; i < rows.length; i++) {
        var card = parseClipRow(rows[i], opts);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        out.push(card);
    }
    return out;
}

function parseUserRankList(listHtml) {
    if (!listHtml) return [];
    var rows = listHtml.match(/<li class="vrow"[\s\S]*?<\/li>/g) || [];
    var out = [];
    var seen = {};
    for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var uidMatch = row.match(/data-user-id="([A-Za-z0-9_-]{4,64})"/);
        if (!uidMatch) continue;
        var userId = uidMatch[1];
        var cardId = makeUserId(userId);
        if (seen[cardId]) continue;

        var nameMatch = row.match(/data-testid="user-rank-link"[^>]*>([\s\S]*?)<\/a>/);
        var title = nameMatch ? stripHtmlTags(nameMatch[1]) : "";
        if (!title) continue;
        if (title.length > 200) title = trimText(title.slice(0, 200));

        var avatarUrl = "";
        var imgMatch = row.match(/<img[^>]*src="(https:\/\/audio\.koemimi\.com\/i\/[^"]+)"/i);
        if (imgMatch) {
            avatarUrl = sanitizeHttpsUrl(decodeHtmlEntities(imgMatch[1]), true);
        }

        var plays = null;
        var playsDisplay = "";
        var scoreMatch = row.match(/data-testid="user-rank-score"[^>]*data-score="(\d+)"[^>]*>([\s\S]*?)<\/span>/);
        if (scoreMatch) {
            plays = parseInt(scoreMatch[1], 10);
            playsDisplay = stripHtmlTags(scoreMatch[2]);
        }

        var postsText = "";
        var postsMatch = row.match(/data-testid="user-rank-clips"[^>]*>([\s\S]*?)<\/span>/);
        if (postsMatch) {
            postsText = stripHtmlTags(postsMatch[1]);
        }

        var subParts = [];
        if (postsText) subParts.push(postsText);
        if (playsDisplay) subParts.push(playsDisplay + " plays");
        var subtitle = buildSafeSubtitle(subParts, title, "");

        var card = {
            kind: "artist",
            id: cardId,
            title: title,
            webUrl: KOEMIMI_BASE + "/en/u/" + userId
        };
        if (subtitle) card.subtitle = subtitle;
        if (plays != null && isFinite(plays) && plays >= 0) card.plays = plays;
        if (avatarUrl) card.artworkUrl = avatarUrl;

        seen[cardId] = true;
        out.push(card);
    }
    return out;
}

function extractRscPayload(html) {
    var parts = [];
    var re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
    var m;
    while ((m = re.exec(String(html || ""))) !== null) {
        try {
            parts.push(JSON.parse("\"" + m[1] + "\""));
        } catch (_) {}
    }
    return parts.join("");
}

function extractClipAudioUrl(html, clipId) {
    var rsc = extractRscPayload(html);
    var safeId = String(clipId || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // 1. Match the clip's own track object in the decoded RSC stream
    if (rsc && safeId) {
        var exactRe = new RegExp("\"id\":\"" + safeId + "\"[^{}]{0,600}\"src\":\"(https:\\/\\/audio\\.koemimi\\.com\\/a\\/[^\"]+)\"");
        var em = rsc.match(exactRe);
        if (em && em[1]) {
            var u1 = sanitizeHttpsUrl(em[1], true);
            if (u1) return u1;
        }
    }

    // 2. Fallback: match any audio URL starting with /a/<clipId>- in RSC or raw HTML
    if (safeId) {
        var directRe = new RegExp("https:\\/\\/audio\\.koemimi\\.com\\/a\\/" + safeId + "-[A-Za-z0-9_.-]+\\.(?:m4a|mp4|mp3|webm)", "i");
        var dm = (rsc || "").match(directRe) || String(html || "").match(directRe);
        if (dm && dm[0]) {
            var u2 = sanitizeHttpsUrl(dm[0], true);
            if (u2) return u2;
        }
    }

    // 3. Last resort: first track.src in RSC
    if (rsc) {
        var firstRe = /"track":\{[^{}]{0,600}"src":"(https:\/\/audio\.koemimi\.com\/a\/[^"]+)"/;
        var fm = rsc.match(firstRe);
        if (fm && fm[1]) {
            var u3 = sanitizeHttpsUrl(fm[1], true);
            if (u3) return u3;
        }
    }
    return "";
}

function parseClipPage(html, clipId) {
    var artMatch = String(html || "").match(/<article[^>]*data-testid="clip-page"[^>]*>([\s\S]*?)<\/article>/i);
    var art = artMatch ? artMatch[1] : String(html || "");

    var titleMatch = art.match(/<h1[^>]*data-testid="clip-title"[^>]*>([\s\S]*?)<\/h1>/i);
    var title = titleMatch ? stripHtmlTags(titleMatch[1]) : "";

    var genreMatch = art.match(/data-testid="clip-genre"[^>]*>([\s\S]*?)<\/a>/i);
    var genreLabel = genreMatch ? stripHtmlTags(genreMatch[1]) : "";

    var catLabel = "";
    var catMatch = art.match(/<span class="cc cat-([a-z]+)"/i);
    if (catMatch && ALLOWED_CATEGORIES[catMatch[1].toLowerCase()]) {
        catLabel = ALLOWED_CATEGORIES[catMatch[1].toLowerCase()];
    }

    var plays = null;
    var playMatch = art.match(/data-testid="play-count"[^>]*>([\s\S]*?)<\/b>/i);
    if (playMatch) plays = parsePlayCount(stripHtmlTags(playMatch[1]));

    var durationMs = null;
    var waveMax = art.match(/data-testid="waveform"[^>]*aria-valuemax="(\d+)"/i) || art.match(/aria-valuemax="(\d+)"[^>]*data-testid="waveform"/i);
    if (waveMax) {
        var sec = parseInt(waveMax[1], 10);
        if (isFinite(sec) && sec > 0 && sec < 86400) durationMs = sec * 1000;
    }
    if (durationMs == null) {
        var ptime = art.match(/data-testid="player-time"[^>]*><span>[^<]*<\/span><span>([^<]+)<\/span>/i);
        if (ptime) durationMs = parseDurationMs(ptime[1]);
    }

    // Scope strictly to the creator <div class="who">...</div> block before <div class="player"
    var whoIdx = art.indexOf("<div class=\"who\">");
    var playerIdx = art.indexOf("<div class=\"player\"");
    var whoBlock = (whoIdx !== -1 && playerIdx > whoIdx) ? art.slice(whoIdx, playerIdx) : "";

    var userId = "";
    var rawArtist = "Anonymous";
    var userLink = whoBlock.match(/href="\/(?:(?:en|ja|ko|zh|zh-hant)\/)?u\/([A-Za-z0-9_-]{4,64})"[^>]*>([\s\S]*?)<\/a>/i);
    if (userLink) {
        userId = userLink[1];
        rawArtist = stripHtmlTags(userLink[2]);
    } else {
        var boldName = whoBlock.match(/<b>([\s\S]*?)<\/b>/i);
        if (boldName) rawArtist = stripHtmlTags(boldName[1]);
    }
    var artist = sanitizeArtistName(rawArtist);

    var avatarUrl = "";
    var whoImg = whoBlock.match(/<img[^>]*src="(https:\/\/audio\.koemimi\.com\/i\/[^"]+)"/i);
    if (whoImg) {
        avatarUrl = sanitizeHttpsUrl(decodeHtmlEntities(whoImg[1]), true);
    }

    var subtitle = buildSafeSubtitle([catLabel, genreLabel], artist, "");

    var trackCard = null;
    if (title) {
        trackCard = {
            kind: "track",
            id: makeClipId(clipId),
            title: title.length > 290 ? trimText(title.slice(0, 290)) : title,
            artist: artist,
            webUrl: KOEMIMI_BASE + "/en/c/" + clipId
        };
        if (userId) {
            trackCard.artists = [{ id: makeUserId(userId), title: artist }];
        }
        if (subtitle) trackCard.subtitle = subtitle;
        if (durationMs != null) trackCard.durationMs = durationMs;
        if (plays != null) trackCard.plays = plays;
        if (avatarUrl) trackCard.artworkUrl = avatarUrl;
    }

    // Related clips: next-card + next-list
    var related = [];
    var seenRel = {};
    seenRel[makeClipId(clipId)] = true;

    var nextCardMatch = art.match(/<a[^>]*data-testid="next-card"[^>]*>([\s\S]*?)<\/a>/i);
    if (nextCardMatch) {
        var ncTag = nextCardMatch[0];
        var ncIdM = ncTag.match(/data-clip-id="([A-Za-z0-9_-]{4,64})"/);
        var ncTitleM = nextCardMatch[1].match(/<b>([\s\S]*?)<\/b>/i);
        var ncMetaM = nextCardMatch[1].match(/<span class="num">([\s\S]*?)<\/span>/i);
        if (ncIdM && ncTitleM) {
            var ncId = ncIdM[1];
            var ncCardId = makeClipId(ncId);
            var ncTitle = stripHtmlTags(ncTitleM[1]);
            var ncArtist = "Anonymous";
            var ncDur = null;
            if (ncMetaM) {
                var metaText = stripHtmlTags(ncMetaM[1]);
                var metaParts = metaText.split("·");
                if (metaParts.length >= 1) ncArtist = sanitizeArtistName(metaParts[0]);
                if (metaParts.length >= 2) ncDur = parseDurationMs(metaParts[metaParts.length - 1]);
            }
            if (ncTitle && !seenRel[ncCardId]) {
                var ncCard = {
                    kind: "track",
                    id: ncCardId,
                    title: ncTitle,
                    artist: ncArtist,
                    webUrl: KOEMIMI_BASE + "/en/c/" + ncId
                };
                if (ncDur != null) ncCard.durationMs = ncDur;
                seenRel[ncCardId] = true;
                related.push(ncCard);
            }
        }
    }

    var nextListHtml = extractOlByTestId(art, "next-list");
    var nextListCards = parseClipList(nextListHtml);
    for (var i = 0; i < nextListCards.length; i++) {
        var rc = nextListCards[i];
        if (!seenRel[rc.id]) {
            seenRel[rc.id] = true;
            related.push(rc);
        }
    }

    var audioUrl = extractClipAudioUrl(html, clipId);

    return {
        trackCard: trackCard,
        relatedTracks: related,
        audioUrl: audioUrl,
        mimeType: mimeTypeFromAudioUrl(audioUrl)
    };
}

function parseUserPage(html, userId, isFirstPage) {
    var titleMatch = String(html || "").match(/<h1[^>]*data-testid="poster-title"[^>]*>([\s\S]*?)<\/h1>/i);
    var rawTitle = titleMatch ? stripHtmlTags(titleMatch[1]) : "";
    var safeTitle = sanitizeArtistName(rawTitle);

    var profTopMatch = String(html || "").match(/<div class="prof-top">([\s\S]*?)<\/div>\s*<\/div>/i);
    var profTop = profTopMatch ? profTopMatch[1] : "";
    var avatarUrl = "";
    var imgMatch = profTop.match(/<img[^>]*src="(https:\/\/audio\.koemimi\.com\/i\/[^"]+)"/i);
    if (imgMatch) {
        avatarUrl = sanitizeHttpsUrl(decodeHtmlEntities(imgMatch[1]), true);
    }

    var sinceMatch = profTop.match(/<p class="muted">([\s\S]*?)<\/p>/i);
    var sinceText = sinceMatch ? stripHtmlTags(sinceMatch[1]) : "";

    var bioMatch = String(html || "").match(/<p[^>]*data-testid="member-bio"[^>]*>([\s\S]*?)<\/p>/i);
    var description = bioMatch ? cleanDescription(bioMatch[1]) : "";

    var fansMatch = String(html || "").match(/data-testid="fan-count"[^>]*>([\s\S]*?)<\/dd>/i);
    var fansText = fansMatch ? stripHtmlTags(fansMatch[1]) : "";

    var totalPlaysMatch = String(html || "").match(/data-testid="member-total-plays"[^>]*>([\s\S]*?)<\/dd>/i);
    var totalPlaysText = totalPlaysMatch ? stripHtmlTags(totalPlaysMatch[1]) : "";

    var trackCount = null;
    var statsMatch = String(html || "").match(/<dl class="stats">([\s\S]*?)<\/dl>/i);
    if (statsMatch) {
        var audioStat = statsMatch[1].match(/<div><dd[^>]*>([\s\S]*?)<\/dd><dt>Audio<\/dt><\/div>/i);
        if (audioStat) {
            var tc = parsePlayCount(stripHtmlTags(audioStat[1]));
            if (tc != null) trackCount = tc;
        }
    }

    var subParts = [];
    if (fansText && fansText !== "0") subParts.push(fansText + " fans");
    if (totalPlaysText) subParts.push(totalPlaysText + " plays");
    if (subParts.length === 0 && sinceText) subParts.push(sinceText);
    var subtitle = buildSafeSubtitle(subParts, rawTitle || safeTitle, "");

    var rowOpts = {
        forceArtist: rawTitle || safeTitle,
        forceUserId: userId,
        fallbackArtworkUrl: avatarUrl || ""
    };

    var tracks = [];
    var seen = {};
    if (isFirstPage) {
        var pinnedHtml = extractOlByTestId(html, "pinned-clip");
        var pinnedCards = parseClipList(pinnedHtml, rowOpts);
        for (var p = 0; p < pinnedCards.length; p++) {
            if (!seen[pinnedCards[p].id]) {
                seen[pinnedCards[p].id] = true;
                tracks.push(pinnedCards[p]);
            }
        }
    }
    var listHtml = extractOlByTestId(html, "clip-list");
    var listCards = parseClipList(listHtml, rowOpts);
    for (var i = 0; i < listCards.length; i++) {
        if (!seen[listCards[i].id]) {
            seen[listCards[i].id] = true;
            tracks.push(listCards[i]);
        }
    }

    var info = {
        title: rawTitle || safeTitle,
        webUrl: KOEMIMI_BASE + "/en/u/" + userId
    };
    if (subtitle) info.subtitle = subtitle;
    if (avatarUrl) info.artworkUrl = avatarUrl;
    if (description) info.description = description;
    if (trackCount != null) info.trackCount = trackCount;

    var next = extractNextPage(html);

    return {
        found: !!rawTitle,
        info: info,
        tracks: tracks,
        next: next
    };
}

function parseCountedTags(html) {
    var out = [];
    var seen = {};
    var re = /href="\/en\?tag=([^"&]+)[^"]*">#(?:<!--\s*-->)?([^<]+?)(?:<!--\s*-->)?\s*\((\d+)\)<\/a>/g;
    var m;
    while ((m = re.exec(String(html || ""))) !== null) {
        var rawTag = "";
        try {
            rawTag = decodeURIComponent(m[1]);
        } catch (_) {
            rawTag = m[1];
        }
        var label = trimText(decodeHtmlEntities(m[2]));
        var count = parseInt(m[3], 10);
        if (!rawTag || !label || !isFinite(count) || count < 1) continue;
        var input = "tag:" + rawTag;
        if (seen[input]) continue;
        seen[input] = true;
        out.push({
            title: "#" + label,
            input: input,
            group: "Popular Tags"
        });
    }
    return out;
}
