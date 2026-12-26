load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = input.next ? trimText(input.next) : null;

    if (!query && !next) {
        return Response.success({ filters: [], sections: [], items: [], next: null });
    }

    var filters = [
        { title: "Bài hát", input: "songs" },
        { title: "Playlist & Album", input: "playlists" },
        { title: "Nghệ sĩ", input: "artists" }
    ];

    var cacheKey = "s2:q:" + query + ":f:" + filter + (next ? (":n:" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Direct link resolve
    var encodeId = extractEncodeId(query);
    if (encodeId && /https?:\/\//i.test(query) && !next) {
        var infoRes = zingGet("/song/get/info", { id: encodeId });
        if (!infoRes.failure && infoRes.data && infoRes.data.encodeId) {
            var item = parseTrackCard(infoRes.data);
            if (item) {
                var directPage = {
                    filters: filters,
                    sections: [
                        { title: "Bài hát", layout: "list", items: [item] }
                    ],
                    items: [item],
                    next: null
                };
                cacheSet(cacheKey, directPage, 120000);
                return Response.success(directPage);
            }
        }
    }

    var page = next ? (parseInt(next, 10) || 1) : 1;

    // Filter-specific searches
    if (filter === "playlists") {
        var plRes = zingGet("/search", { q: query, type: "playlist", page: page, count: 20 });
        if (plRes.failure) {
            return plRes.failure;
        }
        var playlists = [];
        var plSeen = {};
        var rawPlaylists = (plRes.data && Array.isArray(plRes.data.items)) ? plRes.data.items : [];
        for (var j = 0; j < rawPlaylists.length; j++) {
            var pc = parsePlaylistCard(rawPlaylists[j]);
            if (pc && !plSeen[pc.id]) {
                plSeen[pc.id] = true;
                playlists.push(pc);
            }
        }
        var plPage = {
            filters: filters,
            sections: playlists.length ? [{ title: "Playlist & Album", layout: "list", items: playlists }] : [],
            items: playlists,
            next: rawPlaylists.length >= 20 ? String(page + 1) : null
        };
        cacheSet(cacheKey, plPage, 60000);
        return Response.success(plPage);
    }

    if (filter === "artists") {
        var arRes = zingGet("/search", { q: query, type: "artist", page: page, count: 20 });
        if (arRes.failure) {
            return arRes.failure;
        }
        var artists = [];
        var arSeen = {};
        var rawArtists = (arRes.data && Array.isArray(arRes.data.items)) ? arRes.data.items : [];
        for (var k = 0; k < rawArtists.length; k++) {
            var ac = parseArtistCard(rawArtists[k]);
            if (ac && !arSeen[ac.id]) {
                arSeen[ac.id] = true;
                artists.push(ac);
            }
        }
        var arPage = {
            filters: filters,
            sections: artists.length ? [{ title: "Nghệ sĩ", layout: "list", items: artists }] : [],
            items: artists,
            next: rawArtists.length >= 20 ? String(page + 1) : null
        };
        cacheSet(cacheKey, arPage, 60000);
        return Response.success(arPage);
    }

    // Default: song search via /search (supports pagination with page number)
    var searchRes = zingGet("/search", { q: query, type: "song", page: page, count: 20 });
    if (searchRes.failure) {
        return searchRes.failure;
    }

    var rawItems = (searchRes.data && Array.isArray(searchRes.data.items)) ? searchRes.data.items : [];
    var items = [];
    var seen = {};

    for (var i = 0; i < rawItems.length; i++) {
        var c = parseTrackCard(rawItems[i]);
        if (c && !seen[c.id]) {
            seen[c.id] = true;
            items.push(c);
        }
    }

    var nextToken = (rawItems.length >= 20) ? String(page + 1) : null;

    var result;
    if (filter === "songs" || next) {
        result = {
            filters: filters,
            items: items,
            next: nextToken
        };
    } else {
        var sections = [];
        if (items.length > 0) {
            sections.push({
                title: "Kết quả hàng đầu",
                layout: "top",
                items: [items[0]]
            });
            sections.push({
                title: "Bài hát",
                layout: "list",
                items: items.slice(1),
                more: { filter: "songs" }
            });
        }
        result = {
            filters: filters,
            sections: sections,
            items: items,
            next: nextToken
        };
    }

    cacheSet(cacheKey, result, 60000);
    return Response.success(result);
}
