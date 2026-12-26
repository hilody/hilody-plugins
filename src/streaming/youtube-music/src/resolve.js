load("common.js");
load("ytm.js");

// The regexp in plugin.json lets only these music.youtube.com links in.
function execute(input) {
    var url = trimText((input && input.url) || "");
    var video = url.match(/\/watch\?(?:.*&)?v=([A-Za-z0-9_-]{11})/);
    var list = url.match(/\/playlist\?(?:.*&)?list=([A-Za-z0-9_-]+)/) || url.match(/\/browse\/VL([A-Za-z0-9_-]+)/);
    var album = url.match(/\/browse\/(MPREb_[A-Za-z0-9_-]+)/);
    var artist = url.match(/\/(?:channel|browse)\/(UC[A-Za-z0-9_-]{22})/);

    if (video) {
        var queue = ytmQueue([video[1]]);
        if (queue.failure) return queue.failure;
        var track = parsePlaylistPanelVideo(queue.panels[0]);
        return track ? Response.success(track) : Response.error("Song not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var id = album ? album[1] : (artist ? artist[1] : (list ? list[1] : ""));
    if (!id) return Response.error("Unrecognized YouTube Music URL", { kind: ERROR_KIND.UNAVAILABLE });
    // A mix has no page of its own: playlist.js names it once opened.
    if (/^RD(?!CLAK5uy_)/.test(id)) {
        return Response.success({ kind: "playlist", id: id, title: "Mix", webUrl: YTM_BASE + "/playlist?list=" + id });
    }

    var wrap = ytmBrowse(list ? "VL" + id : id);
    if (wrap.failure) return wrap.failure;
    if (/^OLAK5uy_/.test(id)) {
        // An album shared as a list: its own page has the cover, year and artists.
        var row = parseResponsiveListItem(collectRenderers(wrap.json, "musicResponsiveListItemRenderer")[0], false);
        var release = row && row.albums && row.albums[0];
        if (release && !collectRenderers(wrap.json, "musicResponsiveHeaderRenderer").length) {
            return Response.success({
                kind: "album", id: release.id, title: release.title, artist: row.artist, artists: row.artists,
                artworkUrl: row.artworkUrl, webUrl: YTM_BASE + "/browse/" + release.id
            });
        }
    }
    var h = wrap.json.header || {};
    var header = artist
        ? (h.musicImmersiveHeaderRenderer || h.musicVisualHeaderRenderer)
        : collectRenderers(wrap.json, "musicResponsiveHeaderRenderer")[0];
    var title = getTextValue(header && header.title);
    if (!title) return Response.error("YouTube Music page not found", { kind: ERROR_KIND.UNAVAILABLE });
    var thumb = (header.foregroundThumbnail || header.thumbnail || {}).musicThumbnailRenderer;
    var thumbs = thumb && thumb.thumbnail && thumb.thumbnail.thumbnails;
    return Response.success({
        kind: artist ? "artist" : (album ? "album" : "playlist"),
        id: id,
        title: title,
        artworkUrl: artist ? chooseAvatarUrl(thumbs) : chooseArtworkUrl(thumbs, ""),
        webUrl: YTM_BASE + (artist ? "/channel/" : (album ? "/browse/" : "/playlist?list=")) + id
    });
}
