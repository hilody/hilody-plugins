load("common.js");

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    if (!rawId) {
        return Response.error("Missing Bandcamp track info", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var parts = splitBandcampTrackId(rawId);
    var pageUrl = parts.pageUrl;
    var targetTrackId = parts.trackId;

    if (!pageUrl.startsWith("http")) {
        return Response.error("Invalid Bandcamp URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "stream:" + pageUrl + ":" + targetTrackId;
    if (input.fresh) {
        cacheStorage.removeItem(CACHE_PREFIX + cacheKey);
    } else {
        var cached = cacheGet(cacheKey);
        if (cached && (!cached.expiresAtMs || cached.expiresAtMs > Date.now() + 60000)) {
            return Response.success(cached);
        }
    }

    var fetchWrap = bandcampGet(pageUrl);
    if (fetchWrap.failure) return fetchWrap.failure;

    var html = "";
    try {
        html = fetchWrap.res.text();
    } catch (e) {
        return Response.error("Unable to read HTML response from Bandcamp", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var tralbum = extractTralbumFromHtml(html);
    if (!tralbum) {
        return Response.error("Playback metadata (data-tralbum) not found on this Bandcamp page", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var trackList = Array.isArray(tralbum.trackinfo) ? tralbum.trackinfo : [];
    if (trackList.length === 0) {
        return Response.error("No tracks found on this Bandcamp page", { kind: ERROR_KIND.UNSUPPORTED });
    }

    var selectedTrack = null;
    if (targetTrackId) {
        for (var i = 0; i < trackList.length; i++) {
            if (String(trackList[i].id) === String(targetTrackId)) {
                selectedTrack = trackList[i];
                break;
            }
        }
    }

    if (!selectedTrack) {
        for (var j = 0; j < trackList.length; j++) {
            if (trackList[j].file && trackList[j].file["mp3-128"]) {
                selectedTrack = trackList[j];
                break;
            }
        }
    }

    if (!selectedTrack || !selectedTrack.file || !selectedTrack.file["mp3-128"]) {
        return Response.error("This track is not available for free streaming on Bandcamp (album purchase required)", { kind: ERROR_KIND.RESTRICTED });
    }

    var streamUrl = selectedTrack.file["mp3-128"];
    var expiresAtMs = null;
    var tsMatch = streamUrl.match(/[?&]ts=(\d+)/) || streamUrl.match(/[?&]token=(\d+)_/);
    if (tsMatch) {
        var sec = parseInt(tsMatch[1], 10);
        if (sec > 0) {
            expiresAtMs = sec * 1000;
        }
    }

    var result = {
        url: streamUrl,
        headers: {
            "User-Agent": USER_AGENT,
            "Referer": pageUrl
        },
        mimeType: "audio/mpeg",
        bitrate: 128000,
        expiresAtMs: expiresAtMs
    };

    cacheSet(cacheKey, result, 300000);
    return Response.success(result);
}
