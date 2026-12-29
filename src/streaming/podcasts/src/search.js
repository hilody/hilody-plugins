load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success({ sections: [], items: [], next: null });
    }
    var filter = trimText(input.filter || "all");
    var country = getCountry();
    var sections = [];
    var failed = null;

    if (filter === "all" || filter === "shows") {
        var showUrl = ITUNES_BASE + "/search?media=podcast&entity=podcast&country=" + encodeURIComponent(country) + "&limit=15&term=" + encodeURIComponent(query);
        var showRes = fetchItunesJson(showUrl);
        if (!showRes.ok) failed = showRes;
        if (showRes.ok && Array.isArray(showRes.json.results)) {
            var shows = [];
            for (var i = 0; i < showRes.json.results.length; i++) {
                var sc = parsePodcastShowResult(showRes.json.results[i]);
                if (sc) shows.push(sc);
            }
            if (shows.length > 0) {
                var showsSection = { title: "Shows", layout: "shelf", items: shows };
                if (filter === "all") showsSection.more = { filter: "shows" };
                sections.push(showsSection);
            }
        }
    }

    if (filter === "all" || filter === "episodes") {
        var epUrl = ITUNES_BASE + "/search?media=podcast&entity=podcastEpisode&country=" + encodeURIComponent(country) + "&limit=20&term=" + encodeURIComponent(query);
        var epRes = fetchItunesJson(epUrl);
        if (!epRes.ok) failed = epRes;
        if (epRes.ok && Array.isArray(epRes.json.results)) {
            var eps = [];
            for (var j = 0; j < epRes.json.results.length; j++) {
                var ec = parseEpisodeResult(epRes.json.results[j]);
                if (ec) eps.push(ec);
            }
            if (eps.length > 0) {
                var episodesSection = { title: "Episodes", layout: "list", items: eps };
                if (filter === "all") episodesSection.more = { filter: "episodes" };
                sections.push(episodesSection);
            }
        }
    }

    // An empty page would read as "no results" when Apple did not answer.
    if (failed && sections.length === 0) return Response.error(failed.error, { kind: failed.kind });

    return Response.success({
        filters: [{ title: "Shows", input: "shows", kind: "album" }, { title: "Episodes", input: "episodes", kind: "track" }],
        sections: sections,
        items: [],
        next: null
    });
}
