load("common.js");

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "trending") || "trending";
    var next = input.next ? trimText(input.next) : null;
    var cacheKey = "tab:" + which + ":" + (next || "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var offset = next ? (parseInt(next, 10) || 0) : 0;
    if (offset < 0) offset = 0;
    var limit = 20;
    var appName = getAppName();
    var url = "";
    var isPlaylist = false;
    var isRanked = false;

    if (which === "trending") {
        url = AUDIUS_API_BASE + "/v1/tracks/trending?limit=" + limit + "&offset=" + offset + "&app_name=" + encodeURIComponent(appName);
        isRanked = true;
    } else if (which === "underground") {
        // Trending among the "underground" (less-played) tracks, not the newest.
        url = AUDIUS_API_BASE + "/v1/tracks/trending/underground?limit=" + limit + "&offset=" + offset + "&app_name=" + encodeURIComponent(appName);
    } else if (which === "playlists") {
        url = AUDIUS_API_BASE + "/v1/playlists/trending?limit=" + limit + "&offset=" + offset + "&app_name=" + encodeURIComponent(appName);
        isPlaylist = true;
    } else if (which === "new") {
        // Audius has no newest-tracks endpoint (its search is relevance-only),
        // so "Mới" is gone rather than showing trending under a false name.
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var rsp = fetch(url);
    if (!rsp || !rsp.ok) {
        var status = rsp ? rsp.status : 0;
        return Response.error("Không thể tải dữ liệu Audius (HTTP " + status + ")", {
            kind: status >= 500 || status === 0 ? ERROR_KIND.NETWORK : ERROR_KIND.UNAVAILABLE
        });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.data)) {
        return Response.error("Phản hồi từ Audius không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var items = [];
    for (var i = 0; i < json.data.length; i++) {
        var card = isPlaylist ? parsePlaylistCard(json.data[i]) : parseTrackCard(json.data[i]);
        if (card) items.push(card);
    }

    var page = {
        items: items,
        next: items.length >= limit ? String(offset + limit) : null
    };
    if (isRanked) {
        page.rank = true;
    }

    cacheSet(cacheKey, page, 300000);
    return Response.success(page);
}
