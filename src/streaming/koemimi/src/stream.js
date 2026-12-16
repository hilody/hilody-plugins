load("common.js");

function execute(input) {
    var clipId = extractClipId(input && input.id);
    if (!clipId) {
        return Response.error("Invalid Koemimi clip ID", { kind: ERROR_KIND.UNSUPPORTED });
    }

    var res = fetchHtml("/en/c/" + encodeURIComponent(clipId));
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind, retryAfterSec: res.retryAfterSec });
    }

    var audioUrl = extractClipAudioUrl(res.html, clipId);
    if (!audioUrl) {
        return Response.error("Audio stream URL not found for clip", { kind: ERROR_KIND.UNAVAILABLE });
    }

    return Response.success({
        url: audioUrl,
        mimeType: mimeTypeFromAudioUrl(audioUrl)
    });
}
