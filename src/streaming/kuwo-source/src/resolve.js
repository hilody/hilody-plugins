load("common.js");

function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    if (!url) {
        return Response.error("Missing URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var id = extractKuwoId(url);
    if (!id) {
        return Response.error("Could not find ID in Kuwo URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Playlist
    if (url.indexOf("/playlist_detail/") !== -1) {
        return Response.success({
            kind: "playlist",
            id: id,
            title: "Playlist #" + id,
            artworkUrl: "",
            webUrl: "https://www.kuwo.cn/playlist_detail/" + id
        });
    }

    // Album
    if (url.indexOf("/album_detail/") !== -1) {
        return Response.success({
            kind: "album",
            id: id,
            title: "Album #" + id,
            artworkUrl: "",
            webUrl: "https://www.kuwo.cn/album_detail/" + id
        });
    }

    // Artist
    if (url.indexOf("/singer_detail/") !== -1) {
        return Response.success({
            kind: "artist",
            id: id,
            title: "Artist #" + id,
            artworkUrl: "",
            webUrl: "https://www.kuwo.cn/singer_detail/" + id
        });
    }

    // Default: Track
    return Response.success({
        kind: "track",
        id: id,
        title: "Kuwo Track #" + id,
        artists: [],
        artworkUrl: "",
        webUrl: "https://www.kuwo.cn/play_detail/" + id
    });
}
