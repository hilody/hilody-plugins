load("common.js");

function execute(input) {
    input = input || {};
    var tag = trimText(input.input || "");

    if (tag) {
        var page = input.next ? parseInt(input.next, 10) : 1;
        if (!isFinite(page) || page < 1) page = 1;
        var path = "/api/search/" + encodeURIComponent("$tag:" + tag + "$") + "?order=release&sort=desc&pageSize=20&page=" + page;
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
        return Response.success({
            sections: items.length > 0 ? [{ title: tag, layout: "list", items: items }] : [],
            next: hasNext ? String(page + 1) : null
        });
    }

    var tagRes = apiGet("/api/tags/");
    if (!tagRes.ok || !Array.isArray(tagRes.json)) {
        return Response.error(tagRes.error || "Failed to load ASMR.one tags", { kind: tagRes.kind || ERROR_KIND.SERVER });
    }

    var tags = tagRes.json.slice().sort(function (a, b) {
        return Number(b.count || 0) - Number(a.count || 0);
    });
    var out = [];
    for (var j = 0; j < tags.length && out.length < 40; j++) {
        var t = tags[j];
        if (!t || !t.name) continue;
        var en = t.i18n && t.i18n["en-us"] ? trimText(t.i18n["en-us"].name) : "";
        out.push({
            title: en || trimText(t.name),
            group: "Tags",
            input: String(t.name),
            script: "genre.js"
        });
    }
    return Response.success(out);
}
