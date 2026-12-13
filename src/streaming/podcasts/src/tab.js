load("common.js");

function execute(input) {
    input = input || {};
    var key = trimText(input.input || "top");
    var country = getCountry();
    var url = key === "top"
        ? (ITUNES_BASE + "/" + country + "/rss/toppodcasts/limit=25/json")
        : (ITUNES_BASE + "/" + country + "/rss/toppodcasts/limit=25/genre=" + encodeURIComponent(key) + "/json");

    var res = fetchItunesJson(url);
    if (!res.ok) {
        return Response.error(res.error, { kind: res.kind });
    }

    var entries = res.json && res.json.feed && res.json.feed.entry ? res.json.feed.entry : [];
    if (!Array.isArray(entries)) entries = entries ? [entries] : [];
    var items = [];
    for (var i = 0; i < entries.length; i++) {
        var card = parseRssChartEntry(entries[i]);
        if (card) items.push(card);
    }

    return Response.success({
        sections: items.length > 0 ? [{ title: key === "top" ? "Top Podcasts" : getGenreTitle(key), layout: "list", items: items }] : [],
        next: null
    });
}
