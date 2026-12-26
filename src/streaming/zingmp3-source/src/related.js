load("common.js");

function execute(input) {
    input = input || {};
    var id = extractEncodeId(input.id || "");
    if (!id) {
        return Response.error("Thiếu mã bài hát (id)", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "rel2:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var infoRes = zingGet("/song/get/info", { id: id });
    if (infoRes.failure) return infoRes.failure;
    var info = infoRes.data || {};
    var artistName = trimText(info.artistsNames || (info.artists && info.artists[0] && info.artists[0].name) || "");

    var items = [];
    if (artistName) {
        var searchRes = zingGet("/search/multi", { q: artistName });
        if (searchRes.failure) return searchRes.failure;
        var rawSongs = searchRes.data && Array.isArray(searchRes.data.songs) ? searchRes.data.songs : [];
        for (var i = 0; i < rawSongs.length; i++) {
            var card = parseTrackCard(rawSongs[i]);
            if (card && card.id !== id) {
                items.push(card);
            }
        }
    }

    var result = {
        items: items,
        next: null
    };

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
