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
    var count = 24;

    var cacheKey = "g:" + (selectedGenre ? (selectedGenre + ":" + offset) : "list2");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    if (!selectedGenre) {
        // List all genres
        var genreRes = subsonicGet("getGenres.view");
        if (genreRes.failure) {
            return genreRes.failure;
        }

        var rawGenres = [];
        if (genreRes.data && genreRes.data.genres && Array.isArray(genreRes.data.genres.genre)) {
            rawGenres = genreRes.data.genres.genre;
        }

        var genreItems = [];
        var seenNames = {};
        for (var i = 0; i < rawGenres.length && genreItems.length < 200; i++) {
            var g = rawGenres[i];
            var gName = trimText(g.value || g.name || "");
            if (gName && !seenNames[gName]) {
                seenNames[gName] = true;
                genreItems.push({
                    title: cutRunes(gName, 100),
                    group: "Thể loại",
                    color: genreColor(gName),
                    input: gName,
                    script: "genre.js"
                });
            }
        }
        if (genreItems.length === 0) {
            return Response.error("Máy chủ không có thể loại nào", { kind: ERROR_KIND.INVALID_RESPONSE });
        }

        var listResult = genreItems;
        cacheSet(cacheKey, listResult, 300000);
        return Response.success(listResult);
    }

    // Detail of a genre: fetch albums by genre
    var albumRes = subsonicGet("getAlbumList2.view", {
        type: "byGenre",
        genre: selectedGenre,
        size: count,
        offset: offset
    });

    if (albumRes.failure) {
        return albumRes.failure;
    }

    var albums = [];
    if (albumRes.data && albumRes.data.albumList2 && Array.isArray(albumRes.data.albumList2.album)) {
        albums = albumRes.data.albumList2.album;
    }

    var items = [];
    var seenIds = {};
    for (var j = 0; j < albums.length; j++) {
        var card = parseAlbumCard(albums[j], albumRes.baseUrl, albumRes.auth);
        if (card && !seenIds[card.id]) {
            seenIds[card.id] = true;
            items.push(card);
        }
    }

    var nextToken = (albums.length >= count && items.length > 0) ? String(offset + count) : null;
    var detailResult = {
        title: selectedGenre,
        items: items,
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
