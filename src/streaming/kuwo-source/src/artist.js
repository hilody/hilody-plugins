load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || input.artistId || "");
    if (!id) {
        return Response.error("Missing artist ID or name", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "art2:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // An ID asks for that artist's own songs; anything else (a name) is a text search.
    var byId = /^\d+$/.test(id);
    var searchUrl = "https://search.kuwo.cn/r.s?" +
        (byId ? "stype=artist2music&artistid=" + id : "client=kt&all=" + encodeURIComponent(id) + "&ft=music") +
        "&pn=0&rn=25&vipver=1&encoding=utf8&rformat=json&mobi=1";

    var resWrap = kuwoGet(searchUrl);
    if (resWrap.failure) return resWrap.failure;

    var json = null;
    try {
        json = resWrap.res.json();
    } catch (e) {
        return Response.error("Invalid Kuwo artist response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var list = json && (byId ? json.musiclist : json.abslist);
    var abslist = Array.isArray(list) ? list : [];
    var songs = [];
    var artistName = (byId && json && decodeHtml(json.artist)) || id;
    var artworkUrl = "";

    for (var i = 0; i < abslist.length; i++) {
        var card = parseTrackCard(abslist[i]);
        if (card) {
            songs.push(card);
            if (!artworkUrl && card.artworkUrl) {
                artworkUrl = card.artworkUrl;
            }
            if (!byId && abslist[i].ARTIST && artistName === id) {
                artistName = card.artist || id;
            }
        }
    }

    var sections = [];
    if (songs.length > 0) {
        sections.push({
            title: "Top Tracks",
            layout: "list",
            items: songs
        });
    }

    var result = {
        info: {
            title: artistName,
            artworkUrl: artworkUrl,
            description: "",
            webUrl: "https://www.kuwo.cn/singer_detail/" + id
        },
        sections: sections
    };

    cacheSet(cacheKey, result, 180000);
    return Response.success(result);
}
