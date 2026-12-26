load("common.js");

function execute(input) {
    input = input || {};
    var id = extractEncodeId(input.id || "");
    if (!id) {
        return Response.error("Thiếu mã danh sách phát (id)", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "pl2:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var res = zingGet("/page/get/playlist", { id: id });
    if (res.failure) {
        return res.failure;
    }

    var pl = res.data;
    var title = trimText(pl.title || "") || "Danh sách phát";
    var artist = trimText(pl.artistsNames || "");
    var knownArtist = artist && artist.toLowerCase() !== "zingmp3" ? artist : "";
    var artworkUrl = upgradeArtworkUrl(pl.thumbnailM || pl.thumbnail || "");
    var description = trimText(pl.description || pl.sortDescription || "");
    var webUrl = pl.link ? ("https://zingmp3.vn" + pl.link) : ("https://zingmp3.vn/album/" + id + ".html");

    var tracks = [];
    var songItems = pl.song && Array.isArray(pl.song.items) ? pl.song.items : [];
    for (var i = 0; i < songItems.length; i++) {
        var card = parseTrackCard(songItems[i]);
        if (card) tracks.push(card);
    }

    var result = {
        info: {
            title: title,
            artworkUrl: artworkUrl,
            description: description,
            webUrl: webUrl,
            artists: knownArtist ? zingArtists(pl.artists, knownArtist) : []
        },
        tracks: tracks,
        next: null,
        sections: []
    };
    if (knownArtist) result.info.subtitle = knownArtist;

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
