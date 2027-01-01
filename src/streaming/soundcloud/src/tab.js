load("common.js");

// Real SoundCloud data: the trending charts and a live playlist search — not
// keyword searches of tracks under a "chart" name.
var ALL_MUSIC = "soundcloud:genres:all-music";

var TABS = {
    trending: { kind: "tracks", label: "Trending" },
    playlists: { kind: "playlists", label: "Hot Playlists" }
};

function chartUrl(offset) {
    return SC_API_BASE + "/charts?kind=trending&genre=" + encodeURIComponent(ALL_MUSIC) +
        "&limit=20&offset=" + offset;
}

function playlistSearchUrl(offset) {
    return SC_API_BASE + "/search/playlists?q=" + encodeURIComponent("hot hits") +
        "&limit=20&offset=" + offset;
}

function execute(input) {
    startRequests();
    input = input || {};
    var which = trimText(input.input || "trending") || "trending";
    var tab = TABS[which];
    if (!tab) {
        return Response.error("Invalid tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;
    var limit = 20;
    var cacheKey = "tab:" + which + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var url = which === "trending" ? chartUrl(offset) : playlistSearchUrl(offset);
    var rsp = fetchWithAuth(url);

    if (rsp.status >= 500) {
        return Response.error("SoundCloud server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }
    if (!rsp.ok) {
        return Response.error("Failed to load SoundCloud data (HTTP " + rsp.status + ")", { kind: rsp.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.INVALID_RESPONSE });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.collection)) {
        return Response.error("Invalid SoundCloud data format", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var items = [];
    var seen = {};
    for (var i = 0; i < json.collection.length; i++) {
        var entry = json.collection[i];
        // A chart row wraps its item: {track: {...}}.
        if (which === "trending" && entry && entry.track) entry = entry.track;
        var card = which === "playlists" ? parsePlaylistCard(entry) : parseTrackCard(entry);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    if (!items.length && offset === 0) {
        return Response.error("SoundCloud returned an empty list", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var page = {
        items: items,
        next: json.collection.length >= limit ? String(offset + limit) : null
    };

    cacheSet(cacheKey, page, 300000);
    return Response.success(page);
}
