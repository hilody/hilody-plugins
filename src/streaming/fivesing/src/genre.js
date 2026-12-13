load("common.js");

function execute(input) {
    input = input || {};
    var lang = trimText(input.input || "");

    if (lang) {
        var page = input.next ? parseInt(input.next, 10) : 1;
        if (!isFinite(page) || page < 1) page = 1;
        var url = FIVESING_BASE + "/yc/list?t=1&s=&l=" + encodeURIComponent(lang) + "&p=" + page;
        var res = fetch(url, { headers: { "User-Agent": FIVESING_UA }, timeout: 15000 });
        if (!res.ok) return Response.error("5sing HTTP " + res.status, { kind: ERROR_KIND.SERVER });

        var parsed = parseListHtml(res.text());
        return Response.success({
            sections: parsed.items.length > 0 ? [{ title: lang, layout: "list", items: parsed.items }] : [],
            next: parsed.hasNext ? String(page + 1) : null
        });
    }

    var out = [];
    for (var i = 0; i < FIVESING_GENRES.length; i++) {
        out.push({
            title: FIVESING_GENRES[i].title,
            group: FIVESING_GENRES[i].group,
            input: FIVESING_GENRES[i].input,
            script: "genre.js"
        });
    }
    return Response.success(out);
}
