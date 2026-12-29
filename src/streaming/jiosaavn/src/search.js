load("common.js");

var SEARCH_FILTERS = [
    { title: "Songs", input: "songs", kind: "track" },
    { title: "Albums", input: "albums", kind: "album" },
    { title: "Playlists", input: "playlists", kind: "playlist" },
    { title: "Artists", input: "artists", kind: "artist" }
];

var PAGE_SIZE = 20;

function searchByCall(callName, query, page, parser) {
    var res = jioGet(callName, { q: query, p: page, n: PAGE_SIZE });
    if (res.failure) return res;

    var data = res.data || {};
    var raw = Array.isArray(data.results) ? data.results : [];
    var parsed = [];
    for (var i = 0; i < raw.length; i++) {
        var card = parser(raw[i]);
        if (card) parsed.push(card);
    }
    var items = dedupeCards(parsed, 100);
    var total = parseIntSafe(data.total);
    var start = parseIntSafe(data.start) || ((page - 1) * PAGE_SIZE + 1);
    var hasMore = raw.length > 0 && (total > 0 ? (start - 1 + raw.length < total) : (raw.length >= PAGE_SIZE));
    var nextToken = hasMore ? String(page + 1) : null;

    return {
        page: {
            filters: SEARCH_FILTERS,
            items: items,
            next: nextToken
        }
    };
}

function searchUnified(query) {
    var songRes = jioGet("search.getResults", { q: query, p: 1, n: 15 });
    if (songRes.failure) return songRes;

    var rawSongs = (songRes.data && Array.isArray(songRes.data.results)) ? songRes.data.results : [];
    var songCards = [];
    for (var i = 0; i < rawSongs.length; i++) {
        var sc = parseTrackCard(rawSongs[i]);
        if (sc) songCards.push(sc);
    }
    songCards = dedupeCards(songCards, 15);

    // Fetch autocomplete in a second request for matching albums, playlists, and artists
    var autoRes = jioGet("autocomplete.get", { query: query });
    var autoData = (!autoRes.failure && autoRes.data && typeof autoRes.data === "object") ? autoRes.data : {};

    var albumCards = [];
    var rawAlbums = (autoData.albums && Array.isArray(autoData.albums.data)) ? autoData.albums.data : [];
    for (var a = 0; a < rawAlbums.length; a++) {
        var ac = parseAlbumCard(rawAlbums[a]);
        if (ac) albumCards.push(ac);
    }
    albumCards = dedupeCards(albumCards, 10);

    var playlistCards = [];
    var rawPlaylists = (autoData.playlists && Array.isArray(autoData.playlists.data)) ? autoData.playlists.data : [];
    for (var p = 0; p < rawPlaylists.length; p++) {
        var pc = parsePlaylistCard(rawPlaylists[p]);
        if (pc) playlistCards.push(pc);
    }
    playlistCards = dedupeCards(playlistCards, 10);

    var artistCards = [];
    var topRaw = (autoData.topquery && Array.isArray(autoData.topquery.data)) ? autoData.topquery.data : [];
    for (var t = 0; t < topRaw.length; t++) {
        if (topRaw[t] && String(topRaw[t].type || "").toLowerCase() === "artist") {
            var tc = parseArtistCard(topRaw[t]);
            if (tc) artistCards.push(tc);
        }
    }
    var rawArtists = (autoData.artists && Array.isArray(autoData.artists.data)) ? autoData.artists.data : [];
    for (var r = 0; r < rawArtists.length; r++) {
        var rc = parseArtistCard(rawArtists[r]);
        if (rc) artistCards.push(rc);
    }
    artistCards = dedupeCards(artistCards, 10);

    var sections = [];
    if (songCards.length) {
        sections.push({
            title: "Songs",
            layout: "list",
            items: songCards,
            more: { filter: "songs" }
        });
    }
    if (artistCards.length) {
        sections.push({
            title: "Artists",
            layout: "shelf",
            items: artistCards,
            more: { filter: "artists" }
        });
    }
    if (albumCards.length) {
        sections.push({
            title: "Albums",
            layout: "shelf",
            items: albumCards,
            more: { filter: "albums" }
        });
    }
    if (playlistCards.length) {
        sections.push({
            title: "Playlists",
            layout: "shelf",
            items: playlistCards,
            more: { filter: "playlists" }
        });
    }

    if (!sections.length) {
        return {
            page: {
                filters: SEARCH_FILTERS,
                items: [],
                next: null
            }
        };
    }

    return {
        page: {
            filters: SEARCH_FILTERS,
            sections: sections,
            next: null
        }
    };
}

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "").toLowerCase();
    var next = input.next ? trimText(input.next) : null;

    if (!query) {
        return Response.success({ filters: SEARCH_FILTERS, items: [], next: null });
    }

    var page = next ? (parseInt(next, 10) || 1) : 1;
    if (page < 1) page = 1;

    var built;
    if (filter === "songs") {
        built = searchByCall("search.getResults", query, page, parseTrackCard);
    } else if (filter === "albums") {
        built = searchByCall("search.getAlbumResults", query, page, parseAlbumCard);
    } else if (filter === "playlists") {
        built = searchByCall("search.getPlaylistResults", query, page, parsePlaylistCard);
    } else if (filter === "artists") {
        built = searchByCall("search.getArtistResults", query, page, parseArtistCard);
    } else {
        built = searchUnified(query);
    }

    if (built.failure) return built.failure;
    if (built.page.next && built.page.next === next) {
        built.page.next = null;
    }
    return Response.success(built.page);
}
