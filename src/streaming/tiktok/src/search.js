load("common.js");

function foldText(str) {
    return trimText(str).toLowerCase();
}

function scoreRecord(rec, tokens, fullQuery) {
    var haystack = foldText([rec.title, rec.artist, rec.uniqueId, rec.musicTitle, rec.musicAuthor].join(" "));
    if (!haystack) return 0;
    if (haystack.indexOf(fullQuery) >= 0) return 100;
    var hits = 0;
    for (var i = 0; i < tokens.length; i++) {
        if (tokens[i] && haystack.indexOf(tokens[i]) >= 0) hits++;
    }
    return hits > 0 ? Math.round((hits / tokens.length) * 80) : 0;
}

function findMatchingCategoryId(queryLower) {
    for (var i = 0; i < TT_EXPLORE_CATEGORIES.length; i++) {
        var cat = TT_EXPLORE_CATEGORIES[i];
        if (cat.title.toLowerCase().indexOf(queryLower) >= 0 ||
            cat.viTitle.toLowerCase().indexOf(queryLower) >= 0) {
            return cat.id;
        }
    }
    return "";
}

/**
 * Search TikTok tracks.
 * Supports direct TikTok video URLs / IDs, category names, and keyword matching
 * across cached and live Explore feeds (no WebView signing required).
 *
 * Input:  { query: string, next?: string }
 * Output: Response.success({ sections: [...], next: string | null })
 */
function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success({ sections: [], items: [], next: null });
    }

    // 1. Direct TikTok link or numeric video ID
    if (isTikTokShortUrl(query) || /tiktok\.com\//i.test(query) || /^\d{15,22}$/.test(query)) {
        var resolvedUrl = isTikTokShortUrl(query) ? resolveShortUrl(query) : query;
        var info = extractVideoInfo(resolvedUrl);
        if (info) {
            var directRec = readCachedRecord(info.id) || fetchVideoDetailHtml(resolvedUrl) || fetchOembedRecord(resolvedUrl);
            var directCard = recordToTrackCard(directRec);
            if (directCard) {
                return Response.success({
                    sections: [{ title: "Tracks", layout: "list", items: [directCard] }],
                    next: null
                });
            }
        }
    }

    var queryLower = foldText(query);

    // 2. Category name shortcut (e.g. "anime", "lipsync", "game", "hát & nhảy")
    var matchedCatId = findMatchingCategoryId(queryLower);
    if (matchedCatId) {
        var cursor = input.next ? parseInt(input.next, 10) : 0;
        if (!isFinite(cursor) || cursor < 0) cursor = 0;
        var catFeed = fetchExploreFeed(matchedCatId, 12, cursor);
        if (catFeed.ok && catFeed.cards.length > 0) {
            return Response.success({
                sections: [{ title: getCategoryTitle(matchedCatId), layout: "list", items: catFeed.cards }],
                next: catFeed.next
            });
        }
    }

    // 3. Keyword search across cached records + fresh Singing & Dancing / All Explore feeds
    var poolMap = {};
    var pool = [];
    function addToPool(rec) {
        if (!rec || !rec.id || poolMap[rec.id]) return;
        poolMap[rec.id] = true;
        pool.push(rec);
    }

    var cached = listCachedRecords();
    for (var c = 0; c < cached.length; c++) addToPool(cached[c]);

    var musicFeed = fetchExploreFeed("119", 16, 0);
    if (musicFeed.ok) {
        for (var m = 0; m < musicFeed.records.length; m++) addToPool(musicFeed.records[m]);
    }
    var allFeed = fetchExploreFeed("120", 16, 0);
    if (allFeed.ok) {
        for (var a = 0; a < allFeed.records.length; a++) addToPool(allFeed.records[a]);
    }

    var tokens = queryLower.split(/\s+/).filter(function (t) { return t.length > 0; });
    var scored = [];
    for (var i = 0; i < pool.length; i++) {
        var score = scoreRecord(pool[i], tokens, queryLower);
        if (score > 0) scored.push({ score: score, rec: pool[i] });
    }
    scored.sort(function (x, y) {
        if (y.score !== x.score) return y.score - x.score;
        return (y.rec.plays || 0) - (x.rec.plays || 0);
    });

    var items = [];
    for (var j = 0; j < scored.length && items.length < 20; j++) {
        var card = recordToTrackCard(scored[j].rec);
        if (card) items.push(card);
    }

    return Response.success({
        sections: items.length > 0 ? [{ title: "Tracks", layout: "list", items: items }] : [],
        items: [],
        next: null
    });
}
