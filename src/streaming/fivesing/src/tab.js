load("common.js");

var TAB_TITLES = {
    "/yc/list?t=1&l=&s=": "Recommended Originals",
    "/yc/list?t=-1&l=&s=": "Latest Originals",
    "/fc/list?t=1&l=&s=": "Recommended Covers",
    "/fc/list?t=-1&l=&s=": "Latest Covers"
};

function execute(input) {
    input = input || {};
    var path = trimText(input.input || "/yc/list?t=1&l=&s=");
    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;

    var url = FIVESING_BASE + path + (path.indexOf("?") < 0 ? "?" : "&") + "p=" + page;
    var res = fetch(url, { headers: { "User-Agent": FIVESING_UA }, timeout: 15000 });
    if (!res.ok) {
        return Response.error("5sing HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var parsed = parseListHtml(res.text());
    return Response.success({
        sections: parsed.items.length > 0 ? [{ title: TAB_TITLES[path] || "5sing", layout: "list", items: parsed.items }] : [],
        next: parsed.hasNext ? String(page + 1) : null
    });
}
