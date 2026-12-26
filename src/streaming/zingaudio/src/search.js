load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success({ sections: [], items: [], next: null });
    }
    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;

    var url = page > 1
        ? (ZA_BASE + "/page/" + page + "/?s=" + encodeURIComponent(query))
        : (ZA_BASE + "/?s=" + encodeURIComponent(query));

    var res = zaRequest(url);
    if (!res.ok) {
        return Response.error("Zing Audio search HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var parsed = parseBookCardsFromHtml(res.text());
    return Response.success({
        sections: parsed.items.length > 0 ? [{ title: "Truyện Audio", layout: "list", items: parsed.items }] : [],
        items: [],
        next: parsed.hasNext ? String(page + 1) : null
    });
}
