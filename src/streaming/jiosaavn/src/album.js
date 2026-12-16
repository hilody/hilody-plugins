load("common.js");

function execute(input) {
    input = input || {};
    var idParam = (typeof input === "string") ? input : (input.id || "");
    var rawId = stripIdPrefix(idParam, "album");
    if (!rawId) {
        return Response.error("Invalid JioSaavn album ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var res = jioGet("content.getAlbumDetails", { albumid: rawId });
    if (res.failure) return res.failure;

    var data = res.data;
    if (!data || typeof data !== "object" || (!data.title && !data.id)) {
        return Response.error("Album not found on JioSaavn", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var title = cleanText(data.title || "");
    if (!title) {
        return Response.error("Album has no title", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var extracted = extractArtistsFromItem(data);
    var artworkUrl = upgradeArtworkUrl(data.image || "");
    var webUrl = safeHttpsUrl(data.perma_url || "");
    var year = parseYear(data);
    var description = cleanMultilineText(data.header_desc || "");
    if (description.length > 5000) description = description.substring(0, 5000);

    var rawList = Array.isArray(data.list) ? data.list : [];
    var tracks = [];
    for (var i = 0; i < rawList.length; i++) {
        var tc = parseTrackCard(rawList[i]);
        if (tc) tracks.push(tc);
    }
    tracks = dedupeCards(tracks, 500);

    var trackCount = parseIntSafe(data.list_count) || tracks.length;

    var info = { title: title };
    if (extracted.artist) info.artist = extracted.artist;
    if (extracted.artists.length) info.artists = extracted.artists;
    if (artworkUrl) info.artworkUrl = artworkUrl;
    if (webUrl) info.webUrl = webUrl;
    if (year) info.year = year;
    if (trackCount > 0) info.trackCount = trackCount;
    if (description) info.description = description;

    var lang = formatLanguageLabel(data.language);
    if (lang && isSafeSubtitle(lang, info.artist, title)) {
        info.subtitle = lang;
    }

    return Response.success({
        info: info,
        tracks: tracks,
        next: null
    });
}
