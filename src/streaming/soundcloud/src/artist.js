load("common.js");

function execute(input) {
    startRequests();
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing artist ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "art:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var user = null;
    var status = 0;
    if (/^\d+$/.test(id)) {
        var uRsp = fetchWithAuth(SC_API_BASE + "/users/" + id);
        status = uRsp.status;
        if (uRsp.ok) user = safeJsonParse(uRsp.text());
    } else {
        var resRsp = fetchWithAuth(SC_API_BASE + "/resolve?url=" + encodeURIComponent(SC_WEB_BASE + "/" + id));
        status = resRsp.status;
        if (resRsp.ok) user = safeJsonParse(resRsp.text());
    }

    if (!user) {
        if (status !== 200 && status !== 404) {
            return Response.error("SoundCloud HTTP " + status, { kind: status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.NETWORK });
        }
        return Response.error("SoundCloud artist info not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var numericId = user.id ? String(user.id) : id;
    var tracksRsp = fetchWithAuth(SC_API_BASE + "/users/" + numericId + "/tracks?limit=20");
    var got = scList(tracksRsp);
    if (got.failure) return got.failure;

    var tracks = [];
    var rawTracks = got.list;
    for (var i = 0; i < rawTracks.length; i++) {
        var card = parseTrackCard(rawTracks[i]);
        if (card) tracks.push(card);
    }

    var name = trimText(user.username || user.full_name || id);
    var subs = followersText(user.followers_count);
    var artworkUrl = chooseArtworkUrl(user.avatar_url);
    var webUrl = user.permalink_url || (SC_WEB_BASE + "/" + id);

    var result = {
        info: {
            title: name,
            artworkUrl: artworkUrl,
            description: trimText(user.description || ""),
            webUrl: webUrl
        },
        sections: [
            {
                title: "Top Tracks",
                layout: "list",
                items: tracks
            }
        ]
    };

    if (subs) result.info.subtitle = subs;

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
