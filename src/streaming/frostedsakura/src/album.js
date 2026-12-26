load("common.js");

var MAX_DEPTH = 3;
// The app stops a script at its 11th request.
var MAX_LISTS = 10;

function walkFolder(path, artistName, albumTitle, albumId, depth, out, walk) {
    if (walk.lists >= MAX_LISTS) return;
    walk.lists++;
    var res = fsApi("list", { path: path, page: 1, per_page: 0, refresh: false });
    if (!res.ok) {
        walk.failed = res;
        return;
    }
    var content = Array.isArray(res.data.content) ? res.data.content : [];
    var dirs = [];
    for (var i = 0; i < content.length; i++) {
        var c = content[i];
        if (!c || !c.name) continue;
        if (c.is_dir) {
            dirs.push(c.name);
            continue;
        }
        // OpenList types: 3 = audio, 2 = video
        if (c.type !== 3 && c.type !== 2) continue;
        var filePath = path.replace(/\/$/, "") + "/" + c.name;
        out.push({
            kind: "track",
            id: filePath,
            title: trimText(c.name).replace(AUDIO_EXT, ""),
            artist: artistName,
            album: albumTitle,
            albums: [{ id: albumId, title: albumTitle }],
            webUrl: encodePathUrl(filePath)
        });
    }
    if (depth >= MAX_DEPTH) return;
    for (var j = 0; j < dirs.length && out.length < 200; j++) {
        walkFolder(path.replace(/\/$/, "") + "/" + dirs[j], artistName, albumTitle, albumId, depth + 1, out, walk);
    }
}

function execute(input) {
    input = input || {};
    var path = String(input.id || "");
    if (!path || path.indexOf("/") !== 0) {
        return Response.error("Invalid Frostedsakura folder path", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var parts = path.split("/").filter(function (p) { return p.length > 0; });
    var albumTitle = parts.length > 0 ? parts[parts.length - 1] : "Archive";
    var artistName = parts.length > 1 ? parts[parts.length - 2] : "VTuber Archive";

    var tracks = [];
    var walk = { lists: 0, failed: null };
    walkFolder(path, artistName, albumTitle, path, 0, tracks, walk);
    // Nothing found and a listing failed: that is an error, not an empty album.
    if (!tracks.length && walk.failed) {
        return Response.error(walk.failed.error, { kind: walk.failed.kind });
    }

    return Response.success({
        id: path,
        title: albumTitle,
        artist: artistName,
        webUrl: encodePathUrl(path),
        tracks: tracks
    });
}
