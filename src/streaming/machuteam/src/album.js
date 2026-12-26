load("common.js");

function execute(input) {
    input = input || {};
    var slug = extractSlug(input.id || "");
    if (!slug) return Response.error("Invalid Machu Team ID", { kind: ERROR_KIND.UNAVAILABLE });

    var pageUrl = MT_BASE + "/" + slug;
    var res = fetch(pageUrl, {
        headers: { "User-Agent": MT_UA, "Referer": MT_BASE + "/" },
        timeout: 15000
    });
    if (!res.ok) return Response.error("Machu Team HTTP " + res.status, { kind: ERROR_KIND.SERVER });

    var html = String(res.text() || "");
    var h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    var title = h1 ? cleanHtml(h1[1]) : slug;
    var ogImg = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    var art = ogImg ? absoluteUrl(ogImg[1]) : "";

    var chapters = extractChapters(html);
    var tracks = [];
    for (var i = 0; i < chapters.length; i++) {
        var ch = chapters[i] || {};
        var p = trimText(ch.audio_path || "");
        if (!p) continue;
        var audioUrl = absoluteUrl("/uploads/audio/" + p.replace(/^\/+/, ""));
        var tr = {
            kind: "track",
            // A path, not an address: the app drops a card whose id is a URL.
            id: audioUrl.replace(MT_BASE, ""),
            title: cleanHtml(ch.title || ("Phần " + (i + 1))),
            artist: "Machu Studio",
            album: title,
            albums: [{ id: slug, title: title }],
            webUrl: pageUrl
        };
        if (art && isAllowedArtwork(art)) tr.artworkUrl = art;
        tracks.push(tr);
    }

    if (tracks.length === 0) {
        var single = extractSingleAudio(html);
        if (single) {
            var tr0 = {
                kind: "track",
                id: slug,
                title: title,
                artist: "Machu Studio",
                album: title,
                webUrl: pageUrl
            };
            if (art && isAllowedArtwork(art)) tr0.artworkUrl = art;
            tracks.push(tr0);
        }
    }

    var out = {
        id: slug,
        title: title,
        artist: "Machu Studio",
        webUrl: pageUrl,
        tracks: tracks
    };
    if (art && isAllowedArtwork(art)) out.artworkUrl = art;
    return Response.success(out);
}
