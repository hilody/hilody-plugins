load("common.js");

function execute(input) {
    input = input || {};
    var decoded = decodeTrackId(input.id || "");
    if (!decoded.hash) {
        return Response.error("Missing ASMR.one track hash", { kind: ERROR_KIND.UNAVAILABLE });
    }

    return Response.success({
        url: ASMR_API + "/api/media/stream/" + decoded.hash,
        mimeType: mimeFromTitle("." + decoded.ext),
        bitrate: 192,
        headers: {
            "Referer": "https://www.asmr.one/",
            "Origin": "https://www.asmr.one"
        }
    });
}
