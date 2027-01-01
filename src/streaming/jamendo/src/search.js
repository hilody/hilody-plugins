load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText((typeof input === "string") ? input : (input.query || ""));
    var next = input.next || "";
    var filter = typeof input.filter === "string" ? trimText(input.filter) : "";
    if (filter === "all") filter = "";

    if (!query) {
        return Response.error("Please enter a search query for Jamendo", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Direct URL check
    var parsed = extractJamendoId(query);
    if (parsed.id && (query.startsWith("http") || query.startsWith("jamen"))) {
        var directCard = {
            kind: parsed.type || "track",
            id: parsed.id,
            title: "Jamendo " + (parsed.type || "Track") + " #" + parsed.id,
            artists: [],
            artworkUrl: "",
            webUrl: query
        };
        return Response.success({
            filters: [],
            sections: [
                { title: "Direct Link", layout: "list", items: [directCard] }
            ],
            next: null
        });
    }

    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var cacheKey = "search:" + query + ":" + filter + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var params = {
        namesearch: query,
        limit: 20,
        offset: offset,
        order: "popularity_total",
        audioformat: getAudioQuality()
    };

    if (filter && filter !== "all") {
        params.fuzzytags = filter;
    }

    var fetchWrap = jamendoGet("tracks/", params);
    if (fetchWrap.failure) return fetchWrap.failure;

    var rawTracks = (fetchWrap.json && Array.isArray(fetchWrap.json.results)) ? fetchWrap.json.results : [];
    var items = [];
    var seen = {};

    for (var i = 0; i < rawTracks.length; i++) {
        var card = parseJamendoTrack(rawTracks[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var filters = [
        { title: "Rock", input: "rock" },
        { title: "Pop", input: "pop" },
        { title: "Electronic", input: "electronic" },
        { title: "Jazz", input: "jazz" },
        { title: "Acoustic / Indie", input: "acoustic" }
    ];
    var nextCursor = rawTracks.length >= 20 ? String(offset + 20) : null;
    var pageResult = filter
        ? {
            filters: filters,
            items: items,
            next: nextCursor
        }
        : {
            filters: filters,
            sections: items.length ? [
                { title: "Tracks", layout: "list", items: items }
            ] : [],
            next: nextCursor
        };

    if (pageResult.sections && !pageResult.sections.length) {
        pageResult = { filters: filters, items: [], next: null };
    }
    cacheSet(cacheKey, pageResult, 60000);
    return Response.success(pageResult);
}
