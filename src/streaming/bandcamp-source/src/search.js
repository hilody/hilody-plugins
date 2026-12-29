load("common.js");

// One section per kind, from the whole answer: its first page is often all one kind.
// Other result types (fans, ...) are in no section, as no filter returns them.
function kindSections(results) {
    var sections = [];
    [["t", "Tracks", "list", "track"], ["a", "Albums", "list", "album"], ["b", "Artists / Labels", "shelf", "artist"]].forEach(function (kind) {
        var cards = [];
        for (var i = 0; i < results.length && cards.length < 10; i++) {
            var item = results[i];
            var card = item && item.url && item.type === kind[0] ? parseBandcampSearchItem(item) : null;
            if (card) cards.push(card);
        }
        if (cards.length) sections.push({ title: kind[1], layout: kind[2], items: cards, more: { filter: kind[3] } });
    });
    return sections;
}

function execute(input) {
    input = input || {};
    var query = trimText((typeof input === "string") ? input : (input.query || ""));
    var next = input.next || "";
    var filter = typeof input.filter === "string" ? trimText(input.filter) : "";
    if (filter === "all") filter = "";

    if (!query) {
        return Response.error("Please enter a Bandcamp search query", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Direct link check
    if (query.indexOf("bandcamp.com") !== -1) {
        var directUrl = normalizeBandcampUrl(query);
        var directCard = {
            kind: directUrl.indexOf("/album/") !== -1 ? "album" : "track",
            id: encodeBandcampId(directUrl),
            title: "Bandcamp Audio",
            artists: [],
            artworkUrl: "",
            webUrl: directUrl
        };
        return Response.success({
            filters: [],
            sections: [
                { title: "Direct Link", layout: "list", items: [directCard] }
            ],
            items: [directCard],
            next: null
        });
    }

    var offset = next ? (parseInt(next, 10) || 0) : 0;
    // The unfiltered page has its own prefix: its sections changed shape.
    var cacheKey = (filter || offset ? "search:" : "search2:") + query + ":" + filter + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var searchUrl = "https://bandcamp.com/api/fuzzysearch/2/app_autocomplete?q=" + encodeURIComponent(query);
    var fetchWrap = bandcampGet(searchUrl);
    if (fetchWrap.failure) return fetchWrap.failure;

    var json = null;
    try {
        json = fetchWrap.res.json();
    } catch (e) {
        return Response.error("Invalid Bandcamp search response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var rawResults = (json && Array.isArray(json.results)) ? json.results : [];
    var filtered = [];

    for (var i = 0; i < rawResults.length; i++) {
        var item = rawResults[i];
        if (!item || !item.url) continue;

        if (filter === "track" && item.type !== "t") continue;
        if (filter === "album" && item.type !== "a") continue;
        if (filter === "artist" && item.type !== "b") continue;

        var card = parseBandcampSearchItem(item);
        if (card) filtered.push(card);
    }

    var pageSize = 20;
    var pagedItems = filtered.slice(offset, offset + pageSize);
    var nextCursor = (offset + pageSize < filtered.length) ? String(offset + pageSize) : null;

    var filters = [
        { title: "Tracks", input: "track" },
        { title: "Albums", input: "album" },
        { title: "Artists / Labels", input: "artist" }
    ];
    var pageResult;
    if (filter === "track") {
        pageResult = {
            filters: filters,
            items: pagedItems,
            next: nextCursor
        };
    } else if (filter === "album") {
        pageResult = {
            filters: filters,
            sections: pagedItems.length ? [{ title: "Albums", layout: "list", items: pagedItems }] : [],
            items: pagedItems,
            next: nextCursor
        };
    } else if (filter === "artist") {
        pageResult = {
            filters: filters,
            sections: pagedItems.length ? [{ title: "Artists / Labels", layout: "list", items: pagedItems }] : [],
            items: pagedItems,
            next: nextCursor
        };
    } else if (!offset) {
        pageResult = {
            filters: filters,
            sections: kindSections(rawResults),
            items: pagedItems,
            next: nextCursor
        };
    } else {
        pageResult = {
            filters: filters,
            sections: pagedItems.length ? [{ title: "Bandcamp Results", layout: "list", items: pagedItems }] : [],
            items: pagedItems,
            next: nextCursor
        };
    }

    cacheSet(cacheKey, pageResult, 60000);
    return Response.success(pageResult);
}
