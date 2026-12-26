load("common.js");

// The app reads LRC only, and ASMR.one mostly ships WebVTT or SRT.
function cuesToLrc(text) {
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var out = [];
    var blocks = text.replace(/\r/g, "").split(/\n\s*\n/);
    for (var i = 0; i < blocks.length; i++) {
        var lines = blocks[i].split("\n");
        for (var j = 0; j < lines.length; j++) {
            var m = /^\s*(?:(\d+):)?(\d\d):(\d\d)[.,](\d\d)\d*\s*-->/.exec(lines[j]);
            if (!m) continue;
            var minutes = Number(m[1] || 0) * 60 + Number(m[2]);
            var line = lines.slice(j + 1).join(" ").replace(/<[^>]+>/g, "").trim();
            out.push("[" + pad(minutes) + ":" + m[3] + "." + m[4] + "]" + line);
            break;
        }
    }
    return out.join("\n");
}

function execute(input) {
    input = input || {};
    var decoded = decodeTrackId(input.id || "");
    if (!decoded.subHash) {
        return Response.error("No subtitle attached to this track", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var res = fetch(ASMR_API + "/api/media/stream/" + decoded.subHash, {
        headers: {
            "Referer": "https://www.asmr.one/",
            "Origin": "https://www.asmr.one"
        },
        timeout: 15000
    });
    if (!res.ok) {
        return Response.error("Failed to fetch subtitle (HTTP " + res.status + ")", { kind: ERROR_KIND.SERVER });
    }
    var text = String(res.text() || "").trim();
    if (!text) {
        return Response.error("Empty subtitle file", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var lrc = cuesToLrc(text);
    if (lrc) {
        return Response.success({ data: lrc, type: "lrc" });
    }
    if (/\[\d+:\d+/.test(text)) {
        return Response.success({ data: text, type: "lrc" });
    }
    return Response.success({ data: text, type: "txt" });
}
