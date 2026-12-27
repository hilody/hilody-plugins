load("common.js");

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var parsed = extractArchiveId(rawId);

    if (!parsed.identifier) {
        return Response.error("Missing Internet Archive album ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "album3:" + parsed.identifier + ":" + preferredAudioFormat();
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
        return Response.error("Invalid Internet Archive album response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var meta = (json && json.metadata) ? json.metadata : {};
    var title = decodeHtml(meta.title || parsed.identifier);
    var artists = archiveArtists(meta.creator || "Internet Archive");
    var artist = artistLine(artists);
    var artworkUrl = "https://archive.org/services/img/" + encodeURIComponent(parsed.identifier);
    var files = (json && Array.isArray(json.files)) ? json.files : [];
    var items = trackCards(parsed.identifier, files, artists, artworkUrl);

    var result = {
        kind: "album",
        id: parsed.identifier,
        title: title,
        artist: artist,
        artists: artists,
        artworkUrl: artworkUrl,
        items: items
    };

    cacheSet(cacheKey, result, 300000);
    return Response.success(result);
}
