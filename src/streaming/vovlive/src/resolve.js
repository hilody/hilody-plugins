load("common.js");

function execute(input) {
    input = input || {};
    var rawUrl = trimText(input.url || "");
    var m = rawUrl.match(/^https?:\/\/(?:www\.)?vovlive\.vn\/[a-zA-Z0-9_-]+-([pf])(\d+)\.html(?:[?#].*)?$/i);
    if (!m) {
        return Response.error("Liên kết không phải chương trình hoặc tập âm thanh VOV Live hợp lệ", { kind: ERROR_KIND.UNSUPPORTED });
    }

    var kindFlag = m[1].toLowerCase();
    var numId = m[2];

    if (kindFlag === "p") {
        var pRes = vovGet(VOV_BASE + "/a-p" + numId + ".html");
        if (pRes.status === 404) {
            return Response.error("Không tìm thấy chương trình VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
        }
        if (pRes.status === 429) {
            return Response.error("VOV Live giới hạn tần suất (HTTP 429)", { kind: ERROR_KIND.RATE_LIMITED });
        }
        if (!pRes.ok) {
            return Response.error("VOV Live HTTP " + pRes.status, { kind: ERROR_KIND.SERVER });
        }

        var albumHeader = parseAlbumHeaderHtml(pRes.text(), numId);
        if (!albumHeader.title) {
            return Response.error("Không đọc được thông tin chương trình VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
        }

        var albumCard = {
            kind: "album",
            id: "p" + numId,
            title: albumHeader.title,
            artist: albumHeader.artist,
            webUrl: albumHeader.webUrl
        };
        if (albumHeader.artworkUrl) albumCard.artworkUrl = albumHeader.artworkUrl;
        return Response.success(albumCard);
    }

    var fRes = vovGet(VOV_BASE + "/a-f" + numId + ".html");
    if (fRes.status === 404) {
        return Response.error("Không tìm thấy tập âm thanh VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (fRes.status === 429) {
        return Response.error("VOV Live giới hạn tần suất (HTTP 429)", { kind: ERROR_KIND.RATE_LIMITED });
    }
    if (!fRes.ok) {
        return Response.error("VOV Live HTTP " + fRes.status, { kind: ERROR_KIND.SERVER });
    }

    var fileHeader = parseFileHeaderHtml(fRes.text(), numId);
    if (!fileHeader.title || !fileHeader.audioUrl) {
        return Response.error("Không tìm thấy nội dung âm thanh hợp lệ trên VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (/\.m3u8(?:$|\?)/i.test(fileHeader.audioUrl)) {
        return Response.error("Không hỗ trợ luồng phát trực tiếp (HLS/live)", { kind: ERROR_KIND.UNSUPPORTED });
    }

    var trackCard = {
        kind: "track",
        id: "f" + numId,
        title: fileHeader.title,
        artist: fileHeader.artist,
        webUrl: fileHeader.webUrl
    };
    if (fileHeader.albumId && fileHeader.albumTitle) {
        trackCard.album = fileHeader.albumTitle;
        trackCard.albums = [{ id: "p" + fileHeader.albumId, title: fileHeader.albumTitle }];
    }
    if (fileHeader.artworkUrl) trackCard.artworkUrl = fileHeader.artworkUrl;
    return Response.success(trackCard);
}
