load("common.js");

// The `data` of one API answer, or { failure }.
function biliData(path) {
    var rsp = fetchBili(BILI_API_BASE + path);
    if (!rsp.ok) {
        return { failure: Response.error("Failed to load Bilibili artist info", { kind: ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data) {
        var err = biliApiError(json, "Invalid Bilibili artist response");
        return { failure: Response.error(err.message, { kind: err.kind }) };
    }
    return { data: json.data };
}

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing artist/creator ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "art2:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // A number is an uploader ID: ask for that account. Anything else is a name to search.
    var byId = /^\d+$/.test(id);
    var card = null;
    if (byId) {
        var who = biliData("/x/web-interface/card?mid=" + id);
        if (who.failure) return who.failure;
        card = who.data.card || {};
    }
    var got = biliData(byId
        ? "/x/series/recArchivesByKeywords?mid=" + id + "&keywords=&ps=20"
        : "/x/web-interface/search/type?search_type=video&keyword=" + encodeURIComponent(id) + "&page=1&page_size=20");
    if (got.failure) return got.failure;

    var tracks = [];
    var raw = (byId ? got.data.archives : got.data.result) || [];
    for (var i = 0; i < raw.length; i++) {
        var item = raw[i];
        if (byId) {
            item.author = card.name;
            item.mid = id;
        }
        var track = parseTrackCard(item);
        if (track) tracks.push(track);
    }

    var name = (card && card.name) || (tracks.length > 0 ? tracks[0].artist : id);
    var artworkUrl = (card && chooseArtworkUrl(card.face)) || (tracks.length > 0 ? tracks[0].artworkUrl : "");
    var webUrl = byId ? (BILI_WEB_BASE + "/space/" + id) : (BILI_WEB_BASE + "/search?keyword=" + encodeURIComponent(id));

    var result = {
        info: {
            title: name,
            artworkUrl: artworkUrl,
            description: "",
            webUrl: webUrl
        },
        sections: [
            {
                title: "Top Videos & Music",
                layout: "list",
                items: tracks
            }
        ]
    };

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
