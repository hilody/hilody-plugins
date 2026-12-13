load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing podcast ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var url = ITUNES_BASE + "/lookup?id=" + encodeURIComponent(id) + "&media=podcast&entity=podcastEpisode&limit=50";
    var res = fetchItunesJson(url);
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind });
    }

    var results = Array.isArray(res.json.results) ? res.json.results : [];
    if (results.length === 0) {
        return Response.error("Podcast not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var show = results[0] || {};
    var showTitle = trimText(show.collectionName || show.trackName || "Podcast");
    var showArtist = sanitizeArtist(show.artistName || showTitle);
    var showArt = upgradeArtworkUrl(show.artworkUrl600 || show.artworkUrl100 || "");
    var tracks = [];

    for (var i = 1; i < results.length; i++) {
        var ep = parseEpisodeResult(results[i], showArtist, showTitle, showArt);
        if (ep) tracks.push(ep);
    }

    var out = {
        id: String(id),
        title: showTitle,
        artist: showArtist,
        tracks: tracks
    };
    if (showArt && isAllowedArtwork(showArt)) out.artworkUrl = showArt;
    if (show.collectionViewUrl) out.webUrl = String(show.collectionViewUrl);
    return Response.success(out);
}
