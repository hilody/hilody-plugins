load("common.js");

// Fixed palette; a genre gets the colour its name hashes to, so it never changes.
var GENRE_COLORS = ["#3b82f6", "#ef4444", "#ec4899", "#8b5cf6", "#84cc16", "#10b981", "#f59e0b", "#06b6d4", "#6366f1", "#e11d48"];

function genreColor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 1000003;
    return GENRE_COLORS[h % GENRE_COLORS.length];
}

function execute(input) {
    input = input || {};
    var selectedGenre = trimText(input.input || input.genre || input.title || input.name || "");
    var next = input.next ? trimText(input.next) : null;
    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var limit = 24;

    var cacheKey = "g:" + (selectedGenre ? (selectedGenre + ":" + offset) : "list2");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    if (!selectedGenre) {
        // List popular genres (tags)
        var tagsRes = fetchApi("/json/tags?order=stationcount&reverse=true&limit=48");
        if (!tagsRes.ok || !Array.isArray(tagsRes.data)) {
            return Response.error("Không thể tải danh sách thể loại từ Radio Browser", { kind: ERROR_KIND.NETWORK });
        }

        var genreItems = [];
        var seenTags = {};
        for (var i = 0; i < tagsRes.data.length; i++) {
            var g = parseTagCard(tagsRes.data[i]);
            if (g && !seenTags[g.id]) {
                seenTags[g.id] = true;
                genreItems.push({
                    title: cutRunes(g.title, 100),
                    group: "Thể loại",
                    color: genreColor(g.title),
                    input: g.id,
                    script: "genre.js"
                });
            }
        }
        if (genreItems.length === 0) {
            return Response.error("Radio Browser không trả về thể loại nào", { kind: ERROR_KIND.INVALID_RESPONSE });
        }

        var listResult = genreItems;
        cacheSet(cacheKey, listResult, 300000);
        return Response.success(listResult);
    }

    // List stations in genre
    var path = "/json/stations/bytag/" + encodeURIComponent(selectedGenre)
        + "?limit=" + limit
        + "&offset=" + offset
        + "&order=votes&reverse=true";

    var stRes = fetchApi(path);
    if (!stRes.ok || !Array.isArray(stRes.data)) {
        return Response.error("Không thể tải danh sách đài phát cho thể loại: " + selectedGenre, { kind: ERROR_KIND.NETWORK });
    }

    var stations = [];
    var seenIds = {};
    for (var j = 0; j < stRes.data.length; j++) {
        var card = parseRadioCard(stRes.data[j]);
        if (card && !seenIds[card.id]) {
            seenIds[card.id] = true;
            stations.push(card);
        }
    }

    var nextToken = (stRes.data.length >= limit && stations.length > 0) ? String(offset + limit) : null;
    var detailResult = {
        title: selectedGenre,
        items: stations,
        next: nextToken
    };

    cacheSet(cacheKey, detailResult, 120000);
    return Response.success(detailResult);
}

// Cut to n code points (the app drops genre titles over 100).
function cutRunes(text, n) {
    var chars = Array.from(String(text || ""));
    return chars.length > n ? chars.slice(0, n).join("").trim() : String(text || "");
}
