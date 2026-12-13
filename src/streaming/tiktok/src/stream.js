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

    // If fresh requested and cached URL is missing or near expiry, try refreshing detail HTML
    var cachedUrl = rec ? (pref === "video" && rec.videoUrl ? rec.videoUrl : rec.musicUrl) : "";
    var cachedExpiry = cachedUrl ? parseTikTokUrlExpiryMs(cachedUrl) : 0;
    var needsRefresh = !rec || !cachedUrl || (input.fresh && cachedExpiry > 0 && cachedExpiry - now < 5 * 60 * 1000);

    if (needsRefresh) {
        var detailTarget = rec && rec.webUrl ? rec.webUrl : (TT_BASE_URL + "/@tiktok/video/" + id);
        var refreshed = fetchVideoDetailHtml(detailTarget);
        if (refreshed) {
            rec = refreshed;
        }
    }

    if (!rec) {
        return Response.error(
            "TikTok track not in cache and direct detail fetch requires a TikTok browser cookie in plugin settings.",
            { kind: ERROR_KIND.AUTH_REQUIRED }
        );
    }

    var useVideo = pref === "video" && !!rec.videoUrl && !!(rec.mediaCookie || getUserCookie());
    var streamUrl = useVideo ? rec.videoUrl : (rec.musicUrl || rec.videoUrl);

    if (!streamUrl) {
        return Response.error(
            "No playable audio URL available. Add a TikTok cookie in plugin settings or re-open from Explore.",
            { kind: ERROR_KIND.AUTH_REQUIRED }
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
