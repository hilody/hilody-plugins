load("common.js");

function execute(input) {
    input = input || {};
    var slug = extractSlug(input.url || "");
    if (!slug) return Response.error("Machu Team slug not found in URL", { kind: ERROR_KIND.UNAVAILABLE });

    var pageUrl = MT_BASE + "/" + slug;
    var res = fetch(pageUrl, {
        headers: { "User-Agent": MT_UA, "Referer": MT_BASE + "/" },
        timeout: 15000
    });
    if (!res.ok) return Response.error("Machu Team HTTP " + res.status, { kind: ERROR_KIND.SERVER });

    var html = String(res.text() || "");
    var h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    var ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    var art = ogImg ? absoluteUrl(ogImg[1]) : "";
    var card = {
        kind: "album",
        id: slug,
        title: h1 ? cleanHtml(h1[1]) : slug,
        artist: "Machu Studio",
        webUrl: pageUrl
    };
    if (art && isAllowedArtwork(art)) card.artworkUrl = art;
    return Response.success(card);
}
