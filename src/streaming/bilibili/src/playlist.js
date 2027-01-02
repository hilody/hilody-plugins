load("common.js");

function execute(input) {
    input = input || {};
    var id = extractBvid(input.id || "");
    if (!id) {
        return Response.error("Missing Bilibili video ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "pl:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var viewUrl = BILI_API_BASE + "/x/web-interface/view?" + videoParam(id);
    var rsp = fetchBili(viewUrl);

    if (rsp.status === 404) {
        return Response.error("Video or playlist not found on Bilibili", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (!rsp.ok) {
        return Response.error("Failed to load data from Bilibili (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data) {
        var err = biliApiError(json, "Invalid Bilibili data");
        return Response.error(err.message, { kind: err.kind });
    }

    var vData = json.data;
    var title = stripHtml(vData.title || "Playlist");
    var artist = trimText((vData.owner && vData.owner.name) || "Bilibili");
    var artworkUrl = chooseArtworkUrl(vData.pic);
    var webUrl = BILI_WEB_BASE + "/video/" + id;
    var description = trimText(vData.desc || "");

    var tracks = [];
    var pages = Array.isArray(vData.pages) ? vData.pages : [];
    if (pages.length > 1) {
        for (var i = 0; i < pages.length; i++) {
            var p = pages[i];
            var durationMs = parseDurationMs(p.duration);
            var track = {
                kind: "track",
                id: id + "?p=" + p.page,
                title: stripHtml(p.part || (title + " - P" + p.page)),
                artist: artist,
                artists: [{ id: String((vData.owner && vData.owner.mid) || "") || undefined, title: artist }],
                artworkUrl: artworkUrl,
                webUrl: webUrl + "?p=" + p.page
            };
            // An unknown duration is left out, not sent as 0.
            if (durationMs > 0) track.durationMs = durationMs;
            tracks.push(track);
        }
    } else {
        var single = parseTrackCard(vData);
        if (single) tracks.push(single);
    }

    var knownArtist = artist && artist.toLowerCase() !== "bilibili" ? artist : "";
    var result = {
        info: {
            title: title,
            artworkUrl: artworkUrl,
            description: description,
            webUrl: webUrl,
            artists: knownArtist ? [{ id: String((vData.owner && vData.owner.mid) || "") || undefined, title: knownArtist }] : []
        },
        tracks: tracks,
        next: null,
        sections: []
    };
    if (knownArtist) result.info.subtitle = knownArtist;

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
