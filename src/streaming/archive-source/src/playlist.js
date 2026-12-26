load("common.js");

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var parsed = extractArchiveId(rawId);

    if (!parsed.identifier) {
        return Response.error("Missing Internet Archive playlist ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "pl2:" + parsed.identifier;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var metaUrl = "https://archive.org/metadata/" + encodeURIComponent(parsed.identifier);
    var resWrap = archiveGet(metaUrl);
    if (resWrap.failure) return resWrap.failure;

    var json = null;
    try {
        json = resWrap.res.json();
    } catch (e) {
        return Response.error("Invalid Internet Archive playlist response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var meta = (json && json.metadata) ? json.metadata : {};
    var title = decodeHtml(meta.title || parsed.identifier);
    var artists = archiveArtists(meta.creator || "Internet Archive");
    var artist = artistLine(artists);
    var artworkUrl = "https://archive.org/services/img/" + encodeURIComponent(parsed.identifier);
    var files = (json && Array.isArray(json.files)) ? json.files : [];
    var items = [];

    for (var i = 0; i < files.length; i++) {
        var f = files[i];
        if (!isAudioFile(f)) continue;

        var fName = f.name;
        var trackTitle = decodeHtml(f.title || fName.replace(/\.[a-zA-Z0-9]+$/, ""));
        var trackArtists = archiveArtists(f.creator);
        if (!trackArtists.length) trackArtists = artists;
        var trackArtist = artistLine(trackArtists);
        var durSec = parseFloat(f.length || "0") || 0;

        var card = {
            kind: "track",
            id: parsed.identifier + ":" + fName,
            title: trackTitle,
            artist: trackArtist,
            artists: trackArtists,
            artworkUrl: artworkUrl,
            webUrl: "https://archive.org/details/" + encodeURIComponent(parsed.identifier)
        };
        if (durSec > 0) card.durationMs = Math.round(durSec * 1000);
        items.push(card);
    }

    var result = {
        kind: "playlist",
        id: parsed.identifier,
        title: title,
        artist: artist,
        artworkUrl: artworkUrl,
        items: items
    };

    cacheSet(cacheKey, result, 300000);
    return Response.success(result);
}
