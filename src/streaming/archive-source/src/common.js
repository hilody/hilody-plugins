var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

var ERROR_KIND = {
    AUTH: "auth",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported",
    NETWORK: "network",
    INVALID_RESPONSE: "invalidResponse"
};

function trimText(str) {
    return String(str || "").replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function decodeHtml(html) {
    if (Array.isArray(html)) html = html.filter(Boolean).join(", ");
    if (!html || typeof html !== "string") return "";
    return html
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, function(m, dec) { return String.fromCharCode(dec); })
        .replace(/&#x([0-9a-f]+);/gi, function(m, hex) { return String.fromCharCode(parseInt(hex, 16)); })
        .trim();
}

// `creator` is one name or a list of them: keep the names that fit a 100-character line.
function archiveArtists(creator) {
    var list = Array.isArray(creator) ? creator : [creator];
    var out = [];
    var length = 0;
    var seen = {};
    for (var i = 0; i < list.length && out.length < 10; i++) {
        // Uploaders put links and translator notes in `creator`: neither names the artist.
        var name = decodeHtml(list[i])
            .replace(/(?:https?:\/\/|www\.)[^\s\/]*(?:\/(?![\-\u2013\u2014])[^\s\/]*)*\/?/gi, "")
            .replace(/\s*\((?:transl\.|translated)[^)]*\)\s*$/i, "")
            .replace(/^[\s\-\u2013\u2014]+/, "")
            .slice(0, 100).trim();
        if (!name || seen["=" + name.toLowerCase()]) continue;
        seen["=" + name.toLowerCase()] = true;
        length += name.length + (out.length ? 2 : 0);
        if (length > 100) break;
        out.push({ id: "", title: name });
    }
    return out;
}

function artistLine(artists) {
    return artists.map(function (a) { return a.title; }).join(", ");
}

function archiveGet(url, headers) {
    var reqHeaders = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json, text/plain, */*"
    };
    if (headers) {
        for (var k in headers) {
            if (Object.prototype.hasOwnProperty.call(headers, k)) reqHeaders[k] = headers[k];
        }
    }

    var res = fetch(url, {
        method: "GET",
        headers: reqHeaders,
        timeout: 15000
    });

    if (!res.ok) {
        var msg = "Internet Archive HTTP " + res.status;
        if (res.status === 429) {
            return { failure: Response.error(msg, { kind: ERROR_KIND.NETWORK, retryAfterSec: 5 }) };
        }
        return { failure: Response.error(msg, { kind: ERROR_KIND.NETWORK }) };
    }

    return { res: res };
}

// Storage helpers (Quota-safe < 64 KiB)
var CACHE_PREFIX = "ia:";

function getStorage() {
    if (typeof cacheStorage !== "undefined" && cacheStorage) {
        return cacheStorage;
    }
    if (typeof localStorage !== "undefined" && localStorage) {
        return localStorage;
    }
    return null;
}

function cacheGet(key) {
    var store = getStorage();
    if (!store) return null;
    try {
        var raw = store.getItem(CACHE_PREFIX + key);
        if (!raw) return null;
        var entry = safeJsonParse(raw);
        if (!entry || !entry.e || entry.e < Date.now()) {
            try { store.removeItem(CACHE_PREFIX + key); } catch (ignored) {}
            return null;
        }
        return entry.v;
    } catch (e) {
        return null;
    }
}

function cacheSet(key, value, ttlMs) {
    var store = getStorage();
    if (!store) return;
    try {
        var entry = {
            v: value,
            e: Date.now() + (ttlMs || 300000)
        };
        store.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (quotaError) {}
}

function extractArchiveId(str) {
    var text = trimText(str);
    if (!text) return { identifier: "", filename: "" };

    // Compound format: identifier:filename
    var colonIdx = text.indexOf(":");
    if (colonIdx > 0 && !text.startsWith("http")) {
        return {
            identifier: text.substring(0, colonIdx).trim(),
            filename: text.substring(colonIdx + 1).trim()
        };
    }

    // URL format: archive.org/download/{identifier}/{filename...}
    var downloadMatch = text.match(/archive\.org\/download\/([^/?#]+)(?:\/(.+))?/i);
    if (downloadMatch) {
        return {
            identifier: decodeURIComponent(downloadMatch[1] || ""),
            filename: downloadMatch[2] ? decodeURIComponent(downloadMatch[2]) : ""
        };
    }

    // URL format: archive.org/details/{identifier}
    var detailsMatch = text.match(/archive\.org\/details\/([^/?#]+)/i);
    if (detailsMatch) {
        return {
            identifier: decodeURIComponent(detailsMatch[1] || ""),
            filename: ""
        };
    }

    // Pure identifier
    if (/^[a-zA-Z0-9_.-]+$/.test(text)) {
        return { identifier: text, filename: "" };
    }

    return { identifier: "", filename: "" };
}

function encodePath(filePath) {
    return filePath.split("/").map(function(part) {
        return encodeURIComponent(part);
    }).join("/");
}

function buildStreamUrl(identifier, filename) {
    return "https://archive.org/download/" + encodeURIComponent(identifier) + "/" + encodePath(filename);
}

function parseArchiveDoc(doc) {
    if (!doc || !doc.identifier) return null;
    var id = String(doc.identifier).trim();
    var title = decodeHtml(doc.title) || id;
    var artists = archiveArtists(doc.creator);
    var artist = artistLine(artists);
    if (artist.toLowerCase() === "internet archive") {
        artist = "";
        artists = [];
    }
    var artworkUrl = "https://archive.org/services/img/" + encodeURIComponent(id);

    var card = {
        kind: "track",
        id: id,
        title: title,
        artists: artists,
        artworkUrl: artworkUrl,
        webUrl: "https://archive.org/details/" + encodeURIComponent(id)
    };
    if (artist) card.artist = artist;
    var yearMatch = doc.year ? String(doc.year).match(/\b(19|20)\d{2}\b/) : null;
    if (yearMatch) card.subtitle = yearMatch[0];
    return card;
}

// By extension only: the format of a checksum list (.ffp) is "Flac FingerPrint".
function isAudioFile(f) {
    return Boolean(f && f.name) && /\.(mp3|flac|ogg|m4a)$/i.test(f.name);
}

function findBestAudioFile(files, preferredFormat) {
    if (!Array.isArray(files) || files.length === 0) return null;

    var audioList = [];
    for (var i = 0; i < files.length; i++) {
        if (isAudioFile(files[i])) {
            audioList.push(files[i]);
        }
    }
    if (audioList.length === 0) return null;

    // 1. If preferred format matches
    if (preferredFormat) {
        var prefUpper = preferredFormat.toUpperCase();
        for (var j = 0; j < audioList.length; j++) {
            var f = audioList[j];
            var fFmt = String(f.format || "").toUpperCase();
            if (prefUpper === "FLAC" && (fFmt.indexOf("FLAC") !== -1 || f.name.toLowerCase().endsWith(".flac"))) {
                return f;
            }
            if (prefUpper.indexOf("128KBPS") !== -1 && fFmt.indexOf("128KBPS") !== -1) {
                return f;
            }
            if (prefUpper.indexOf("VBR") !== -1 && fFmt.indexOf("VBR") !== -1) {
                return f;
            }
        }
    }

    // 2. Default priority: VBR MP3 -> any MP3 -> FLAC -> others
    for (var k = 0; k < audioList.length; k++) {
        var fmt = String(audioList[k].format || "").toUpperCase();
        if (fmt.indexOf("VBR MP3") !== -1) return audioList[k];
    }
    for (var l = 0; l < audioList.length; l++) {
        var name = audioList[l].name.toLowerCase();
        if (name.endsWith(".mp3")) return audioList[l];
    }

    return audioList[0];
}

// `length` is seconds ("243.04") or a clock ("04:03", "1:02:03"). Anything else is no duration.
function parseDurationMs(length) {
    var match = /^(?:(?:(\d+):)?(\d+):)?(\d+(?:\.\d+)?)$/.exec(trimText(length));
    if (!match) return 0;
    var seconds = (Number(match[1] || 0) * 60 + Number(match[2] || 0)) * 60 + Number(match[3]);
    return Math.round(seconds * 1000);
}

function preferredAudioFormat() {
    if (typeof localConfig === "undefined" || !localConfig) return null;
    return localConfig.getItem("audioFormat");
}

// One entry per song. The formats of a song share the file name up to the extension and
// the bitrate suffix. `original` is not the key: it can name a source that was never
// uploaded, or junk shared by unrelated files.
function groupSongs(files, preferredFormat) {
    var groups = {};
    var keys = [];
    for (var i = 0; i < files.length; i++) {
        if (!isAudioFile(files[i])) continue;
        var key = "=" + files[i].name.replace(/\.[a-z0-9]+$/i, "").replace(/_(?:64kb|128kb|vbr)$/i, "").toLowerCase();
        if (!groups[key]) {
            groups[key] = [];
            keys.push(key);
        }
        groups[key].push(files[i]);
    }

    return keys.map(function (k) {
        var group = groups[k];
        var file = findBestAudioFile(group, preferredFormat);
        // Ogg derivatives often carry no title: borrow what the chosen file lacks.
        function field(name) {
            if (file[name]) return file[name];
            for (var j = 0; j < group.length; j++) {
                if (group[j][name]) return group[j][name];
            }
            return "";
        }
        return {
            name: file.name,
            title: field("title"),
            creator: field("creator"),
            durationMs: parseDurationMs(field("length"))
        };
    });
}

function trackCards(identifier, files, albumArtists, artworkUrl) {
    return groupSongs(files, preferredAudioFormat()).map(function (song) {
        var artists = archiveArtists(song.creator);
        if (!artists.length) artists = albumArtists;
        var card = {
            kind: "track",
            id: identifier + ":" + song.name,
            title: decodeHtml(song.title || song.name.replace(/\.[a-zA-Z0-9]+$/, "")),
            artist: artistLine(artists),
            artists: artists,
            artworkUrl: artworkUrl,
            webUrl: "https://archive.org/details/" + encodeURIComponent(identifier)
        };
        if (song.durationMs > 0) card.durationMs = song.durationMs;
        return card;
    });
}
