load("common.js");

/**
 * Resolve a playable audio stream URL for a TikTok track ID.
 *
 * Input:  { id: string, fresh?: boolean }
 * Output: Response.success({ url, mimeType, bitrate?, expiresAtMs?, headers? })
 */
function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var pref = getAudioSourcePref();
    var rec = readCachedRecord(id);
    var now = Date.now();

    // `fresh` means the app was refused the last link (403 / 410): ask for a new one.
    var cachedUrl = rec ? (pref === "video" && rec.videoUrl ? rec.videoUrl : rec.musicUrl) : "";
    var cachedExpiry = cachedUrl ? parseTikTokUrlExpiryMs(cachedUrl) : 0;
    var needsRefresh = !cachedUrl || !!input.fresh || cachedExpiry - now < 5 * 60 * 1000;
    var failKind = ERROR_KIND.SERVER;

    if (needsRefresh) {
        var detailTarget = rec && rec.webUrl ? rec.webUrl : (TT_BASE_URL + "/@tiktok/video/" + id);
        var refreshed = fetchVideoDetail(detailTarget);
        if (refreshed.rec) {
            rec = refreshed.rec;
        } else {
            failKind = refreshed.kind || failKind;
        }
    }

    if (!rec || ((input.fresh || (cachedExpiry > 0 && cachedExpiry <= now)) && !refreshed.rec)) {
        return Response.error("Could not load the TikTok video", { kind: failKind });
    }

    var useVideo = pref === "video" && !!rec.videoUrl && !!(rec.mediaCookie || getUserCookie());
    var streamUrl = useVideo ? rec.videoUrl : (rec.musicUrl || rec.videoUrl);

    if (!streamUrl) {
        return Response.error(
            "No playable audio URL available. Add a TikTok cookie in plugin settings or re-open from Explore.",
            { kind: ERROR_KIND.RESTRICTED }
        );
    }

    var headers = {
        "Accept": "*/*",
        "Referer": rec.webUrl || (TT_BASE_URL + "/"),
        "Origin": TT_BASE_URL,
        "User-Agent": TT_DESKTOP_UA
    };
    var cookie = rec.mediaCookie || getUserCookie();
    if (useVideo && cookie) {
        headers["Cookie"] = cookie;
    }

    return Response.success({
        url: streamUrl,
        mimeType: useVideo ? "video/mp4" : detectAudioMimeType(streamUrl),
        bitrate: 128,
        expiresAtMs: parseTikTokUrlExpiryMs(streamUrl),
        headers: headers
    });
}
