load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success({ items: [], next: null });
    }

    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;

    var subOnly = false;
    try {
        if (typeof localConfig !== "undefined" && localConfig && localConfig.getItem("subtitle_only") === "sub") {
            subOnly = true;
        }
    } catch (e) {}

    var path = "/api/search/" + encodeURIComponent(query) + "?order=dl_count&sort=desc&pageSize=20&page=" + page + (subOnly ? "&subtitle=1" : "");
    var res = apiGet(path);
    if (!res.ok) return Response.error(res.error, { kind: res.kind });

    var works = Array.isArray(res.json.works) ? res.json.works : [];
    var items = [];
    for (var i = 0; i < works.length; i++) {
        var card = parseWorkCard(works[i]);
        if (card) items.push(card);
    }

    var p = res.json.pagination || {};
    var hasNext = Number(p.currentPage || page) * Number(p.pageSize || 20) < Number(p.totalCount || 0);

    if (!items.length) return Response.success({ items: [], next: null });
    return Response.success({
        sections: [{ title: "Works", layout: "list", items: items }],
        next: hasNext ? String(page + 1) : null
    });
}
