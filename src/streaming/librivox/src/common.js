/**
 * Shared helpers for the Hilody LibriVox audiobooks streaming plugin.
 */

var LV_BASE = "https://librivox.org";
var LV_API = "https://librivox.org/api/feed";
var IA_BASE = "https://archive.org";
var LV_UA = "Hilody/0.1.0 (+https://github.com/hilody/hilody)";
var PAGE_SIZE = 20;

var LV_CACHE_PREFIX = "lv:ch:";
var LV_CACHE_INDEX = "lv:ch:idx";
var LV_CACHE_MAX_BOOKS = 6;

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    RATE_LIMITED: "rateLimited",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported",
    INVALID_RESPONSE: "invalidResponse"
};

var LV_GENRES = [
    { title: "General Fiction", input: "General Fiction", group: "Fiction" },
    { title: "Science Fiction", input: "Science Fiction", group: "Fiction" },
    { title: "Fantasy Fiction", input: "Fantasy Fiction", group: "Fiction" },
    { title: "Detective Fiction", input: "Detective Fiction", group: "Fiction" },
    { title: "Romance", input: "Romance", group: "Fiction" },
    { title: "Historical Fiction", input: "Historical Fiction", group: "Fiction" },
    { title: "Horror & Supernatural", input: "Horror & Supernatural Fiction", group: "Fiction" },
    { title: "Short Stories", input: "Short Stories", group: "Fiction" },
    { title: "Children's Fiction", input: "Children's Fiction", group: "Fiction" },
    { title: "Myths & Fairy Tales", input: "Myths, Legends & Fairy Tales", group: "Fiction" },
    { title: "Humor", input: "Humor", group: "Fiction" },

    { title: "Poetry", input: "Poetry", group: "Poetry & Drama" },
    { title: "Drama", input: "Drama", group: "Poetry & Drama" },
    { title: "Greek & Latin Classics", input: "Classics (Greek & Latin Antiquity)", group: "Poetry & Drama" },

    { title: "History", input: "History", group: "Non-Fiction" },
    { title: "Biography & Autobiography", input: "Biography & Autobiography", group: "Non-Fiction" },
    { title: "Philosophy", input: "Philosophy", group: "Non-Fiction" },
    { title: "Science", input: "Science", group: "Non-Fiction" },
    { title: "Religion", input: "Religion", group: "Non-Fiction" },
    { title: "Essays & Short Works", input: "Essays & Short Works", group: "Non-Fiction" },
    { title: "Travel & Geography", input: "Travel & Geography", group: "Non-Fiction" },
    { title: "Memoirs", input: "Memoirs", group: "Non-Fiction" }
];

function trimText(v) {
    if (v == null) return "";
    return String(v).replace(/[\s\u00a0\uFEFF]+/g, " ").replace(/^\s+|\s+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function decodeHtmlEntities(str) {
    var s = String(str || "");
    if (!s || s.indexOf("&") === -1) return s;
    var named = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
        nbsp: " ",
        ndash: "\u2013",
        mdash: "\u2014",
        hellip: "\u2026",
        lsquo: "\u2018",
        rsquo: "\u2019",
        ldquo: "\u201c",
        rdquo: "\u201d",
        copy: "\u00a9",
        reg: "\u00ae",
        eacute: "\u00e9",
        egrave: "\u00e8",
        ecirc: "\u00ea",
        aacute: "\u00e1",
        agrave: "\u00e0",
        ouml: "\u00f6",
        uuml: "\u00fc",
        auml: "\u00e4",
        ccedil: "\u00e7",
        ntilde: "\u00f1"
    };
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, function (match, body) {
        if (body.charAt(0) === "#") {
            var code = body.charAt(1).toLowerCase() === "x"
                ? parseInt(body.slice(2), 16)
                : parseInt(body.slice(1), 10);
            if (!isNaN(code) && code > 0 && code <= 0x10ffff) {
                if (code <= 0xffff) return String.fromCharCode(code);
                if (typeof String.fromCodePoint === "function") return String.fromCodePoint(code);
            }
            return match;
        }
        var key = body.toLowerCase();
        return Object.prototype.hasOwnProperty.call(named, key) ? named[key] : match;
    });
}

function cleanInlineText(v) {
    if (v == null) return "";
    var s = String(v).replace(/<[^>]+>/g, " ");
    s = decodeHtmlEntities(s);
    // Strip control / bidi / zero-width chars
    s = s.replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\ufeff]/g, " ");
    return trimText(s);
}

function stripHtmlPlain(html) {
    if (html == null) return "";
    var s = String(html);
    s = s.replace(/\r\n?/g, "\n");
    s = s.replace(/<br\s*\/?>/gi, "\n");
    s = s.replace(/<\/(?:p|div|li|h[1-6]|blockquote|tr)>/gi, "\n\n");
    s = s.replace(/<[^>]+>/g, "");
    s = decodeHtmlEntities(s);
    s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\ufeff]/g, "");
    var lines = s.split("\n");
    var cleaned = [];
    for (var i = 0; i < lines.length; i++) {
        cleaned.push(lines[i].replace(/[ \t\u00a0]+/g, " ").replace(/^ +| +$/g, ""));
    }
    s = cleaned.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
    if (s.length > 4900) {
        s = s.slice(0, 4897).replace(/\s+\S*$/, "") + "...";
    }
    return s;
}

function getPreferredQuality() {
    try {
        if (typeof localConfig !== "undefined" && localConfig && typeof localConfig.getItem === "function") {
            var q = trimText(localConfig.getItem("quality") || "");
            if (q === "64") return "64";
            if (q === "128") return "128";
        }
    } catch (e) {}
    return "128";
}

function encodeAsciiUrl(url) {
    var s = trimText(url);
    if (!s) return "";
    // Percent-encode spaces and non-ASCII characters without breaking existing %XX escapes
    var out = "";
    for (var i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        var code = s.charCodeAt(i);
        if (code <= 0x20 || code >= 0x7f || ch === '"' || ch === "<" || ch === ">" || ch === "`" || ch === "{" || ch === "}" || ch === "|" || ch === "^") {
            out += encodeURIComponent(ch);
        } else {
            out += ch;
        }
    }
    return out;
}

function isAllowedHostUrl(url) {
    var m = String(url || "").match(/^https:\/\/([a-z0-9.-]+)(?:\/|$)/i);
    if (!m || !m[1]) return false;
    var host = m[1].toLowerCase();
    if (host === "librivox.org" || host === "archive.org" || host === "www.archive.org") return true;
    if (/^[a-z0-9-]+\.archive\.org$/.test(host)) return true;
    if (/^[a-z0-9-]+\.(?:us|ca)\.archive\.org$/.test(host)) return true;
    return false;
}

function normalizeArchiveUrl(url) {
    var s = trimText(url);
    if (!s) return "";
    if (s.indexOf("//") === 0) s = "https:" + s;
    s = s.replace(/^http:\/\//i, "https://");

    // Rewrite Archive.org node URLs (/13/items/<id>/<path>) or www.archive.org/download to canonical https://archive.org/download/<id>/<path>
    var nodeMatch = s.match(/^https:\/\/(?:[a-z0-9.-]+\.)?archive\.org\/\d+\/items\/([^\/?#]+)\/(.+)$/i);
    if (nodeMatch && nodeMatch[1] && nodeMatch[2]) {
        s = IA_BASE + "/download/" + nodeMatch[1] + "/" + nodeMatch[2];
    } else {
        s = s.replace(/^https:\/\/www\.archive\.org\//i, IA_BASE + "/");
    }

    s = encodeAsciiUrl(s);
    if (s.length > 2000) return "";
    return isAllowedHostUrl(s) ? s : "";
}

function normalizeLibrivoxUrl(url) {
    var s = trimText(url);
    if (!s) return "";
    if (s.indexOf("//") === 0) s = "https:" + s;
    s = s.replace(/^http:\/\//i, "https://");
    s = s.replace(/^https:\/\/www\.librivox\.org\//i, LV_BASE + "/");
    s = encodeAsciiUrl(s);
    if (s.length > 2000) return "";
    return /^https:\/\/librivox\.org\//i.test(s) ? s : "";
}

function lvFetch(url, extraHeaders) {
    var headers = {
        "User-Agent": LV_UA,
        "Accept": "application/json, text/plain, */*"
    };
    if (extraHeaders) {
        for (var k in extraHeaders) {
            if (Object.prototype.hasOwnProperty.call(extraHeaders, k)) {
                headers[k] = extraHeaders[k];
            }
        }
    }

    var currentUrl = url;
    for (var hop = 0; hop < 3; hop++) {
        var res;
        try {
            res = fetch(currentUrl, {
                method: "GET",
                headers: headers,
                timeout: 15000
            });
        } catch (err) {
            var name = err && err.name ? String(err.name) : "";
            var msg = err && err.message ? String(err.message) : "Network request failed";
            if (name === "RateLimitedError") {
                return { ok: false, error: msg, kind: ERROR_KIND.RATE_LIMITED, retryAfterSec: err.retryAfterSec || 5 };
            }
            return { ok: false, error: msg, kind: ERROR_KIND.NETWORK };
        }

        if (res.status >= 300 && res.status < 400) {
            var loc = res.header ? res.header("location") : null;
            if (loc) {
                var nextUrl = String(loc);
                if (nextUrl.indexOf("/") === 0) {
                    var originMatch = currentUrl.match(/^(https:\/\/[^\/]+)/i);
                    if (originMatch) nextUrl = originMatch[1] + nextUrl;
                }
                nextUrl = nextUrl.replace(/^http:\/\//i, "https://");
                if (isAllowedHostUrl(nextUrl)) {
                    currentUrl = nextUrl;
                    continue;
                }
            }
        }

        if (res.status === 429) {
            var ra = res.header ? parseInt(res.header("retry-after"), 10) : 5;
            return {
                ok: false,
                error: "LibriVox rate limited (HTTP 429)",
                kind: ERROR_KIND.RATE_LIMITED,
                retryAfterSec: (ra > 0 ? ra : 5)
            };
        }
        if (res.status === 404) {
            return { ok: false, notFound: true, status: 404, error: "Not found (HTTP 404)", kind: ERROR_KIND.UNAVAILABLE };
        }
        if (!res.ok) {
            return {
                ok: false,
                status: res.status,
                error: "LibriVox HTTP " + res.status,
                kind: res.status === 0 ? ERROR_KIND.NETWORK : ERROR_KIND.SERVER
            };
        }
        return { ok: true, res: res };
    }

    return { ok: false, error: "Too many redirects", kind: ERROR_KIND.SERVER };
}

function lvFetchJson(url, extraHeaders) {
    var lastErr = null;
    for (var attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0 && typeof sleep === "function") {
            sleep(300);
        }
        var out = lvFetch(url, extraHeaders);
        if (!out.ok) {
            lastErr = out;
            if (out.status && out.status >= 500 && out.status < 600 && attempt === 0) {
                continue;
            }
            return out;
        }
        var json = safeJsonParse(out.res.text());
        if (json && typeof json === "object") {
            return { ok: true, json: json };
        }
        lastErr = { ok: false, error: "Invalid JSON from LibriVox", kind: ERROR_KIND.INVALID_RESPONSE };
    }
    return lastErr || { ok: false, error: "Invalid JSON from LibriVox", kind: ERROR_KIND.INVALID_RESPONSE };
}

function extractIaIdentifier(book) {
    if (!book || typeof book !== "object") return "";
    var candidates = [book.url_iarchive, book.url_zip_file];
    if (Array.isArray(book.sections) && book.sections.length > 0 && book.sections[0]) {
        candidates.push(book.sections[0].listen_url);
    }
    for (var i = 0; i < candidates.length; i++) {
        var u = String(candidates[i] || "");
        var m = u.match(/archive\.org\/(?:details|compress|download)\/([^\/?#]+)/i);
        if (m && m[1]) return m[1];
    }
    return "";
}

function resolveBookArtwork(book) {
    if (!book || typeof book !== "object") return "";
    var raw = book.coverart_jpg || book.coverart_thumbnail || "";
    var art = normalizeArchiveUrl(raw);
    if (art) return art;
    var iaId = extractIaIdentifier(book);
    if (iaId) {
        return IA_BASE + "/services/img/" + encodeURIComponent(iaId);
    }
    return "";
}

var BAD_ARTIST_DURATION = /^\d{1,2}:\d{2}(?::\d{2})?$/;
var BAD_ARTIST_COUNT = /^\d[\d.,\s]*(?:K|M|B|T|N|Tr|T\u1ec9)?(?:\s*(?:views?|plays?|subscribers?|subs?|tracks?|songs?|stations?))?$/i;
var BAD_ARTIST_KIND = /^(?:track|song|video|videos|album|single|ep|playlist|genre)$/i;

function sanitizeSingleAuthor(name) {
    var s = cleanInlineText(name);
    if (!s) return "";
    // Remove parenthetical life years like "(1775 - 1817)" if accidentally attached
    s = s.replace(/\s*\(\s*\d{3,4}\s*[-\u2013]\s*\d{0,4}\s*\)\s*/g, " ");
    // Strip URLs if any
    s = s.replace(/https?:\/\/\S+|www\.\S+/gi, "");
    // Clean trailing separators / periods
    s = s.replace(/[,&\s]+$/g, "").replace(/\.+$/g, "");
    s = trimText(s);
    if (!s) return "";
    // Avoid sentence-like mid-string periods (keep standard titles like Dr. St. Mr. Mrs. Ms. Jr. Sr.)
    s = s.replace(/([A-Za-z\u00C0-\u024F]{3,})\.\s+/g, function (m, word) {
        if (/^(?:mrs|rev|hon|gen|col|capt|prof|sgt|pres|gov|sen|rep|vol|inc|ltd)$/i.test(word)) {
            return word + " ";
        }
        return word + " ";
    });
    // Collapse malformed separators
    s = s.replace(/,\s*&/g, " &").replace(/,\s{2,}/g, ", ");
    s = trimText(s).replace(/[,&.\s]+$/g, "");
    if (!s || s.toLowerCase() === "librivox") return "";
    if (BAD_ARTIST_DURATION.test(s) || BAD_ARTIST_COUNT.test(s) || BAD_ARTIST_KIND.test(s)) return "";
    if (s.length > 55) {
        s = s.slice(0, 55).replace(/\s+\S*$/, "").replace(/[,&.\s]+$/g, "");
    }
    return s;
}

function formatAuthorName(author) {
    if (!author || typeof author !== "object") return "";
    var first = cleanInlineText(author.first_name || "");
    var last = cleanInlineText(author.last_name || "");
    var full = (first && last) ? (first + " " + last) : (last || first);
    return sanitizeSingleAuthor(full);
}

function extractBookAuthors(book) {
    var rawAuthors = (book && Array.isArray(book.authors)) ? book.authors : [];
    var artists = [];
    var seen = {};
    for (var i = 0; i < rawAuthors.length; i++) {
        var a = rawAuthors[i];
        var name = formatAuthorName(a);
        if (!name) continue;
        var key = name.toLowerCase();
        if (seen[key]) continue;
        seen[key] = true;
        var entry = { title: name };
        if (a && a.id != null && /^\d+$/.test(String(a.id))) {
            entry.id = "author:" + String(a.id);
        }
        artists.push(entry);
        if (artists.length >= 5) break;
    }

    var display = "";
    if (artists.length === 0) {
        display = "Unknown Author";
    } else if (artists.length === 1) {
        display = artists[0].title;
    } else if (artists.length === 2) {
        var combined = artists[0].title + " & " + artists[1].title;
        display = combined.length <= 75 ? combined : artists[0].title;
    } else {
        var firstTwo = artists[0].title + ", " + artists[1].title;
        display = firstTwo.length <= 75 ? firstTwo : artists[0].title;
    }

    display = sanitizeSingleAuthor(display) || "Unknown Author";
    return { artist: display, artists: artists };
}

function formatDurationLabel(secs) {
    var n = parseInt(secs, 10);
    if (!n || n <= 0) return "";
    var hours = Math.floor(n / 3600);
    var mins = Math.floor((n % 3600) / 60);
    if (hours > 0 && mins > 0) return hours + "h " + mins + "m";
    if (hours > 0) return hours + "h";
    if (mins > 0) return mins + "m";
    return "1m";
}

function parsePlaytimeSeconds(val) {
    if (val == null) return 0;
    if (typeof val === "number") return isFinite(val) && val > 0 ? Math.round(val) : 0;
    var s = trimText(val);
    if (!s) return 0;
    if (/^\d+(?:\.\d+)?$/.test(s)) return Math.round(parseFloat(s));
    var parts = s.split(":");
    if (parts.length === 3) {
        return (parseInt(parts[0], 10) || 0) * 3600 + (parseInt(parts[1], 10) || 0) * 60 + (parseInt(parts[2], 10) || 0);
    }
    if (parts.length === 2) {
        return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
    }
    return 0;
}

function isSubtitleSegmentSafe(seg, artist, title) {
    var s = trimText(seg);
    if (!s) return false;
    var lower = s.toLowerCase();
    if (lower === "librivox") return false;
    if (/^(?:album|track|song|artist|playlist|genre|single|ep|video)$/i.test(lower)) return false;
    if (/^\d[\d.,\s]*\s*(?:tracks?|songs?|stations?)$/i.test(lower)) return false;
    if (/^(?:,\s*|and\s+)/i.test(lower)) return false;
    if (title && lower === String(title).trim().toLowerCase()) return false;
    if (artist) {
        var parts = String(artist).split(/\s*(?:,|&|\band\b|\bx\b|\u00d7)\s*/i);
        parts.push(String(artist));
        for (var i = 0; i < parts.length; i++) {
            var p = trimText(parts[i]).toLowerCase();
            if (p.length >= 2 && lower === p) return false;
        }
    }
    return true;
}

function buildSubtitle(segments, artist, title) {
    var kept = [];
    var seen = {};
    for (var i = 0; i < segments.length; i++) {
        var seg = cleanInlineText(segments[i]);
        if (!seg) continue;
        var key = seg.toLowerCase();
        if (seen[key]) continue;
        if (!isSubtitleSegmentSafe(seg, artist, title)) continue;
        seen[key] = true;
        kept.push(seg);
    }
    return kept.join(" \u00b7 ");
}

function formatBookSubtitle(book, artist, title) {
    var segs = [];
    if (book && book.language) {
        segs.push(book.language);
    }
    var durSecs = parsePlaytimeSeconds(book && (book.totaltimesecs || book.totaltime));
    var durLabel = formatDurationLabel(durSecs);
    if (durLabel) {
        segs.push(durLabel);
    } else if (book && book.copyright_year) {
        var yr = parseInt(book.copyright_year, 10);
        if (yr >= 1000 && yr <= 9999) segs.push(String(yr));
    }
    return buildSubtitle(segs, artist, title);
}

function bookToAlbumCard(book) {
    if (!book || book.id == null) return null;
    var idNum = trimText(book.id);
    if (!/^\d+$/.test(idNum)) return null;
    var title = cleanInlineText(book.title);
    if (!title) return null;
    if (title.length > 290) title = title.slice(0, 290);

    var auth = extractBookAuthors(book);
    var card = {
        kind: "album",
        id: "book:" + idNum,
        title: title,
        artist: auth.artist
    };
    if (auth.artists.length > 0) card.artists = auth.artists;

    var sub = formatBookSubtitle(book, auth.artist, title);
    if (sub) card.subtitle = sub;

    var art = resolveBookArtwork(book);
    if (art) card.artworkUrl = art;

    var web = normalizeLibrivoxUrl(book.url_librivox);
    if (web) card.webUrl = web;

    return card;
}

function fetchAudiobooks(params) {
    var parts = ["format=json"];
    for (var k in params) {
        if (Object.prototype.hasOwnProperty.call(params, k) && params[k] !== undefined && params[k] !== null && params[k] !== "") {
            parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])));
        }
    }
    var url = LV_API + "/audiobooks/?" + parts.join("&");
    var res = lvFetchJson(url);
    if (!res.ok) {
        if (res.notFound) return { ok: true, books: [] };
        return res;
    }
    var books = (res.json && Array.isArray(res.json.books)) ? res.json.books : [];
    return { ok: true, books: books };
}

function fetchAudiotracks(bookId) {
    var url = LV_API + "/audiotracks/?project_id=" + encodeURIComponent(String(bookId)) + "&format=json";
    var res = lvFetchJson(url);
    if (!res.ok) return res;
    var sections = (res.json && Array.isArray(res.json.sections)) ? res.json.sections : [];
    return { ok: true, sections: sections };
}

function fetchRssEnclosures(bookId) {
    var url = LV_BASE + "/rss/" + encodeURIComponent(String(bookId));
    var res = lvFetch(url, { "Accept": "application/rss+xml, application/xml, text/xml, */*" });
    if (!res.ok) return res;
    var xml = String(res.res.text() || "");
    var items = [];
    var re = /<item>([\s\S]*?)<\/item>/gi;
    var m;
    var idx = 0;
    while ((m = re.exec(xml)) !== null) {
        idx++;
        var block = m[1];
        var enc = block.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
        if (!enc || !enc[1]) continue;
        var titleMatch = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
        var durMatch = block.match(/<itunes:duration>([\s\S]*?)<\/itunes:duration>/i);
        items.push({
            id: "idx" + idx,
            section_number: String(idx),
            title: titleMatch ? cleanInlineText(titleMatch[1]) : ("Chapter " + idx),
            listen_url: decodeHtmlEntities(enc[1]),
            playtime: durMatch ? parsePlaytimeSeconds(durMatch[1]) : 0
        });
    }
    return { ok: true, sections: items };
}

function extractBookIdFromPageHtml(html) {
    var s = String(html || "");
    var m = s.match(/librivox\.org\/rss\/(\d+)/i);
    if (m && m[1]) return m[1];
    m = s.match(/\/rss\/(\d+)/i);
    return (m && m[1]) ? m[1] : "";
}

function resolveSlugToBookId(slug) {
    var cleanSlug = trimText(slug).replace(/^\/+|\/+$/g, "");
    if (!cleanSlug || !/^[a-z0-9][a-z0-9-]*$/i.test(cleanSlug)) {
        return { ok: false, error: "Invalid LibriVox book slug", kind: ERROR_KIND.UNAVAILABLE };
    }
    var url = LV_BASE + "/" + encodeURIComponent(cleanSlug) + "/";
    var res = lvFetch(url, { "Accept": "text/html, */*" });
    if (!res.ok) return res;
    var bookId = extractBookIdFromPageHtml(res.res.text());
    if (!bookId) {
        return { ok: false, error: "Could not locate LibriVox book ID on page", kind: ERROR_KIND.UNAVAILABLE };
    }
    return { ok: true, bookId: bookId };
}

function parseCatalogResultsHtml(html) {
    var books = [];
    var authorsMap = {};
    var authors = [];
    var seenIds = {};
    var re = /<li[^>]+class=["'][^"']*catalog-result[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi;
    var m;

    while ((m = re.exec(String(html || ""))) !== null) {
        var block = m[1];
        var h3 = block.match(/<h3[^>]*>\s*<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/h3>/i);
        if (!h3 || !h3[1]) continue;

        var href = trimText(h3[1]);
        var slugMatch = href.match(/^https?:\/\/(?:www\.)?librivox\.org\/([a-z0-9][a-z0-9-]+)\/?$/i);
        if (!slugMatch || !slugMatch[1]) continue;
        var slug = slugMatch[1];
        var cardId = "slug:" + slug;
        if (cardId.length > 200 || seenIds[cardId]) continue;

        var title = cleanInlineText(h3[2]);
        if (!title) continue;
        seenIds[cardId] = true;

        var imgMatch = block.match(/<img[^>]+src=["']([^"']+)["']/i);
        var art = imgMatch ? normalizeArchiveUrl(decodeHtmlEntities(imgMatch[1])) : "";

        // Parse authors in <p class="book-author">
        var authorBlockMatch = block.match(/<p[^>]+class=["'][^"']*book-author[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
        var cardArtists = [];
        if (authorBlockMatch && authorBlockMatch[1]) {
            var aRe = /<a[^>]+href=["']https?:\/\/(?:www\.)?librivox\.org\/author\/(\d+)["'][^>]*>([\s\S]*?)<\/a>/gi;
            var am;
            while ((am = aRe.exec(authorBlockMatch[1])) !== null) {
                var aId = am[1];
                var rawLabel = am[2];
                var dobMatch = rawLabel.match(/<span[^>]*class=["'][^"']*dod-dob[^"']*["'][^>]*>\s*\(([^)]+)\)\s*<\/span>/i);
                var lifeSpan = dobMatch ? cleanInlineText(dobMatch[1]).replace(/\s*-\s*/g, "\u2013") : "";
                var stripped = rawLabel.replace(/<span[^>]*class=["'][^"']*dod-dob[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, "");
                var aName = sanitizeSingleAuthor(stripped);
                if (!aName) continue;
                cardArtists.push({ id: "author:" + aId, title: aName });

                if (!authorsMap[aId]) {
                    var aCard = {
                        kind: "artist",
                        id: "author:" + aId,
                        title: aName,
                        webUrl: LV_BASE + "/author/" + aId
                    };
                    if (lifeSpan && isSubtitleSegmentSafe(lifeSpan, aName, aName)) {
                        aCard.subtitle = lifeSpan;
                    }
                    if (art) aCard.artworkUrl = art;
                    authorsMap[aId] = aCard;
                    authors.push(aCard);
                } else if (!authorsMap[aId].artworkUrl && art) {
                    authorsMap[aId].artworkUrl = art;
                }
            }
        }

        var displayArtist = "Unknown Author";
        if (cardArtists.length === 1) {
            displayArtist = cardArtists[0].title;
        } else if (cardArtists.length >= 2) {
            var joined = cardArtists[0].title + " & " + cardArtists[1].title;
            displayArtist = joined.length <= 75 ? joined : cardArtists[0].title;
        }

        var lang = "";
        var metaMatch = block.match(/<p[^>]+class=["'][^"']*book-meta[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
        if (metaMatch && metaMatch[1]) {
            var metaParts = cleanInlineText(metaMatch[1]).split("|");
            if (metaParts.length >= 1) {
                var lastPart = trimText(metaParts[metaParts.length - 1]);
                if (lastPart && !/^(?:complete|in progress|solo|collaborative|dramatic)$/i.test(lastPart)) {
                    lang = lastPart;
                }
            }
        }

        var card = {
            kind: "album",
            id: cardId,
            title: title,
            artist: displayArtist,
            webUrl: LV_BASE + "/" + encodeURIComponent(slug) + "/"
        };
        if (cardArtists.length > 0) card.artists = cardArtists.slice(0, 5);
        var sub = buildSubtitle(lang ? [lang] : [], displayArtist, title);
        if (sub) card.subtitle = sub;
        if (art) card.artworkUrl = art;
        books.push(card);
    }

    return { books: books, authors: authors };
}

function cacheBookChapters(bookId, map) {
    if (!bookId || !map) return;
    try {
        if (typeof localStorage === "undefined" || !localStorage) return;
        var key = LV_CACHE_PREFIX + String(bookId);
        var payload = JSON.stringify(map);
        // Guard against large books blowing 64 KiB quota
        if (payload.length > 16000) return;
        var idx = safeJsonParse(localStorage.getItem(LV_CACHE_INDEX)) || [];
        if (!Array.isArray(idx)) idx = [];
        var next = [String(bookId)];
        for (var i = 0; i < idx.length; i++) {
            if (idx[i] && idx[i] !== String(bookId)) {
                if (next.length < LV_CACHE_MAX_BOOKS) {
                    next.push(idx[i]);
                } else {
                    try { localStorage.removeItem(LV_CACHE_PREFIX + idx[i]); } catch (e) {}
                }
            }
        }
        localStorage.setItem(key, payload);
        localStorage.setItem(LV_CACHE_INDEX, JSON.stringify(next));
    } catch (e) {}
}

function readCachedChapterUrl(bookId, sectionKey) {
    if (!bookId || !sectionKey) return "";
    try {
        if (typeof localStorage === "undefined" || !localStorage) return "";
        var map = safeJsonParse(localStorage.getItem(LV_CACHE_PREFIX + String(bookId)));
        if (map && typeof map === "object" && typeof map[String(sectionKey)] === "string") {
            return map[String(sectionKey)];
        }
    } catch (e) {}
    return "";
}
