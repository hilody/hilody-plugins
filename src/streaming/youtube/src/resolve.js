load("common.js");

function linkFailure(status) {
    var kind = status === 429 || status >= 500 ? ERROR_KIND.NETWORK : ERROR_KIND.UNAVAILABLE;
    return Response.error("YouTube link could not be opened (" + status + ")", { kind: kind });
}

function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    if (!url) {
        return Response.error("Missing URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Check video
    var videoId = extractVideoId(url);
    if (videoId) {
        var oembedUrl = "https://www.youtube.com/oembed?url=" + encodeURIComponent(YT_BASE + "/watch?v=" + videoId) + "&format=json";
        var oembedRsp = fetch(oembedUrl, { headers: buildPreferredHeaders() });
        // 401 and 403 (embedding off) still give a playable card; the rest is a failure.
        if (!oembedRsp.ok && oembedRsp.status !== 401 && oembedRsp.status !== 403) {
            return linkFailure(oembedRsp.status);
        }
        var oembedJson = safeJsonParse(oembedRsp.text()) || {};
        var author = trimText(oembedJson.author_name || "");
        if (SOURCE_ONLY_PART.test(author)) author = "";
        var videoCard = {
            kind: "track",
            id: videoId,
            title: oembedJson.title || "YouTube Video",
            artists: author ? [{ id: "", title: author }] : [],
            artworkUrl: sanitizeArtworkUrl(oembedJson.thumbnail_url, videoId),
            webUrl: YT_BASE + "/watch?v=" + videoId
        };
        if (author) videoCard.artist = author;
        return Response.success(videoCard);
    }

    // Check playlist
    var playlistId = extractPlaylistId(url);
    if (playlistId) {
        var playlistUrl = YT_BASE + "/playlist?list=" + encodeURIComponent(playlistId) + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
        var plRsp = fetch(playlistUrl, { headers: buildPreferredHeaders() });
        if (!plRsp.ok) return linkFailure(plRsp.status);
        var plData = extractInitialDataFromHtml(plRsp.text());
        var mf = plData && plData.microformat && plData.microformat.microformatDataRenderer ? plData.microformat.microformatDataRenderer : null;
        var title = stripKindPrefix((mf && mf.title) || "YouTube Playlist");
        var thumbnails = mf && mf.thumbnail && mf.thumbnail.thumbnails ? mf.thumbnail.thumbnails : null;
        var owner = detailOwner(plData);
        var plRes = {
            kind: "playlist",
            id: playlistId,
            title: title,
            artworkUrl: chooseArtworkUrl(thumbnails, playlistId),
            webUrl: YT_BASE + "/playlist?list=" + playlistId
        };
        if (owner) plRes.artist = owner;
        return Response.success(plRes);
    }

    // Check channel / user
    var channelId = extractChannelId(url);
    if (channelId) {
        return Response.success({
            kind: "artist",
            id: channelId,
            title: channelId,
            artworkUrl: "",
            webUrl: YT_BASE + (/^UC/.test(channelId) ? ("/channel/" + channelId) : ("/@" + channelId.replace(/^@/, "")))
        });
    }

    return Response.error("Unrecognized YouTube URL", { kind: ERROR_KIND.INVALID_RESPONSE });
}
