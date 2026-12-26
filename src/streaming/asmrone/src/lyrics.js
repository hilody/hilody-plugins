load("common.js");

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
    if (/\[\d+:\d+/.test(text)) {
        return Response.success({ data: text, type: "lrc" });
    }
    return Response.success({ data: text, type: "txt" });
}
