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

    var parsed = parseClipPage(res.html, clipId);
    return Response.success({
        items: parsed.relatedTracks,
        next: null
    });
}
