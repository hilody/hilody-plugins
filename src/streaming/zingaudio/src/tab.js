load("common.js");

function execute(input) {
    input = input || {};
    var path = trimText(input.input || "/moi-cap-nhat.html");
    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;

    var base = ZA_BASE + (path.indexOf("/") === 0 ? path : "/" + path);
    var url = page > 1 ? (base.replace(/\/$/, "") + "/page/" + page) : base;
    var res = zaRequest(url);
    if (!res.ok) {
        return Response.error("Zing Audio HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var parsed = parseBookCardsFromHtml(res.text());
    return Response.success({
        items: parsed.items,
        next: parsed.hasNext ? String(page + 1) : null
    });
}
