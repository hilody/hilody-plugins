load("common.js");

function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    if (!url) {
        return Response.error("Thiếu đường dẫn (url)", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Check video
    var videoId = extractVideoId(url);
    if (videoId) {
        var oembedUrl = "https://www.youtube.com/oembed?url=" + encodeURIComponent(YT_BASE + "/watch?v=" + videoId) + "&format=json";
        var oembedRsp = fetch(oembedUrl, { headers: buildPreferredHeaders() });
        var oembedJson = safeJsonParse(oembedRsp.text()) || {};
        var author = trimText(oembedJson.author_name || "");
        if (SOURCE_ONLY_PART.test(author)) author = "";
        var videoCard = {
            kind: "track",
            id: videoId,
            title: oembedJson.title || "Video YouTube",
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
        var playlistUrl = YT_BASE + "/playlist?list=" + encodeURIComponent(playlistId) + "&hl=" + YT_PREFERRED_HL + "&gl=" + YT_PREFERRED_GL;
        var plRsp = fetch(playlistUrl, { headers: buildPreferredHeaders() });
        var plData = extractInitialDataFromHtml(plRsp.text());
        var mf = plData && plData.microformat && plData.microformat.microformatDataRenderer ? plData.microformat.microformatDataRenderer : null;
        var title = stripKindPrefix((mf && mf.title) || "Danh sách phát YouTube");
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

    return Response.error("Không nhận diện được loại liên kết YouTube", { kind: ERROR_KIND.INVALID_RESPONSE });
}
