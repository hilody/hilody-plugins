load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) return Response.error("Missing Machu Team track ID", { kind: ERROR_KIND.UNAVAILABLE });

    var audioUrl = /\.(?:mp3|m4a|aac|ogg|opus)(?:[?#]|$)/i.test(id) ? absoluteUrl(id) : "";
    if (!audioUrl) {
        var res = fetch(MT_BASE + "/" + extractSlug(id), {
            headers: { "User-Agent": MT_UA, "Referer": MT_BASE + "/" },
            timeout: 15000
        });
        if (!res.ok) return Response.error("Machu Team HTTP " + res.status, { kind: ERROR_KIND.SERVER });
        audioUrl = extractSingleAudio(res.text());
    }
    if (!audioUrl) return Response.error("Audio URL not found", { kind: ERROR_KIND.UNAVAILABLE });

    var mime = /\.m4a(?:[?#]|$)/i.test(audioUrl) ? "audio/mp4" : "audio/mpeg";
    return Response.success({
        url: audioUrl,
        mimeType: mime,
        bitrate: 128,
        headers: {
            "User-Agent": MT_UA,
            "Referer": MT_BASE + "/"
        }
    });
}
