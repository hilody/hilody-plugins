load("common.js");

var TAB_TITLES = {
    create_date: "Latest",
    dl_count: "Popular",
    rate_average_2dp: "Top Rated",
    subtitle: "With Subtitles",
    release: "New Releases"
};

function execute(input) {
    input = input || {};
    var key = trimText(input.input || "create_date");
    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;

    var path = key === "subtitle"
        ? ("/api/works?order=create_date&sort=desc&subtitle=1&pageSize=20&page=" + page)
        : ("/api/works?order=" + encodeURIComponent(key) + "&sort=desc&pageSize=20&page=" + page);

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
        sections: items.length > 0 ? [{ title: TAB_TITLES[key] || "Works", layout: "list", items: items }] : [],
        next: hasNext ? String(page + 1) : null
    });
}
