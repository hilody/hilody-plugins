load("common.js");

function execute(input) {
    input = input || {};
    var idParam = (typeof input === "string") ? input : (input.id || input.albumId || "");
    var id = extractKuwoId(idParam);

    if (!/^\d+$/.test(id)) {
        return Response.error("Missing Kuwo Music album ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "alb3:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var resWrap = kuwoGet("https://search.kuwo.cn/r.s?stype=albuminfo&albumid=" + id +
        "&pn=0&rn=200&vipver=1&encoding=utf8&rformat=json&mobi=1");
    if (resWrap.failure) return resWrap.failure;

    var json = null;
    try {
        json = resWrap.res.json();
    } catch (e) {
        return Response.error("Invalid Kuwo album response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var title = decodeHtml((json && json.name) || "");
    if (!title) {
        return Response.error("Kuwo Music has no album " + id, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var list = Array.isArray(json.musiclist) ? json.musiclist : [];
    var tracks = [];
    for (var i = 0; i < list.length; i++) {
        var card = parseTrackCard(list[i]);
        if (card) tracks.push(card);
    }

    var artists = kuwoArtists(json.artist || "", json.artistid, json.allartistid);
    var artworkUrl = json.pic ? upgradeArtworkUrl("https://img1.kuwo.cn/star/albumcover/" + json.pic) : "";
    var year = /^(?:19|20)\d{2}/.exec(json.pub || "");
    var result = {
        info: {
            title: title,
            artworkUrl: artworkUrl || (tracks.length ? tracks[0].artworkUrl : ""),
            description: decodeHtml(json.info || ""),
            webUrl: "https://www.kuwo.cn/album_detail/" + id,
            artists: artists
        },
        tracks: tracks,
        next: null,
        sections: []
    };
    if (year) result.info.year = Number(year[0]);
    if (artists.length) result.info.subtitle = artistLine(artists);

    cacheSet(cacheKey, result, 180000);
    return Response.success(result);
}
