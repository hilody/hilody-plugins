load("common.js");

function execute(input) {
    input = input || {};
    var isFresh = false;
    var idParam = "";
    if (typeof input === "string") {
        idParam = input;
    } else {
        idParam = input.id || input.rid || input.mid || "";
        isFresh = Boolean(input.fresh);
    }

    var id = extractKuwoId(idParam);
    var cacheKey = id ? ("st:" + id) : "";

    function fail(message, kind) {
        if (isFresh && cacheKey) {
            cacheRemove(cacheKey);
        }
        return Response.error(message, { kind: kind || ERROR_KIND.INVALID_RESPONSE });
    }

    if (!id) {
        return fail("Missing valid Kuwo Music track ID (rid)", ERROR_KIND.UNAVAILABLE);
    }

    // Cache check
    var nowMs = Date.now();
    if (isFresh) {
        cacheRemove(cacheKey);
    } else {
        var cached = cacheGet(cacheKey);
        if (cached && cached.expiresAtMs) {
            if (cached.expiresAtMs - nowMs > 60000) {
                return Response.success(cached);
            }
        }
    }

    var streamApi = "https://antiserver.kuwo.cn/anti.s?type=convert_url&rid=" + id + "&format=mp3&response=url";
    var resWrap = kuwoGet(streamApi);
    if (resWrap.failure) return resWrap.failure;

    var streamUrl = "";
    try {
        streamUrl = trimText(resWrap.res.text());
    } catch (e) {
        return fail("Unable to read response from Kuwo audio server", ERROR_KIND.INVALID_RESPONSE);
    }

    streamUrl = streamUrl.replace(/^http:\/\//i, "https://");

    // For a song it may not play, Kuwo sends an 11-second notice, always this file.
    if (!streamUrl || streamUrl.indexOf("http") !== 0 || streamUrl.indexOf("refuse") !== -1 || /\/588957081\.mp3(?:\?|$)/.test(streamUrl)) {
        return fail("This track requires a Kuwo VIP account or is copyright-restricted", ERROR_KIND.RESTRICTED);
    }

    // The hex segment in the path is the time the address was issued, not its expiry.
    var expiresAtMs = nowMs + 2 * 60 * 60 * 1000;

    var result = {
        url: streamUrl,
        headers: {
            "User-Agent": USER_AGENT,
            "Referer": "https://www.kuwo.cn/"
        },
        mimeType: "audio/mpeg",
        bitrate: 320000,
        expiresAtMs: expiresAtMs
    };

    cacheSet(cacheKey, result, 30 * 60 * 1000);

    return Response.success(result);
}
