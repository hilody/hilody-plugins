load("common.js");

function execute(input) {
    startRequests();
    input = input || {};
    var id = extractTrackId(input.id || "");
    if (!id) {
        return Response.error("Missing track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "rel:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var relUrl = SC_API_BASE + "/tracks/" + encodeURIComponent(id) + "/related?limit=20";
    var rsp = fetchWithAuth(relUrl);

    var got = scList(rsp);
    if (got.failure) return got.failure;
    var rawTracks = got.list;
    var items = [];
    var seen = {};

    for (var i = 0; i < rawTracks.length; i++) {
        var card = parseTrackCard(rawTracks[i]);
        if (card && card.id !== id && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var result = {
        items: items,
        next: null
    };

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
