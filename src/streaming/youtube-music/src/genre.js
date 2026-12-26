load("common.js");
load("ytm.js");

// YouTube Music's own moods and genres; `input` is the category's params.
function listGenres() {
    var cached = cacheGet("genres:" + getChartRegion());
    if (cached) return Response.success(cached);
    var wrap = ytmBrowse("FEmusic_moods_and_genres");
    if (wrap.failure) return wrap.failure;

    var genres = [];
    var grids = collectRenderers(wrap.json, "gridRenderer");
    for (var g = 0; g < grids.length; g++) {
        var head = grids[g].header && grids[g].header.gridHeaderRenderer;
        var tiles = grids[g].items || [];
        for (var i = 0; i < tiles.length; i++) {
            var tile = tiles[i].musicNavigationButtonRenderer;
            var browse = tile && tile.clickCommand && tile.clickCommand.browseEndpoint;
            var title = getTextValue(tile && tile.buttonText);
            if (!title || !browse || !browse.params) continue;
            genres.push({ title: title, group: getTextValue(head && head.title) || "Genres", input: browse.params });
        }
    }
    if (!genres.length) {
        return Response.error("YouTube Music sent no genres", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    cacheSet("genres:" + getChartRegion(), genres, 24 * 60 * 60 * 1000);
    return Response.success(genres);
}

function execute(input) {
    var params = trimText((input && input.input) || "");
    if (!params) return listGenres();

    var cacheKey = "genre:" + params;
    var cached = cacheGet(cacheKey);
    if (cached) return Response.success(cached);
    var wrap = ytmBrowse("FEmusic_moods_and_genres_category", params);
    if (wrap.failure) return wrap.failure;
    var sections = shelfSections(wrap.json);
    if (!sections.length) {
        return Response.error("This genre has no content", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var page = { sections: sections, next: null };
    cacheSet(cacheKey, page, 300000);
    return Response.success(page);
}
