load("common.js");

function execute(input) {
    SC_ACTIVE_REQUEST_BUDGET = { left: 10 };
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing album ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "alb:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var plUrl = SC_API_BASE + "/playlists/" + encodeURIComponent(id);
    var rsp = fetchWithAuth(plUrl);

    if (rsp.status === 404) {
        return Response.error("Album not found on SoundCloud", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (!rsp.ok) {
        return Response.error("Failed to load SoundCloud album (HTTP " + rsp.status + ")", { kind: rsp.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.NETWORK });
    }

    var json = safeJsonParse(rsp.text());
    if (!json) {
        return Response.error("Invalid SoundCloud album data", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var title = trimText(json.title) || "Album";
    var artist = json.user ? trimText(json.user.username || json.user.full_name || "") : "";
    var knownArtist = artist && artist.toLowerCase() !== "soundcloud" ? artist : "";
    var artworkUrl = chooseArtworkUrl(json.artwork_url, json.user && json.user.avatar_url);
    var webUrl = json.permalink_url || (SC_WEB_BASE + "/playlists/" + id);
    var description = trimText(json.description || "");

    var tracks = [];
    var rawTracks = hydrateTrackStubs(Array.isArray(json.tracks) ? json.tracks : []);
    for (var i = 0; i < rawTracks.length; i++) {
        var card = parseTrackCard(rawTracks[i]);
        if (card) tracks.push(card);
    }

    var result = {
        info: {
            title: title,
            artworkUrl: artworkUrl,
            description: description,
            webUrl: webUrl,
            artists: knownArtist ? [json.user.id ? { id: String(json.user.id), title: knownArtist } : { title: knownArtist }] : []
        },
        tracks: tracks,
        next: null,
        sections: []
    };
    if (knownArtist) result.info.subtitle = knownArtist;

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
