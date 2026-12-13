load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success({ sections: [], next: null });
    }
    var filter = trimText(input.filter || "all");
    var country = getCountry();
    var sections = [];

    if (filter === "all" || filter === "shows") {
        var showUrl = ITUNES_BASE + "/search?media=podcast&entity=podcast&country=" + encodeURIComponent(country) + "&limit=15&term=" + encodeURIComponent(query);
        var showRes = fetchItunesJson(showUrl);
        if (showRes.ok && Array.isArray(showRes.json.results)) {
            var shows = [];
            for (var i = 0; i < showRes.json.results.length; i++) {
                var sc = parsePodcastShowResult(showRes.json.results[i]);
                if (sc) shows.push(sc);
            }
            if (shows.length > 0) {
                sections.push({ title: "Shows", layout: "shelf", items: shows });
            }
        }
    }

    if (filter === "all" || filter === "episodes") {
        var epUrl = ITUNES_BASE + "/search?media=podcast&entity=podcastEpisode&country=" + encodeURIComponent(country) + "&limit=20&term=" + encodeURIComponent(query);
        var epRes = fetchItunesJson(epUrl);
        if (epRes.ok && Array.isArray(epRes.json.results)) {
            var eps = [];
            for (var j = 0; j < epRes.json.results.length; j++) {
                var ec = parseEpisodeResult(epRes.json.results[j]);
                if (ec) eps.push(ec);
            }
            if (eps.length > 0) {
                sections.push({ title: "Episodes", layout: "list", items: eps });
            }
        }
    }

    return Response.success({
        filters: [
            { id: "all", label: "All", active: filter === "all" },
            { id: "shows", label: "Shows", active: filter === "shows" },
            { id: "episodes", label: "Episodes", active: filter === "episodes" }
        ],
        sections: sections,
        next: null
    });
}
