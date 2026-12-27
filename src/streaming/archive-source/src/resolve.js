load("common.js");

function execute(input) {
    input = input || {};
    var url = trimText((typeof input === "string") ? input : (input.url || input.id || ""));

    var parsed = extractArchiveId(url);
    if (!parsed.identifier) {
        return Response.error("Invalid Internet Archive URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "res3:" + parsed.identifier + ":" + (parsed.filename || "") + ":" + preferredAudioFormat();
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
        return Response.error("Invalid metadata response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var meta = (json && json.metadata) ? json.metadata : {};
    if (meta.mediatype === "collection") {
        return Response.error("This Internet Archive page is a collection, open one of its items", { kind: ERROR_KIND.UNSUPPORTED });
    }
    var title = decodeHtml(meta.title || parsed.identifier);
    var artists = archiveArtists(meta.creator || "Internet Archive");
    var artist = artistLine(artists);
    var artworkUrl = "https://archive.org/services/img/" + encodeURIComponent(parsed.identifier);
    var files = (json && Array.isArray(json.files)) ? json.files : [];

    // If specific filename was targeted
    if (parsed.filename) {
        var foundFile = null;
        for (var i = 0; i < files.length; i++) {
            if (files[i].name === parsed.filename) {
                foundFile = files[i];
                break;
            }
        }
        var trackTitle = foundFile ? decodeHtml(foundFile.title || foundFile.name) : (parsed.filename || title);
        var durationMs = foundFile ? parseDurationMs(foundFile.length) : 0;

        var trackItem = {
            kind: "track",
            id: parsed.identifier + ":" + parsed.filename,
            title: trackTitle,
            artist: artist,
            artists: artists,
            artworkUrl: artworkUrl,
            webUrl: "https://archive.org/details/" + encodeURIComponent(parsed.identifier)
        };
        if (durationMs > 0) trackItem.durationMs = durationMs;
        cacheSet(cacheKey, trackItem, 300000);
        return Response.success(trackItem);
    }

    var songs = groupSongs(files, preferredAudioFormat());

    var resolvedItem;
    if (songs.length > 1) {
        resolvedItem = {
            kind: "album",
            id: parsed.identifier,
            title: title,
            artist: artist,
            artists: artists,
            artworkUrl: artworkUrl,
            webUrl: "https://archive.org/details/" + encodeURIComponent(parsed.identifier)
        };
    } else {
        var song = songs[0];
        resolvedItem = {
            kind: "track",
            id: parsed.identifier + (song ? (":" + song.name) : ""),
            title: title,
            artist: artist,
            artists: artists,
            artworkUrl: artworkUrl,
            webUrl: "https://archive.org/details/" + encodeURIComponent(parsed.identifier)
        };
        if (song && song.durationMs > 0) resolvedItem.durationMs = song.durationMs;
    }

    cacheSet(cacheKey, resolvedItem, 300000);
    return Response.success(resolvedItem);
}
