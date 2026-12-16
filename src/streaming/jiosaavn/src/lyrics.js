load("common.js");

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var rawId = stripIdPrefix(input.id || "", "song");
    if (!rawId) {
        return Response.error("Invalid JioSaavn track ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var lyrRes = jioGet("lyrics.getLyrics", { lyrics_id: rawId });
    if (lyrRes.failure) return lyrRes.failure;

    var data = lyrRes.data;
    if (!data || typeof data !== "object" || data.status === "failure" || typeof data.lyrics !== "string") {
        return Response.success(null);
    }

    var cleaned = cleanMultilineText(data.lyrics);
    if (!cleaned) {
        return Response.success(null);
    }

    return Response.success({
        data: cleaned,
        type: "txt"
    });
}
