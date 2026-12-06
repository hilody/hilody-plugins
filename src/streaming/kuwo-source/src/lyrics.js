load("common.js");

var LYRIC_URL = "https://kuwo.cn/openapi/v1/www/lyric/getlyric";

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var idStr = String(input.id == null ? "" : input.id).replace(/^MUSIC_/, "").trim();
    if (!idStr || !/^\d+$/.test(idStr)) {
        return Response.error("Kuwo Music: invalid track ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var url = LYRIC_URL + "?musicId=" + encodeURIComponent(idStr);
    var got = kuwoGet(url);
    if (got.failure) return got.failure;

    var json = null;
    try {
        json = got.res.json();
    } catch (e) {
        return Response.error("Kuwo Music sent invalid JSON", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    if (!json || typeof json !== "object" || json.code !== 200) {
        var errMsg = (json && json.msg) ? ("Kuwo Music API error: " + json.msg) : "Kuwo Music returned unexpected response";
        return Response.error(errMsg, { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var lrclist = json.data && Array.isArray(json.data.lrclist)
        ? json.data.lrclist
        : null;

    if (!lrclist || lrclist.length === 0) {
        return Response.success(null);
    }

    for (var j = 0; j < lrclist.length; j++) {
        var rawText = (lrclist[j] && lrclist[j].lineLyric) || "";
        if (/纯音乐|没有填词/i.test(rawText)) {
            return Response.success({ instrumental: true });
        }
    }

    var parsed = [];
    for (var i = 0; i < lrclist.length; i++) {
        var item = lrclist[i];
        if (!item) continue;
        var lineText = decodeHtml(String(item.lineLyric || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, " ")).trim();
        if (!lineText) continue;
        parsed.push({ tag: formatLrcTime(item.time), text: lineText });
    }

    var start = 0;
    for (var s = 0; s < parsed.length; s++) {
        var c = parsed[s].text;
        if (isCredit(c)) {
            start = s + 1;
        } else if (s === 0 && isTitleArtistLine(c)) {
            continue;
        } else {
            break;
        }
    }

    var end = parsed.length;
    while (end > start && isCredit(parsed[end - 1].text)) {
        end--;
    }

    var lines = [];
    for (var k = start; k < end; k++) {
        lines.push(parsed[k].tag + " " + parsed[k].text);
    }

    if (lines.length === 0) {
        return Response.success(null);
    }

    return Response.success({
        data: lines.join("\n"),
        type: "lrc"
    });
}
