load("common.js");

function execute(input) {
    input = input || {};
    var genreId = trimText(input.input || "");
    if (genreId) {
        var country = getCountry();
        var url = ITUNES_BASE + "/" + country + "/rss/toppodcasts/limit=25/genre=" + encodeURIComponent(genreId) + "/json";
        var res = fetchItunesJson(url);
        if (!res.ok) return Response.error(res.error, { kind: res.kind });

        var entries = res.json && res.json.feed && res.json.feed.entry ? res.json.feed.entry : [];
        if (!Array.isArray(entries)) entries = entries ? [entries] : [];
        var items = [];
        for (var i = 0; i < entries.length; i++) {
            var card = parseRssChartEntry(entries[i]);
            if (card) items.push(card);
        }
        return Response.success({
            sections: items.length > 0 ? [{ title: getGenreTitle(genreId), layout: "list", items: items }] : [],
            next: null
        });
    }

    var out = [];
    for (var g = 0; g < PODCAST_GENRES.length; g++) {
        out.push({
            title: PODCAST_GENRES[g].title,
            group: PODCAST_GENRES[g].group,
            input: PODCAST_GENRES[g].id,
            script: "genre.js"
        });
    }
    return Response.success(out);
}
