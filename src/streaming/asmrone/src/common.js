/**
 * Shared helpers for the Hilody ASMR.one streaming plugin.
 */

var ASMR_BASE = "https://asmr.one";
var ASMR_API = "https://api.asmr.one";
var ASMR_HEADERS = {
    "Accept": "application/json",
    "Referer": "https://www.asmr.one/",
    "Origin": "https://www.asmr.one"
};

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    RATE_LIMITED: "rateLimited",
    UNAVAILABLE: "unavailable",
    INVALID_RESPONSE: "invalidResponse"
};

var AUDIO_EXT = /\.(mp3|wav|flac|m4a|aac|ogg|opus|mp4)$/i;
var SUB_EXT = /\.(lrc|vtt|srt)$/i;

function trimText(v) {
    if (v == null) return "";
    return String(v).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function apiGet(path) {
    var res = fetch(ASMR_API + path, { headers: ASMR_HEADERS, timeout: 15000 });
    if (res.status === 429) {
        return { ok: false, error: "ASMR.one rate limited", kind: ERROR_KIND.RATE_LIMITED };
    }
    if (!res.ok) {
        return { ok: false, error: "ASMR.one HTTP " + res.status, kind: ERROR_KIND.SERVER };
    }
    var json = safeJsonParse(res.text());
    if (json == null) {
        return { ok: false, error: "Invalid JSON from ASMR.one", kind: ERROR_KIND.INVALID_RESPONSE };
    }
    return { ok: true, json: json };
}

function extractWorkId(input) {
    var s = trimText(input);
    if (/^\d+$/.test(s)) return s;
    var m = s.match(/(?:\/work\/)?[A-Z]{2}0*(\d+)/i);
    return m && m[1] ? m[1] : "";
}

// Voice actors (up to 3), else the circle. ASMR.one has no artist pages: no IDs.
function workArtists(w) {
    if (!w) return [];
    var vas = Array.isArray(w.vas) ? w.vas : [];
    var list = [];
    for (var i = 0; i < vas.length && list.length < 3; i++) {
        var n = trimText(vas[i] && vas[i].name);
        if (n) list.push({ title: n });
    }
    var circle = trimText(w.name || (w.circle && w.circle.name));
    if (!list.length && circle) list.push({ title: circle });
    return list;
}

function workArtist(w) {
    return workArtists(w).map(function (a) { return a.title; }).join(", ") || "Circle";
}

function parseWorkCard(w) {
    if (!w || !w.id || !w.title) return null;
    var card = {
        kind: "album",
        id: String(w.id),
        title: trimText(w.title),
        artist: workArtist(w),
        artists: workArtists(w),
        artworkUrl: ASMR_API + "/api/cover/" + w.id + ".jpg?type=240x240",
        webUrl: ASMR_BASE + "/work/" + (w.source_id || ("RJ" + w.id))
    };
    var year = trimText(w.release || "").slice(0, 4);
    if (/^\d{4}$/.test(year)) {
        card.subtitle = year + (w.has_subtitle ? " · Sub" : "");
    } else if (w.has_subtitle) {
        card.subtitle = "Subtitled";
    }
    return card;
}

function baseName(title) {
    return trimText(title).replace(SUB_EXT, "").replace(AUDIO_EXT, "").toLowerCase();
}

function mimeFromTitle(title) {
    var t = String(title || "").toLowerCase();
    if (/\.flac$/.test(t)) return "audio/flac";
    if (/\.wav$/.test(t)) return "audio/wav";
    if (/\.m4a$|\.mp4$/.test(t)) return "audio/mp4";
    if (/\.ogg$/.test(t)) return "audio/ogg";
    if (/\.opus$/.test(t)) return "audio/opus";
    if (/\.aac$/.test(t)) return "audio/aac";
    return "audio/mpeg";
}

function encodeTrackId(hash, subHash, ext) {
    return String(hash) + "|" + String(subHash || "") + "|" + String(ext || "mp3");
}

function decodeTrackId(id) {
    var parts = String(id || "").split("|");
    return {
        hash: parts[0] || "",
        subHash: parts[1] || "",
        ext: parts[2] || "mp3"
    };
}

function walkAudioTracks(nodes, folderPath, workMeta, out) {
    if (!Array.isArray(nodes)) return;
    var subs = {};
    for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (n && n.type !== "folder" && SUB_EXT.test(n.title || "") && n.hash) {
            subs[baseName(n.title)] = String(n.hash);
        }
    }
    for (var j = 0; j < nodes.length; j++) {
        var node = nodes[j];
        if (!node) continue;
        if (node.type === "folder") {
            var nextPath = folderPath ? (folderPath + " / " + node.title) : String(node.title || "");
            walkAudioTracks(node.children || [], nextPath, workMeta, out);
            continue;
        }
        if (node.type !== "audio" || !node.hash) continue;
        var title = trimText(node.title || "Track");
        var extMatch = title.match(AUDIO_EXT);
        var ext = extMatch ? extMatch[1].toLowerCase() : "mp3";
        var subHash = subs[baseName(title)] || "";
        var track = {
            kind: "track",
            id: encodeTrackId(node.hash, subHash, ext),
            title: title.replace(AUDIO_EXT, ""),
            artist: workMeta.artist,
            artists: workMeta.artists,
            album: workMeta.title,
            albums: [{ id: workMeta.id, title: workMeta.title }],
            artworkUrl: workMeta.artworkUrl,
            webUrl: workMeta.webUrl
        };
        if (node.duration > 0) track.durationMs = Math.round(Number(node.duration) * 1000);
        out.push(track);
    }
}
