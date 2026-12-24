load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing episode ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var rec = !input.fresh ? readCachedEpisode(id) : null;
    if (!rec || !rec.url) {
        var parts = id.split(":");
        var showId = parts.length === 2 ? parts[0] : "";
        var trackId = parts.length === 2 ? parts[1] : parts[0];
        if (showId) {
            var res = fetchItunesJson(ITUNES_BASE + "/lookup?id=" + encodeURIComponent(showId) + "&media=podcast&entity=podcastEpisode&limit=100");
            if (res.ok && Array.isArray(res.json.results)) {
                for (var i = 1; i < res.json.results.length; i++) {
                    var row = res.json.results[i];
                    if (row && String(row.trackId) === trackId && row.episodeUrl) {
                        rec = {
                            url: String(row.episodeUrl),
                            mimeType: episodeMimeType(row.episodeFileExtension, row.episodeContentType, row.episodeUrl)
                        };
                        cacheEpisode(id, rec);
                        break;
                    }
                }
            }
        }
    }

    if (!rec || !rec.url) {
        return Response.error("Podcast episode audio URL not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (!playable(rec.url)) {
        return Response.error("This episode is on a server the plugin may not reach", { kind: ERROR_KIND.UNAVAILABLE });
    }

    return Response.success({
        url: String(rec.url),
        mimeType: String(rec.mimeType || "audio/mpeg"),
        bitrate: 128
    });
}
