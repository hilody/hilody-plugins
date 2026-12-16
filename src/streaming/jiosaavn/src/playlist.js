load("common.js");

var PLAYLIST_PAGE_SIZE = 50;

function execute(input) {
    input = input || {};
    var idParam = (typeof input === "string") ? input : (input.id || "");
    var rawId = stripIdPrefix(idParam, "playlist");
    var next = input.next ? trimText(input.next) : null;

    if (!rawId) {
        return Response.error("Invalid JioSaavn playlist ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var page = next ? (parseInt(next, 10) || 1) : 1;
    if (page < 1) page = 1;

    var res = jioGet("playlist.getDetails", {
        listid: rawId,
        p: page,
        n: PLAYLIST_PAGE_SIZE
    });
    if (res.failure) return res.failure;

    var data = res.data;
    if (!data || typeof data !== "object" || (!data.title && !Array.isArray(data.list))) {
        return Response.error("Playlist not found on JioSaavn", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var rawList = Array.isArray(data.list) ? data.list : [];
    var tracks = [];
    for (var i = 0; i < rawList.length; i++) {
        var tc = parseTrackCard(rawList[i]);
        if (tc) tracks.push(tc);
    }
    tracks = dedupeCards(tracks, 500);

    var totalCount = parseIntSafe(data.list_count);
    var hasMore = rawList.length >= PLAYLIST_PAGE_SIZE && (totalCount === 0 || page * PLAYLIST_PAGE_SIZE < totalCount);
    var nextToken = hasMore ? String(page + 1) : null;
    if (nextToken === next) nextToken = null;

    if (next) {
        return Response.success({
            tracks: tracks,
            next: nextToken
        });
    }

    var title = cleanText(data.title || "");
    if (!title) {
        return Response.error("Playlist has no title", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var moreInfo = (data.more_info && typeof data.more_info === "object") ? data.more_info : {};
    var artworkUrl = upgradeArtworkUrl(data.image || "");
    var webUrl = safeHttpsUrl(data.perma_url || "");
    var description = cleanMultilineText(data.header_desc || "");
    if (description.length > 5000) description = description.substring(0, 5000);

    var info = { title: title };
    var creator = normalizeArtistName(moreInfo.firstname || "");
    if (creator && isValidArtistName(creator)) {
        info.artist = creator;
    }
    if (artworkUrl) info.artworkUrl = artworkUrl;
    if (webUrl) info.webUrl = webUrl;
    if (totalCount > 0) info.trackCount = totalCount;
    if (description) info.description = description;

    var lang = formatLanguageLabel(data.language || moreInfo.language);
    if (lang && isSafeSubtitle(lang, info.artist, title)) {
        info.subtitle = lang;
    }

    return Response.success({
        info: info,
        tracks: tracks,
        next: nextToken
    });
}
