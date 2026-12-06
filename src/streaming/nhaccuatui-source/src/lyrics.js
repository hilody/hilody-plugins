load("common.js");

var CREDIT = /^(bài hát|ca sĩ|sáng tác|nhạc sĩ|tác giả|trình bày|thể hiện|lời(?:\s+bài\s+hát)?|nhạc|beat|hòa âm|phối khí|đóng góp|karaoke)\s*[:：]/i;
var TIME_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g;
var META_LINE = /^\[[a-z]+:.*\]$/i;

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var id = trimText(input.id || "");
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
        return Response.error("The id is not a NhacCuaTui song key", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var got = nctGet("/song/lyric/detail", { songKey: id });
    if (got.failure) return got.failure;
    if (got.empty || !got.data) return Response.success(null);
    var data = got.data;

    var timedUrl = data.timedLyric;
    var failure = null;
    if (typeof timedUrl === "string" && timedUrl.indexOf(NCT_LRC_PREFIX) === 0) {
        var res;
        try {
            res = fetch(timedUrl);
        } catch (e) {
            failure = Response.error("Network error fetching lyric file: " + (e && e.message ? e.message : String(e)), { kind: ERROR_KIND.NETWORK });
            res = null;
        }
        if (res) {
            if (res.status === 200) {
                var hex = res.text("utf-8");
                var key = typeof data.keyDecryptLyric === "string" && data.keyDecryptLyric !== ""
                    ? data.keyDecryptLyric
                    : DEFAULT_DECRYPT_KEY;
                var rawLrc = decryptNctLyric(hex, key);
                if (rawLrc !== null) {
                    var clean = cleanLrc(rawLrc);
                    if (clean !== null) {
                        var hasSync = /\[\d{1,3}:\d{1,2}/.test(clean);
                        return Response.success({ data: clean, type: hasSync ? "lrc" : "txt" });
                    }
                }
            } else {
                failure = Response.error("HTTP " + res.status + " for the lyric file", { kind: "server" });
            }
        }
    }

    if (typeof data.content === "string" && data.content.trim() !== "") {
        var plain = stripCredits(data.content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")).trim();
        if (plain !== "") {
            return Response.success({ data: plain, type: "txt" });
        }
    }

    return failure || Response.success(null);
}

function cleanLrc(raw) {
    var text = stripCredits(String(raw || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
    var real = false;
    var all = text.split("\n");
    for (var i = 0; i < all.length; i++) {
        var c = content(all[i]);
        if (c !== "" && !META_LINE.test(c)) {
            real = true;
            break;
        }
    }
    return real ? text : null;
}

function content(line) {
    return line.replace(TIME_TAG, "").trim().normalize("NFC");
}

function stripCredits(text) {
    var all = text.split("\n");
    var start = 0;
    for (var i = 0; i < all.length; i++) {
        var c = content(all[i]);
        if (CREDIT.test(c)) start = i + 1;
        else if (c !== "" && !META_LINE.test(c)) break;
    }
    var end = all.length;
    while (end > start) {
        var d = content(all[end - 1]);
        if (d === "" || CREDIT.test(d)) end--;
        else break;
    }
    if (start === 0 && end === all.length) return text;
    return all.slice(start, end).join("\n");
}
