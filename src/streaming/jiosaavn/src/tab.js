load("common.js");

var LAUNCH_CACHE_KEY = "tab:launch";
var LAUNCH_TTL_MS = 300000;
var PAGE_SIZE = 20;

function fetchLaunchData() {
    var lang = getConfiguredLanguage();
    var cacheKey = LAUNCH_CACHE_KEY + ":" + lang;
    var cached = cacheGet(cacheKey);
    if (cached && typeof cached === "object") {
        return { data: cached };
    }
    var res = jioGet("webapi.getLaunchData", {});
    if (res.failure) return res;
    cacheSet(cacheKey, res.data, LAUNCH_TTL_MS);
    return res;
}

function parseList(raw, parser, limit) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
        var card = parser(raw[i]);
        if (card) out.push(card);
    }
    return dedupeCards(out, limit || 50);
}

function buildDiscoverPage() {
    var res = fetchLaunchData();
    if (res.failure) return res;
    var data = res.data || {};
    var sections = [];

    var trending = parseList(data.new_trending, parseEntityCard, 25);
    if (trending.length) {
        sections.push({
            title: "Trending Now",
            layout: "shelf",
            items: trending,
            more: { script: "tab", input: "trending" }
        });
    }

    var charts = parseList(data.charts, parsePlaylistCard, 25);
    if (charts.length) {
        sections.push({
            title: "Top Charts",
            layout: "shelf",
            items: charts,
            more: { script: "tab", input: "charts" }
        });
    }

    var newAlbums = parseList(data.new_albums, parseEntityCard, 25);
    if (newAlbums.length) {
        sections.push({
            title: "New Releases",
            layout: "shelf",
            items: newAlbums,
            more: { script: "tab", input: "new_releases" }
        });
    }

    var playlists = parseList(data.top_playlists, parsePlaylistCard, 25);
    if (playlists.length) {
        sections.push({
            title: "Editorial Picks",
            layout: "shelf",
            items: playlists,
            more: { script: "tab", input: "playlists" }
        });
    }

    if (!sections.length) {
        return { failure: Response.error("JioSaavn returned no home content", { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    if (sections.length === 1) {
        return { page: { items: sections[0].items, next: null } };
    }

    return { page: { sections: sections, next: null } };
}

function buildTrendingPage() {
    var lang = getPrimaryLanguage();
    var res = jioGet("content.getTrending", { entity_type: "song", entity_language: lang });
    var items = [];
    if (!res.failure && Array.isArray(res.data)) {
        items = parseList(res.data, parseEntityCard, 100);
    }
    if (!items.length) {
        var launch = fetchLaunchData();
        if (launch.failure) return res.failure ? res : launch;
        items = parseList(launch.data && launch.data.new_trending, parseEntityCard, 100);
    }
    if (!items.length) {
        return { failure: Response.error("No trending tracks available", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, next: null } };
}

function buildChartsPage() {
    var res = jioGet("content.getCharts", {});
    if (res.failure) return res;
    var items = parseList(res.data, parsePlaylistCard, 100);
    if (!items.length) {
        return { failure: Response.error("No charts available", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, next: null } };
}

function buildNewReleasesPage(next) {
    var page = next ? (parseInt(next, 10) || 1) : 1;
    if (page < 1) page = 1;
    var res = jioGet("content.getAlbums", { p: page, n: PAGE_SIZE });
    if (res.failure) return res;
    var data = res.data || {};
    var items = parseList(data.data, parseEntityCard, 100);
    if (!items.length && page === 1) {
        return { failure: Response.error("No new releases available", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var hasMore = data.last_page === false && items.length > 0;
    var nextToken = hasMore ? String(page + 1) : null;
    if (nextToken === next) nextToken = null;
    return { page: { items: items, next: nextToken } };
}

function buildPlaylistsPage(next) {
    var page = next ? (parseInt(next, 10) || 1) : 1;
    if (page < 1) page = 1;
    var res = jioGet("content.getFeaturedPlaylists", {
        fetch_from_serialized_files: "true",
        p: page,
        n: PAGE_SIZE
    });
    if (res.failure) return res;
    var data = res.data || {};
    var items = parseList(data.data, parsePlaylistCard, 100);
    if (!items.length && page === 1) {
        return { failure: Response.error("No featured playlists available", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var hasMore = data.last_page === false && items.length > 0;
    var nextToken = hasMore ? String(page + 1) : null;
    if (nextToken === next) nextToken = null;
    return { page: { items: items, next: nextToken } };
}

function buildArtistSongsPage(rawArtistId, next) {
    var artistId = stripIdPrefix(rawArtistId, "artist");
    if (!artistId) {
        return { failure: Response.error("Invalid JioSaavn artist ID", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var page = next ? parseInt(next, 10) : 0;
    if (isNaN(page) || page < 0) page = 0;

    var res = jioGet("artist.getArtistMoreSong", {
        artistId: artistId,
        category: "popularity",
        sort_order: "desc",
        page: page
    });
    if (res.failure) return res;

    var topSongs = (res.data && res.data.topSongs) ? res.data.topSongs : {};
    var rawList = Array.isArray(topSongs.songs) ? topSongs.songs : [];
    var items = parseList(rawList, parseTrackCard, 100);
    if (!items.length && page === 0) {
        return { failure: Response.error("No songs found for this artist", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var hasMore = topSongs.last_page === false && items.length > 0;
    var nextToken = hasMore ? String(page + 1) : null;
    if (nextToken === next) nextToken = null;
    return { page: { items: items, next: nextToken } };
}

function buildArtistAlbumsPage(rawArtistId, next) {
    var artistId = stripIdPrefix(rawArtistId, "artist");
    if (!artistId) {
        return { failure: Response.error("Invalid JioSaavn artist ID", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var page = next ? parseInt(next, 10) : 0;
    if (isNaN(page) || page < 0) page = 0;

    var res = jioGet("artist.getArtistMoreAlbum", {
        artistId: artistId,
        category: "popularity",
        sort_order: "desc",
        page: page
    });
    if (res.failure) return res;

    var topAlbums = (res.data && res.data.topAlbums) ? res.data.topAlbums : {};
    var rawList = Array.isArray(topAlbums.albums) ? topAlbums.albums : [];
    var items = parseList(rawList, parseAlbumCard, 100);
    if (!items.length && page === 0) {
        return { failure: Response.error("No albums found for this artist", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var hasMore = topAlbums.last_page === false && items.length > 0;
    var nextToken = hasMore ? String(page + 1) : null;
    if (nextToken === next) nextToken = null;
    return { page: { items: items, next: nextToken } };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    var next = input.next ? trimText(input.next) : null;

    var built;
    if (which === "discover") {
        built = buildDiscoverPage();
    } else if (which === "trending") {
        built = buildTrendingPage();
    } else if (which === "charts") {
        built = buildChartsPage();
    } else if (which === "new_releases") {
        built = buildNewReleasesPage(next);
    } else if (which === "playlists") {
        built = buildPlaylistsPage(next);
    } else if (which.indexOf("artist-songs:") === 0) {
        built = buildArtistSongsPage(which.substring("artist-songs:".length), next);
    } else if (which.indexOf("artist-albums:") === 0) {
        built = buildArtistAlbumsPage(which.substring("artist-albums:".length), next);
    } else {
        return Response.error("Unknown tab input: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;
    return Response.success(built.page);
}
