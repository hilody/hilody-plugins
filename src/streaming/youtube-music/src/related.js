load("common.js");
load("ytm.js");

// The song's YouTube Music radio.
function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var next = trimText(input.next || "");
    var cacheKey = "rel:" + id + (next ? ":n:" + next : "");
    var cached = cacheGet(cacheKey);
    if (cached) return Response.success(cached);

    var body = { isAudioOnly: true, enablePersistentPlaylistPanel: true };
    if (next) {
        body.continuation = next;
    } else {
        body.videoId = id;
        body.playlistId = "RDAMVM" + id;
    }
    var wrap = ytmRequest(body, "next");
    if (wrap.failure) return wrap.failure;
    var token = ytmRadioContinuationToken(wrap.json);
    var page = { items: parseYtmMixTracks(wrap.json, id), next: token && token !== next ? token : null };
    cacheSet(cacheKey, page, 120000);
    return Response.success(page);
}
