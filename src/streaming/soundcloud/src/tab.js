load("common.js");

var TAB_QUERIES = {
    trending: { kind: "tracks", q: "top hits", label: "Thịnh hành" },
    playlists: { kind: "playlists", q: "hot hits", label: "Playlist hot" }
};

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "trending") || "trending";
    var tab = TAB_QUERIES[which];
    if (!tab) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;
    var limit = 20;
    var cacheKey = "tab:" + which + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var url = SC_API_BASE + "/search/" + tab.kind + "?q=" + encodeURIComponent(tab.q) +
        "&limit=" + limit + "&offset=" + offset;
    var rsp = fetchWithAuth(url);

    if (rsp.status >= 500) {
        return Response.error("Máy chủ SoundCloud gặp sự cố tạm thời (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }
    if (!rsp.ok) {
        return Response.error("Không tải được dữ liệu SoundCloud (HTTP " + rsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.collection)) {
        return Response.error("Định dạng dữ liệu SoundCloud không đúng", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var items = [];
    var seen = {};
    for (var i = 0; i < json.collection.length; i++) {
        var card = which === "playlists"
            ? parsePlaylistCard(json.collection[i])
            : parseTrackCard(json.collection[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var page = {
        items: items,
        next: json.collection.length >= limit ? String(offset + limit) : null
    };

    cacheSet(cacheKey, page, 300000);
    return Response.success(page);
}
