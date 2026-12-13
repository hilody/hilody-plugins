load("common.js");

function execute(input) {
    input = input || {};
    var slug = extractBookSlug(input.id || "");
    if (!slug) {
        return Response.error("Invalid Zing Audio book ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var res = zaRequest(listenPageUrl(slug));
    if (!res.ok) {
        return Response.error("Zing Audio HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var html = String(res.text() || "");
    var cfg = parseAudioPageConfig(html);
    if (!cfg || !cfg.totalParts) {
        return Response.error("Không tìm thấy danh sách tập audio", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title>([\s\S]*?)<\/title>/i);
    var title = titleMatch ? cleanHtml(titleMatch[1]).replace(/\s*[-|].*Zing Audio.*$/i, "") : slug;
    var authorRef = extractAuthorRef(html);
    var authorMatch = html.match(/<a[^>]+itemprop=["']author["'][^>]*>([\s\S]*?)<\/a>/i);
    var artist = authorRef ? authorRef.title : sanitizeArtist(authorMatch ? authorMatch[1] : "");
    var ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    var art = ogImg ? absoluteUrl(ogImg[1]) : "";

    var maxPart = cfg.isVip ? cfg.totalParts : (cfg.freeParts > 0 ? Math.min(cfg.totalParts, cfg.freeParts) : cfg.totalParts);
    var albumRef = { id: slug, title: title };
    var tracks = [];
    for (var p = 1; p <= maxPart; p++) {
        var tr = {
            kind: "track",
            id: slug + "#" + p,
            title: "Phần " + p,
            artist: artist,
            album: title,
            albums: [albumRef],
            webUrl: bookUrlFromSlug(slug)
        };
        if (authorRef) tr.artists = [authorRef];
        if (art && isAllowedArtwork(art)) tr.artworkUrl = art;
        tracks.push(tr);
    }

    var out = {
        id: slug,
        title: title,
        artist: artist,
        webUrl: bookUrlFromSlug(slug),
        tracks: tracks
    };
    if (authorRef) out.artists = [authorRef];
    if (art && isAllowedArtwork(art)) out.artworkUrl = art;
    return Response.success(out);
}
