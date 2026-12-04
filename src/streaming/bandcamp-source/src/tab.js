load("common.js");

var TABS = {
    lofi: "lofi",
    synthwave: "synthwave",
    game: "game soundtrack"
};

function buildTabPage(which) {
    var url = "https://bandcamp.com/api/fuzzysearch/2/app_autocomplete?q=" + encodeURIComponent(TABS[which]);
    var wrap = bandcampGet(url);
    if (wrap.failure) return wrap;

    var json = null;
    try {
        json = wrap.res.json();
    } catch (e) {
        return { failure: Response.error("Bandcamp phản hồi không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    var results = (json && Array.isArray(json.results)) ? json.results : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < results.length; i++) {
        var item = results[i];
        if (item.type !== "a" && item.type !== "t") continue;
        var card = parseBandcampSearchItem(item);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    return { page: { items: items, next: null } };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "lofi") || "lofi";
    if (!TABS.hasOwnProperty(which)) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "tab:" + which;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built = buildTabPage(which);
    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
