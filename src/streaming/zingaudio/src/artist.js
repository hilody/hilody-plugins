load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "").replace(/^\/+|\/+$/g, "");
    if (!id) {
        return Response.error("Missing author ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var url = ZA_BASE + "/tac-gia/" + encodeURIComponent(id);
    var res = zaRequest(url);
    if (!res.ok) {
        return Response.error("Zing Audio HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var html = String(res.text() || "");
    var h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    var name = h1 ? cleanHtml(h1[1]) : id;
    var parsed = parseBookCardsFromHtml(html);
    var artworkUrl = parsed.items.length > 0 && parsed.items[0].artworkUrl ? parsed.items[0].artworkUrl : "";

    return Response.success({
        info: {
            title: name,
            artworkUrl: artworkUrl,
            webUrl: url
        },
        sections: parsed.items.length > 0 ? [{
            title: "Truyện Audio",
            layout: "list",
            items: parsed.items
        }] : []
    });
}
