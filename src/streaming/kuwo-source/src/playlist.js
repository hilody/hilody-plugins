load("common.js");

function execute(input) {
    input = input || {};
    var idParam = (typeof input === "string") ? input : (input.id || input.pid || "");
    var id = extractKuwoId(idParam);

    if (!id) {
        return Response.error("Missing Kuwo Music playlist ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "pl2:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var url = "https://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=" + id + "&pn=0&rn=50&encode=utf-8&keyset=pl2012&identity=kuwo";
    var resWrap = kuwoGet(url);
    if (resWrap.failure) return resWrap.failure;

    var json = null;
    try {
        json = resWrap.res.json();
    } catch (e) {
        return Response.error("Invalid Kuwo playlist response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var title = trimText(json.title || "Playlist");
    var artist = trimText(json.uname || "Kuwo Music");
    var artworkUrl = upgradeArtworkUrl(json.pic || "");
    var rawList = Array.isArray(json.musiclist) ? json.musiclist : [];
    var items = [];

    for (var i = 0; i < rawList.length; i++) {
        var m = rawList[i];
        if (!m) continue;
        var mId = String(m.id || "").replace(/^MUSIC_/, "").trim();
        if (!mId) continue;
        var mArtists = kuwoArtists(m.artist || artist, m.artist ? m.artistid : "", m.artist ? m.allartistid : "");
        var mArtist = artistLine(mArtists);
        var mAlbum = decodeHtml(m.album || "");
        var mDur = (parseInt(m.duration || "0", 10) || 0) * 1000;
        var trackCard = {
            kind: "track",
            id: mId,
            title: decodeHtml(m.name || ""),
            artists: mArtists,
            artworkUrl: upgradeArtworkUrl(m.pic || "") || artworkUrl,
            webUrl: "https://www.kuwo.cn/play_detail/" + mId
        };
        if (mArtist) trackCard.artist = mArtist;
        if (mAlbum) {
            trackCard.album = { title: mAlbum };
            if (m.albumid) trackCard.album.id = String(m.albumid);
        }
        if (mDur > 0) trackCard.durationMs = mDur;
        items.push(trackCard);
    }

    var result = {
        info: {
            title: title,
            artist: artist,
            artworkUrl: artworkUrl
        },
        tracks: items,
        next: null
    };

    cacheSet(cacheKey, result, 300000);
    return Response.success(result);
}
