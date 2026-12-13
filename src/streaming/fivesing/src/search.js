load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success({ sections: [], next: null });
    }

    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;

    var res = fetch(FIVESING_SEARCH, {
        headers: { "User-Agent": FIVESING_UA },
        queries: {
            keyword: query,
            sort: "1",
            page: String(page),
            filter: "0",
            type: "0"
        },
        timeout: 15000
    });
    if (!res.ok) {
        return Response.error("5sing search failed (HTTP " + res.status + ")", { kind: ERROR_KIND.SERVER });
    }

    var json = safeJsonParse(res.text());
    var list = json && Array.isArray(json.list) ? json.list : [];
    var items = [];
    for (var i = 0; i < list.length; i++) {
        var card = parseSearchSong(list[i]);
        if (card) items.push(card);
    }

    var info = json && json.pageInfo ? json.pageInfo : {};
    var cur = parseInt(info.cur || page, 10);
    var total = parseInt(info.totalPages || cur, 10);

    return Response.success({
        sections: items.length > 0 ? [{ title: "Tracks", layout: "list", items: items }] : [],
        next: cur < total ? String(cur + 1) : null
    });
}
