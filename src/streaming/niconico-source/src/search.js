load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText((typeof input === "string") ? input : (input.query || ""));
    var next = input.next || "";
    var filter = typeof input.filter === "string" ? trimText(input.filter) : "";
    if (filter === "all") filter = "";

    if (!query) {
        return Response.error("Please enter a NicoNico search query", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Direct ID or link paste
    var directId = extractNicoId(query);
    if (directId && (query.startsWith("http") || query.startsWith("sm") || query.startsWith("so"))) {
        var directCard = {
            kind: "track",
            id: directId,
            title: "NicoNico Video #" + directId,
            artists: [],
            artworkUrl: "https://nicovideo.cdn.nimg.jp/thumbnails/" + directId.replace(/^[a-z]+/, "") + "/" + directId.replace(/^[a-z]+/, ""),
            webUrl: "https://www.nicovideo.jp/watch/" + directId
        };
        return Response.success({
            filters: [],
            sections: [
                { title: "Video from link", layout: "list", items: [directCard] }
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

    var url = "https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search?q=" + encodeURIComponent(query) +
        "&targets=title,description,tags" +
        "&fields=contentId,title,lengthSeconds,thumbnailUrl,viewCounter,categoryTags,tags" +
        "&_sort=-viewCounter&_limit=20&_offset=" + offset;

    if (filter === "vocaloid") {
        url += "&filters%5Btags%5D%5B0%5D=VOCALOID";
    } else if (filter === "utaite") {
        url += "&filters%5Btags%5D%5B0%5D=" + encodeURIComponent("歌ってみた");
    } else if (filter === "touhou") {
        url += "&filters%5Btags%5D%5B0%5D=" + encodeURIComponent("東方");
    } else if (filter === "music") {
        url += "&filters%5BcategoryTags%5D%5B0%5D=" + encodeURIComponent("音楽");
    }

    var fetchWrap = nicoGet(url);
    if (fetchWrap.failure) return fetchWrap.failure;

    var json = null;
    try {
        json = fetchWrap.res.json();
    } catch (e) {
        return Response.error("Invalid NicoNico search response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var rawData = (json && Array.isArray(json.data)) ? json.data : [];
    var items = [];
    var seen = {};

    for (var i = 0; i < rawData.length; i++) {
        var card = parseNicoSnapshotItem(rawData[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var filters = [
        { title: "VOCALOID", input: "vocaloid" },
        { title: "Utaite (歌ってみた)", input: "utaite" },
        { title: "Touhou Project (東方)", input: "touhou" },
        { title: "General Music", input: "music" }
    ];
    var nextCursor = rawData.length >= 20 ? String(offset + 20) : null;
    var pageResult = filter
        ? {
            filters: filters,
            items: items,
            next: nextCursor
        }
        : {
            filters: filters,
            sections: [
                { title: "Tracks & Videos", layout: "list", items: items }
            ],
            next: nextCursor
        };

    if (!items.length) pageResult = { filters: filters, items: [], next: null };
    cacheSet(cacheKey, pageResult, 60000);
    return Response.success(pageResult);
}
