load("common.js");

function execute(input) {
    input = input || {};
    var slug = extractBookSlug(input.url || "");
    if (!slug) {
        return Response.error("Zing Audio book slug not found in URL", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var res = zaRequest(bookUrlFromSlug(slug));
    if (!res.ok) return Response.error("Zing Audio HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    var html = String(res.text() || "");
    var titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    var title = titleMatch ? cleanHtml(titleMatch[1]) : slug;
    var authorMatch = html.match(/<a[^>]+itemprop=["']author["'][^>]*>([\s\S]*?)<\/a>/i);
    var ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    var art = ogImg ? absoluteUrl(ogImg[1]) : "";
    var card = {
        kind: "album",
        id: slug,
        title: title,
        artist: sanitizeArtist(authorMatch ? authorMatch[1] : ""),
        webUrl: bookUrlFromSlug(slug)
    };
    if (art && isAllowedArtwork(art)) card.artworkUrl = art;
    return Response.success(card);
}
