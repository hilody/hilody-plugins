load("common.js");

function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    var handle = extractSongHandle(url);
    if (!handle) {
        return Response.error("5sing song ID not found in URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var pageUrl = FIVESING_BASE + "/" + handle.replace("$", "/") + ".html";
    var res = fetch(pageUrl, { headers: { "User-Agent": FIVESING_UA }, timeout: 15000 });
    if (!res.ok) {
        return Response.error("Failed to load 5sing track page (HTTP " + res.status + ")", { kind: ERROR_KIND.SERVER });
    }

    var html = String(res.text() || "");
    var titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    var rawTitle = titleMatch ? cleanHtml(titleMatch[1]).replace(/\s*[-_]\s*5SING.*$/i, "") : handle;
    var parts = rawTitle.split(/\s*-\s*/);
    var title = parts[0] || rawTitle;
    var artist = sanitizeArtist(parts.length > 1 ? parts[1] : "");

    return Response.success({
        kind: "track",
        id: handle,
        title: title,
        artist: artist,
        webUrl: pageUrl
    });
}
