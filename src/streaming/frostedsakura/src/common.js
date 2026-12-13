/**
 * Shared helpers for the Hilody Frostedsakura Stash streaming plugin (OpenList API).
 */

var FS_BASE = "https://stash.frostedsakura.my.id";
var AUDIO_EXT = /\.(mp3|wav|flac|m4a|aac|ogg|opus|mp4|mkv|webm)$/i;

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    UNAVAILABLE: "unavailable",
    INVALID_RESPONSE: "invalidResponse"
};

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

function fsApi(action, body) {
    var payload = {};
    for (var k in body) {
        if (body.hasOwnProperty(k)) payload[k] = body[k];
    }
    payload.password = "";
    var res = fetch(FS_BASE + "/api/fs/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(payload),
        timeout: 15000
    });
    if (!res.ok) {
        return { ok: false, error: "Frostedsakura HTTP " + res.status, kind: ERROR_KIND.SERVER };
    }
    var json = safeJsonParse(res.text());
    if (!json || json.code !== 200 || !json.data) {
        return { ok: false, error: (json && json.message) || "Invalid OpenList response", kind: ERROR_KIND.INVALID_RESPONSE };
    }
    return { ok: true, data: json.data };
}

function encodePathUrl(path) {
    return FS_BASE + String(path || "").split("/").map(encodeURIComponent).join("/");
}

function folderToAlbumCard(fullPath, entry) {
    if (!entry || !entry.name) return null;
    var parent = String(fullPath).replace(/\/[^\/]*$/, "").replace(/^\/+/, "");
    return {
        kind: "album",
        id: String(fullPath),
        title: trimText(entry.name),
        artist: parent || "VTuber Archive",
        webUrl: encodePathUrl(fullPath)
    };
}

function mimeFromFileName(name) {
    var n = String(name || "").toLowerCase();
    if (/\.flac$/.test(n)) return "audio/flac";
    if (/\.wav$/.test(n)) return "audio/wav";
    if (/\.m4a$|\.mp4$/.test(n)) return "audio/mp4";
    if (/\.ogg$/.test(n)) return "audio/ogg";
    if (/\.opus$/.test(n)) return "audio/opus";
    if (/\.aac$/.test(n)) return "audio/aac";
    if (/\.webm$/.test(n)) return "audio/webm";
    return "audio/mpeg";
}
