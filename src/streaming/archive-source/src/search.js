load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText((typeof input === "string") ? input : (input.query || ""));
    var next = input.next || "";
    var filter = typeof input.filter === "string" ? trimText(input.filter) : "";
    if (filter === "all") filter = "";

    if (!query) {
        return Response.error("Please enter an Internet Archive search query", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Direct URL paste
    var parsedId = extractArchiveId(query);
    if (parsedId.identifier && (query.startsWith("http") || query.startsWith("archive.org"))) {
        var directCard = {
            kind: "track",
            id: parsedId.identifier + (parsedId.filename ? (":" + parsedId.filename) : ""),
            title: parsedId.filename || parsedId.identifier,
            artist: "Internet Archive",
            artists: [{ id: "", title: "Internet Archive" }],
            artworkUrl: "https://archive.org/services/img/" + encodeURIComponent(parsedId.identifier),
            webUrl: "https://archive.org/details/" + encodeURIComponent(parsedId.identifier)
        };
        return Response.success({
            filters: [],
            sections: [
                { title: "Recording from link", layout: "list", items: [directCard] }
            ],
            items: [directCard],
            next: null
        });
    }

    var page = next ? (parseInt(next, 10) || 1) : 1;
    var cacheKey = "search2:" + query + ":" + filter + ":" + page;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var baseQuery = "mediatype:(audio) AND format:(MP3)";
    if (filter === "etree") {
        baseQuery = "mediatype:(etree) AND format:(MP3)";
    } else if (filter === "78rpm") {
        baseQuery += " AND collection:(georgeblood OR 78rpm)";
    } else if (filter === "audio_bookspoetry") {
        baseQuery += " AND collection:(audio_bookspoetry)";
    }

    // Sanitize query words
    var safeQuery = query.replace(/[^\w\s\u00C0-\u024F\u1EA0-\u1EF9]/gi, " ").trim();
    var fullQuery = baseQuery + " AND (" + (safeQuery || query) + ")";

    var searchUrl = "https://archive.org/advancedsearch.php?q=" + encodeURIComponent(fullQuery) +
        "&fl[]=identifier,title,creator,year,downloads" +
        "&sort[]=downloads+desc&rows=20&page=" + page + "&output=json";

    var resWrap = archiveGet(searchUrl);
    if (resWrap.failure) return resWrap.failure;

    var json = null;
    try {
        json = resWrap.res.json();
    } catch (e) {
        return Response.error("Invalid Internet Archive search response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var docs = (json && json.response && Array.isArray(json.response.docs)) ? json.response.docs : [];
    var items = [];
    var seen = {};

    for (var i = 0; i < docs.length; i++) {
        var card = parseArchiveDoc(docs[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var filters = [
        { title: "Live Concerts (etree)", input: "etree" },
        { title: "78 RPM Records", input: "78rpm" },
        { title: "Audiobooks", input: "audio_bookspoetry" }
    ];
    var nextCursor = docs.length >= 20 ? String(page + 1) : null;
    var pageResult = filter
        ? {
            filters: filters,
            items: items,
            next: nextCursor
        }
        : {
            filters: filters,
            sections: items.length ? [
                { title: "Audio Recordings", layout: "list", items: items }
            ] : [],
            items: items,
            next: nextCursor
        };

    cacheSet(cacheKey, pageResult, 60000);
    return Response.success(pageResult);
}
