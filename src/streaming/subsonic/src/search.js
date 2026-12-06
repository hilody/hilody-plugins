load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    var next = input.next ? trimText(input.next) : null;
    var rawFilter = typeof input.filter === "string" ? trimText(input.filter) : "";
    var filter = "";
    if (rawFilter === "songs" || rawFilter === "song") filter = "songs";
    else if (rawFilter === "albums" || rawFilter === "album") filter = "albums";
    else if (rawFilter === "artists" || rawFilter === "artist") filter = "artists";

    if (!query && !next) {
        return Response.success({ filters: [], sections: [], items: [], next: null });
    }

    var cacheKey = "s:" + (filter || "all") + ":q:" + query + (next ? (":n:" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Direct ID resolve if pasted
    var directId = extractSongId(query);
    if (directId && !next && !query.includes(" ")) {
        var songRes = subsonicGet("getSong.view", { id: directId });
        if (songRes.data && songRes.data.song) {
            var card = parseTrackCard(songRes.data.song, songRes.baseUrl, songRes.auth);
            if (card) {
                var directResult = {
                    filters: [],
                    sections: [{ title: "Results", layout: "list", items: [card] }],
                    items: [card],
                    next: null
                };
                cacheSet(cacheKey, directResult, 120000);
                return Response.success(directResult);
            }
        }
    }

    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var count = 20;

    var params = { query: query };
    if (filter === "songs") {
        params.songCount = count;
        params.songOffset = offset;
        params.albumCount = 0;
        params.artistCount = 0;
    } else if (filter === "albums") {
        params.songCount = 0;
        params.albumCount = count;
        params.albumOffset = offset;
        params.artistCount = 0;
    } else if (filter === "artists") {
        params.songCount = 0;
        params.albumCount = 0;
        params.artistCount = count;
        params.artistOffset = offset;
    } else {
        params.songCount = count;
        params.songOffset = offset;
        params.albumCount = 10;
        params.artistCount = 10;
    }

    var searchRes = subsonicGet("search3.view", params);
    if (searchRes.failure) {
        return searchRes.failure;
    }

    var res3 = (searchRes.data && searchRes.data.searchResult3) || {};
    var rawSongs = Array.isArray(res3.song) ? res3.song : [];
    var rawAlbums = Array.isArray(res3.album) ? res3.album : [];
    var rawArtists = Array.isArray(res3.artist) ? res3.artist : [];

    var songItems = [];
    var albumItems = [];
    var artistItems = [];

    for (var i = 0; i < rawSongs.length; i++) {
        var s = parseTrackCard(rawSongs[i], searchRes.baseUrl, searchRes.auth);
        if (s) songItems.push(s);
    }
    for (var j = 0; j < rawAlbums.length; j++) {
        var al = parseAlbumCard(rawAlbums[j], searchRes.baseUrl, searchRes.auth);
        if (al) albumItems.push(al);
    }
    for (var k = 0; k < rawArtists.length; k++) {
        var ar = parseArtistCard(rawArtists[k], searchRes.baseUrl, searchRes.auth);
        if (ar) artistItems.push(ar);
    }

    var filters = [
        { title: "Tracks", input: "songs" },
        { title: "Albums", input: "albums" },
        { title: "Artists", input: "artists" }
    ];

    var hasMore = false;
    if (filter === "songs" && rawSongs.length >= count) hasMore = true;
    if (filter === "albums" && rawAlbums.length >= count) hasMore = true;
    if (filter === "artists" && rawArtists.length >= count) hasMore = true;
    if (!filter && rawSongs.length >= count) hasMore = true;

    var nextToken = hasMore ? String(offset + count) : null;
    var result;

    if (filter === "songs") {
        result = {
            filters: filters,
            items: songItems,
            next: nextToken
        };
    } else if (filter === "albums") {
        result = {
            filters: filters,
            sections: albumItems.length > 0 ? [{ title: "Albums", layout: "list", items: albumItems }] : [],
            items: albumItems,
            next: nextToken
        };
    } else if (filter === "artists") {
        result = {
            filters: filters,
            sections: artistItems.length > 0 ? [{ title: "Artists", layout: "list", items: artistItems }] : [],
            items: artistItems,
            next: nextToken
        };
    } else {
        var sections = [];
        if (artistItems.length > 0) {
            sections.push({ title: "Artists", layout: "shelf", items: artistItems, more: { filter: "artists" } });
        }
        if (albumItems.length > 0) {
            sections.push({ title: "Albums", layout: "shelf", items: albumItems, more: { filter: "albums" } });
        }
        if (songItems.length > 0) {
            sections.push({ title: "Tracks", layout: "list", items: songItems, more: { filter: "songs" } });
        }
        var allItems = songItems.concat(albumItems).concat(artistItems);
        result = {
            filters: filters,
            sections: sections,
            items: songItems.length > 0 ? songItems : allItems,
            next: nextToken
        };
    }

    cacheSet(cacheKey, result, 60000);
    return Response.success(result);
}
