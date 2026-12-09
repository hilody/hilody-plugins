load("common.js");

function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    if (!url) {
        return Response.error("Missing URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var bvid = extractBvid(url);
    if (!bvid) {
        return Response.error("Bilibili video ID (BV/av) not found in URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var viewUrl = BILI_API_BASE + "/x/web-interface/view?bvid=" + encodeURIComponent(bvid);
    var rsp = fetchBili(viewUrl);

    if (rsp.status === 404) {
        return Response.error("Video not found on Bilibili", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (!rsp.ok) {
        return Response.error("Failed to load Bilibili video info (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data) {
        var err = biliApiError(json, "Invalid Bilibili video");
        return Response.error(err.message, { kind: err.kind });
    }

    var card = parseTrackCard(json.data);
    if (!card) {
        return Response.error("Failed to read Bilibili video data", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    return Response.success(card);
}
