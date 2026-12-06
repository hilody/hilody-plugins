load("common.js");

var CREDIT = /^(bài hát|ca sĩ|sáng tác|nhạc sĩ|tác giả|trình bày|thể hiện|lời|nhạc|beat|hòa âm|phối khí)\s*:/i;
var TIME_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g;
var META_LINE = /^\[[a-z]+:.*\]$/i;

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var id = trimText(input.id || "");
    if (!/^[A-Za-z0-9]{1,32}$/.test(id)) {
        return Response.error("The id is not a ZingMP3 song id", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var got = zingGet("/lyric/get/lyric", { id: id });
    if (got.failure) return got.failure;
    var data = got.data || {};

    var failure = null;
    var file = data.file;
    if (typeof file === "string" && file.indexOf(ZING_LRC_PREFIX) === 0) {
        var res;
        try {
            res = fetch(file);
        } catch (e) {
            failure = Response.error("Network error fetching lyric file: " + (e && e.message ? e.message : String(e)), { kind: ERROR_KIND.NETWORK });
            res = null;
        }
        if (res) {
            if (res.status === 200) {
                var text = cleanLrc(res.text("utf-8"));
                if (text !== null) {
                    return Response.success({ data: text, type: /\[\d{1,3}:\d{1,2}/.test(text) ? "lrc" : "txt" });
                }
            } else {
                failure = Response.error("HTTP " + res.status + " for the lyric file", { kind: "server" });
            }
        }
    }

    var synced = sentencesToLrc(data.sentences);
    if (synced !== null) {
        var cleanedSynced = cleanLrc(synced);
        if (cleanedSynced !== null) {
            return Response.success({ data: cleanedSynced, type: "lrc" });
        }
    }

    if (typeof data.lyric === "string" && data.lyric.trim() !== "") {
        var cleanedPlain = cleanLrc(data.lyric);
        if (cleanedPlain !== null) {
            return Response.success({ data: cleanedPlain, type: "txt" });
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

function sentencesToLrc(sentences) {
    if (!Array.isArray(sentences)) return null;
    var lines = [];
    for (var i = 0; i < sentences.length; i++) {
        var words = sentences[i] && sentences[i].words;
        if (!Array.isArray(words) || words.length === 0) continue;
        var start = words[0].startTime;
        if (typeof start !== "number" || start < 0 || start % 1 !== 0) continue;
        var parts = [];
        for (var j = 0; j < words.length; j++) {
            if (words[j] && typeof words[j].data === "string") parts.push(words[j].data);
        }
        var line = parts.join(" ").trim();
        if (line === "") continue;
        lines.push(stamp(start) + line);
    }
    return lines.length > 0 ? lines.join("\n") : null;
}

function stamp(ms) {
    var cs = Math.floor(ms / 10) % 100;
    var s = Math.floor(ms / 1000) % 60;
    var m = Math.floor(ms / 60000);
    function two(n) { return (n < 10 ? "0" : "") + n; }
    return "[" + two(m) + ":" + two(s) + "." + two(cs) + "]";
}
