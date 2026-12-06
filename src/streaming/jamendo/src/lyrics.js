load("common.js");

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var trackId = trimText(input.id || "");
    if (!trackId || !/^\d+$/.test(trackId)) {
        return Response.error("Invalid Jamendo track ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var got = jamendoGet("tracks/", {
        id: trackId,
        include: "lyrics+musicinfo"
    });
    if (got.failure) return got.failure;

    if (!got.json || !Array.isArray(got.json.results)) {
        return Response.error("Jamendo returned unexpected response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var results = got.json.results;
    if (results.length === 0 || !results[0]) {
        return Response.error("Jamendo track not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var track = results[0];
    if (typeof track.lyrics === "string") {
        var text = track.lyrics.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
        if (text) {
            return Response.success({ data: text, type: "txt" });
        }
    }

    if (track.musicinfo && track.musicinfo.vocalinstrumental === "instrumental") {
        return Response.success({ instrumental: true });
    }

    return Response.success(null);
}
