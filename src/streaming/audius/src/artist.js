load("common.js");

function execute(input) {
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

    var appName = getAppName();
    var userUrl = AUDIUS_API_BASE + "/v1/users/" + encodeURIComponent(id) + "?app_name=" + encodeURIComponent(appName);
    var rsp = fetch(userUrl);

    if (rsp.status === 404 || !rsp.ok) {
        userUrl = AUDIUS_API_BASE + "/v1/users/handle/" + encodeURIComponent(id) + "?app_name=" + encodeURIComponent(appName);
        rsp = fetch(userUrl);
    }

    if (!rsp.ok) {
        var kind = rsp.status === 404 ? ERROR_KIND.UNAVAILABLE : ERROR_KIND.NETWORK;
        return Response.error("Failed to load Audius artist info (HTTP " + rsp.status + ")", { kind: kind });
    }

    var json = safeJsonParse(rsp.text());
    var user = json && json.data ? (Array.isArray(json.data) ? json.data[0] : json.data) : null;
    if (!user) {
        return Response.error("Invalid Audius artist data", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var numericId = user.id ? String(user.id) : id;
    var tracksUrl = AUDIUS_API_BASE + "/v1/users/" + encodeURIComponent(numericId) + "/tracks?limit=20&app_name=" + encodeURIComponent(appName);
    var tracksRsp = fetch(tracksUrl);
    var got = audiusList(tracksRsp);
    if (got.failure) return got.failure;

    var tracks = [];
    var rawTracks = got.list;
    for (var i = 0; i < rawTracks.length; i++) {
        var card = parseTrackCard(rawTracks[i]);
        if (card) tracks.push(card);
    }

    var name = trimText(user.name || user.handle || id);
    var subs = followersText(user.follower_count);
    var artworkUrl = chooseArtworkUrl(user.profile_picture);
    var webUrl = user.handle ? (AUDIUS_WEB_BASE + "/" + user.handle) : (AUDIUS_WEB_BASE + "/users/" + id);

    var result = {
        info: {
            title: name,
            artworkUrl: artworkUrl,
            description: trimText(user.bio || ""),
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
