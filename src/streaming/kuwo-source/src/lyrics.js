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

    var lrclist = json && json.data && Array.isArray(json.data.lrclist)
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

    var lines = [];
    var inStartCredits = true;

    for (var i = 0; i < lrclist.length; i++) {
        var item = lrclist[i];
        if (!item) continue;
        var lineText = decodeHtml(String(item.lineLyric || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, " ")).trim();
        if (!lineText) continue;

        if (inStartCredits && isCredit(lineText)) {
            continue;
        }
        inStartCredits = false;

        var tag = formatLrcTime(item.time);
        lines.push(tag + " " + lineText);
    }

    while (lines.length > 0) {
        var tailText = lines[lines.length - 1].replace(/^\[\d{2,}:\d{2}\.\d{2}\]\s*/, "");
        if (isCredit(tailText)) lines.pop();
        else break;
    }

    if (lines.length === 0) {
        return Response.success(null);
    }

    return Response.success({
        data: lines.join("\n"),
        type: "lrc"
    });
}
