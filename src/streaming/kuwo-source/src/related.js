load("common.js");

function execute(input) {
    input = input || {};
    var idParam = (typeof input === "string") ? input : (input.id || input.rid || "");
    var id = extractKuwoId(idParam);

    if (!id) {
        return Response.error("Missing Kuwo Music track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "rel3:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // The song record by ID names its artist; a text search for the number finds nothing.
    var info = kuwoJson("https://musicpay.kuwo.cn/music.pay?op=query&action=play&ids=" + encodeURIComponent(id));
    if (info.failure) return info.failure;
    var song = Array.isArray(info.json.songs) ? info.json.songs[0] : null;
    if (!song) {
        return Response.error("Kuwo Music has no song " + id, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var items = [];
    var artistId = String(song.artistid || "");
    if (/^[1-9]\d*$/.test(artistId)) {
        var got = kuwoJson("https://search.kuwo.cn/r.s?stype=artist2music&artistid=" + artistId +
            "&pn=0&rn=15&vipver=1&encoding=utf8&rformat=json&mobi=1");
        if (got.failure) return got.failure;
        var list = Array.isArray(got.json.musiclist) ? got.json.musiclist : [];
        for (var i = 0; i < list.length; i++) {
            var card = parseTrackCard(list[i]);
            if (card && card.id !== id) items.push(card);
        }
    }

    var result = {
        items: items,
        next: null
    };

    cacheSet(cacheKey, result, 180000);
    return Response.success(result);
}
