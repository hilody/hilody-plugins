load("common.js");

function execute(input) {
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

    var playlistUrl = YT_BASE + "/playlist?list=" + encodeURIComponent(id) + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
    // The playlist page sometimes comes back without its page data: ask once more.
    var initialData = null;
    for (var attempt = 0; attempt < 2 && !initialData; attempt++) {
        var rsp = fetch(playlistUrl, { headers: buildPreferredHeaders() });
        if (!rsp.ok) {
            return Response.error("Failed to load YouTube album (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
        }
        initialData = extractInitialDataFromHtml(rsp.text());
    }
    if (!initialData) {
        return Response.error("Invalid YouTube album response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    if (initialData.alerts && initialData.alerts.length) {
        for (var a = 0; a < initialData.alerts.length; a++) {
            var alert = initialData.alerts[a].alertRenderer;
            if (alert && alert.type === "ERROR") {
                return Response.error(getTextValue(alert.text) || "Album not found", { kind: ERROR_KIND.UNAVAILABLE });
            }
        }
    }

    var mf = initialData.microformat && initialData.microformat.microformatDataRenderer ? initialData.microformat.microformatDataRenderer : null;
    var title = stripKindPrefix(mf && mf.title) || "Album";
    var description = (mf && mf.description) || "";
    var thumbnails = mf && mf.thumbnail && mf.thumbnail.thumbnails ? mf.thumbnail.thumbnails : null;
    var artworkUrl = chooseArtworkUrl(thumbnails, id);

    var cards = parseCardsFromInitialData(initialData);
    var tracks = cards.items.filter(function(x) { return x.kind === "track"; });

    var result = {
        info: {
            title: title,
            artworkUrl: artworkUrl,
            description: description,
            webUrl: YT_BASE + "/playlist?list=" + id,
            artists: []
        },
        tracks: tracks,
        next: null,
        sections: []
    };
    // Owner / artist only: the app shows the track count itself.
    var owner = detailOwner(initialData);
    if (owner) result.info.subtitle = owner;

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
