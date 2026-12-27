load("common.js");

/**
 * Resolve a pasted TikTok URL into a Hilody track Card.
 *
 * Input:  { url: string }
 * Output: Response.success(Card)
 */
function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    if (!url) {
        return Response.error("Missing URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var resolvedUrl = isTikTokShortUrl(url) ? resolveShortUrl(url) : url;
    var info = extractVideoInfo(resolvedUrl);
    if (!info) {
        return Response.error("TikTok video ID not found in URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var found = lookupVideo(resolvedUrl, info.id);
    var card = recordToTrackCard(found.rec);
    if (!card) {
        return Response.error("Could not load TikTok video metadata", { kind: found.kind || ERROR_KIND.SERVER });
    }

    return Response.success(card);
}
