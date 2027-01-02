load("common.js");

function execute(input) {
    input = input || {};
    var id = extractWorkId(input.id || "");
    if (!id) {
        return Response.error("Invalid ASMR.one work ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var workRes = apiGet("/api/work/" + encodeURIComponent(id) + "?v=2");
    if (!workRes.ok) return Response.error(workRes.error, { kind: workRes.kind });
    var w = workRes.json;

    var treeRes = apiGet("/api/tracks/" + encodeURIComponent(id) + "?v=1");
    if (!treeRes.ok || !Array.isArray(treeRes.json)) {
        return Response.error(treeRes.error || "Failed to load work tracks", { kind: treeRes.kind || ERROR_KIND.SERVER });
    }

    var workMeta = {
        id: String(w.id || id),
        title: trimText(w.title || ("RJ" + id)),
        artist: workArtist(w),
        artists: workArtists(w),
        artworkUrl: ASMR_API + "/api/cover/" + (w.id || id) + ".jpg?type=main",
        webUrl: ASMR_BASE + "/work/" + (w.source_id || ("RJ" + id))
    };

    var tracks = [];
    walkAudioTracks(treeRes.json, "", workMeta, tracks);

    return Response.success({
        info: {
            title: workMeta.title,
            artist: workMeta.artist,
            artists: workMeta.artists,
            artworkUrl: workMeta.artworkUrl,
            webUrl: workMeta.webUrl
        },
        tracks: tracks
    });
}
