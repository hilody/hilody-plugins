load("common.js");

function execute(input) {
    var url = trimText(input && input.url);
    var parsedUrl = parseKoemimiUrl(url);
    if (!parsedUrl) {
        return Response.error("Unsupported Koemimi URL", { kind: ERROR_KIND.UNSUPPORTED });
    }

    if (parsedUrl.type === "clip") {
        var clipRes = fetchHtml("/en/c/" + encodeURIComponent(parsedUrl.id));
        if (!clipRes.ok) {
            return Response.error(clipRes.error, { kind: clipRes.kind, retryAfterSec: clipRes.retryAfterSec });
        }
        var clip = parseClipPage(clipRes.html, parsedUrl.id);
        if (!clip.trackCard) {
            return Response.error("Koemimi clip not found", { kind: ERROR_KIND.UNAVAILABLE });
        }
        return Response.success(clip.trackCard);
    }

    var userRes = fetchHtml("/en/u/" + encodeURIComponent(parsedUrl.id));
    if (!userRes.ok) {
        return Response.error(userRes.error, { kind: userRes.kind, retryAfterSec: userRes.retryAfterSec });
    }
    var user = parseUserPage(userRes.html, parsedUrl.id, true);
    if (!user.found) {
        return Response.error("Koemimi creator not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var artistCard = {
        kind: "artist",
        id: makeUserId(parsedUrl.id),
        title: user.info.title,
        webUrl: user.info.webUrl
    };
    if (user.info.subtitle) artistCard.subtitle = user.info.subtitle;
    if (user.info.artworkUrl) artistCard.artworkUrl = user.info.artworkUrl;

    return Response.success(artistCard);
}
