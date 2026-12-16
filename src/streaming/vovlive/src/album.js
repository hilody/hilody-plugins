load("common.js");

function buildAlbumNextToken(lastOrd, ctx) {
    var payload = {
        o: lastOrd,
        t: ctx.albumTitle || "",
        a: ctx.artist || VOV_DEFAULT_ARTIST,
        i: ctx.artworkUrl || ""
    };
    var encoded = JSON.stringify(payload);
    if (encoded.length > 4000) {
        encoded = JSON.stringify({ o: lastOrd, t: (ctx.albumTitle || "").slice(0, 200), a: ctx.artist || VOV_DEFAULT_ARTIST });
    }
    return encoded;
}

function execute(input) {
    input = input || {};
    var albumId = parseNumericId(input.id || "", "p");
    if (!albumId) {
        return Response.error("Mã chương trình VOV Live không hợp lệ", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var rawNext = trimText(input.next || "");
    if (rawNext) {
        var state = safeJsonParse(rawNext);
        var lastOrd = state && Number(state.o);
        if (!isFinite(lastOrd) || lastOrd <= 0) {
            return Response.success({ tracks: [], next: null });
        }

        var pageResp = vovPostJson("/api/mediaAlbumFilePaging", {
            AlbumId: parseInt(albumId, 10),
            LastMediaAlbumFileId: lastOrd
        });
        if (!pageResp.ok) {
            return Response.error(pageResp.error, { kind: pageResp.kind || ERROR_KIND.SERVER });
        }

        var pageCtx = {
            albumId: albumId,
            albumTitle: trimText(state.t || ""),
            artist: sanitizeArtist(state.a, "", VOV_DEFAULT_ARTIST),
            artworkUrl: normalizeArtworkUrl(state.i || "")
        };

        var tracks = [];
        var seen = {};
        var maxOrd = lastOrd;
        for (var j = 0; j < pageResp.data.length; j++) {
            var ord = Number(pageResp.data[j] && pageResp.data[j].Ord);
            if (isFinite(ord) && ord > maxOrd) maxOrd = ord;
            var tr = buildTrackCardFromApi(pageResp.data[j], pageCtx);
            if (!tr || seen[tr.id]) continue;
            seen[tr.id] = true;
            tracks.push(tr);
        }

        var nextToken = (pageResp.data.length >= 16 && maxOrd > lastOrd)
            ? buildAlbumNextToken(maxOrd, pageCtx)
            : null;
        return Response.success({ tracks: tracks, next: nextToken });
    }

    // First page: fetch album header + first page of episodes.
    var htmlRes = vovGet(VOV_BASE + "/a-p" + albumId + ".html");
    if (htmlRes.status === 404) {
        return Response.error("Không tìm thấy chương trình trên VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (htmlRes.status === 429) {
        return Response.error("VOV Live giới hạn tần suất (HTTP 429)", { kind: ERROR_KIND.RATE_LIMITED });
    }
    if (!htmlRes.ok) {
        return Response.error("VOV Live HTTP " + htmlRes.status, { kind: ERROR_KIND.SERVER });
    }

    var header = parseAlbumHeaderHtml(htmlRes.text(), albumId);
    if (!header.title) {
        return Response.error("Không đọc được thông tin chương trình VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var filesResp = vovPostJson("/api/mediaAlbumFilePaging", {
        AlbumId: parseInt(albumId, 10),
        LastMediaAlbumFileId: 0
    });
    if (!filesResp.ok) {
        return Response.error(filesResp.error, { kind: filesResp.kind || ERROR_KIND.SERVER });
    }

    var ctx = {
        albumId: albumId,
        albumTitle: header.title,
        artist: header.artist,
        artworkUrl: header.artworkUrl
    };

    var firstTracks = [];
    var firstSeen = {};
    var firstMaxOrd = 0;
    for (var i = 0; i < filesResp.data.length; i++) {
        var fOrd = Number(filesResp.data[i] && filesResp.data[i].Ord);
        if (isFinite(fOrd) && fOrd > firstMaxOrd) firstMaxOrd = fOrd;
        var card = buildTrackCardFromApi(filesResp.data[i], ctx);
        if (!card || firstSeen[card.id]) continue;
        firstSeen[card.id] = true;
        firstTracks.push(card);
    }

    if (firstTracks.length === 0) {
        return Response.error("Chương trình này chưa có tập âm thanh khả dụng", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var info = {
        title: header.title,
        artist: header.artist,
        webUrl: header.webUrl
    };
    if (header.artworkUrl) info.artworkUrl = header.artworkUrl;
    if (header.description) info.description = header.description;

    var firstNext = (filesResp.data.length >= 16 && firstMaxOrd > 0)
        ? buildAlbumNextToken(firstMaxOrd, ctx)
        : null;

    return Response.success({
        info: info,
        tracks: firstTracks,
        next: firstNext
    });
}
