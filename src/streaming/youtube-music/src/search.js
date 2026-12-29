load("common.js");
load("ytm.js");

// `params` of YouTube Music's own search chips.
var SEARCH_PARAMS = {
    songs: "EgWKAQIIAWoSEAUQEBAEEAMQCRAKEBUQDhAR",
    videos: "EgWKAQIQAWoSEAUQEBAEEAMQCRAKEBUQDhAR",
    albums: "EgWKAQIYAWoSEAUQEBAEEAMQCRAKEBUQDhAR",
    artists: "EgWKAQIgAWoSEAUQEBAEEAMQCRAKEBUQDhAR",
    playlists: "EgeKAQQoAEABahIQBRAQEAQQAxAJEAoQFRAOEBE%3D"
};
var SEARCH_FILTERS = [
    { title: "Songs", input: "songs", kind: "track" },
    { title: "Videos", input: "videos", kind: "track" },
    { title: "Albums", input: "albums", kind: "album" },
    { title: "Artists", input: "artists", kind: "artist" },
    { title: "Playlists", input: "playlists", kind: "playlist" }
];

function columnText(row, index) {
    var column = (row.flexColumns || [])[index];
    return column && (column.musicResponsiveListItemFlexColumnRenderer || {}).text;
}

// { card, group } of a search row, or null for podcasts, episodes and profiles.
function parseSearchRow(row) {
    if (!row) return null;
    var kind = firstRunText(columnText(row, 1)).toLowerCase();
    if (/^(?:episode|podcast|profile)$/.test(kind)) return null;
    var endpoint = row.navigationEndpoint;
    if (endpoint && endpoint.browseEndpoint) {
        if (browsePageType(endpoint) === "MUSIC_PAGE_TYPE_USER_CHANNEL") return null;
        var card = parseYtmTwoRow({
            navigationEndpoint: endpoint,
            title: columnText(row, 0),
            subtitle: columnText(row, 1),
            thumbnailRenderer: row.thumbnail
        }, null);
        return card && { card: card, group: card.kind + "s" };
    }
    var track = parseResponsiveListItem(row, false);
    return track && { card: track, group: kind === "video" ? "videos" : "songs" };
}

function searchRows(json) {
    var rows = collectRenderers(json, "musicResponsiveListItemRenderer");
    var found = [];
    var seen = {};
    for (var i = 0; i < rows.length; i++) {
        var hit = parseSearchRow(rows[i]);
        if (!hit || seen[hit.card.id]) continue;
        seen[hit.card.id] = true;
        found.push(hit);
    }
    return found;
}

// One filter: a flat list with paging.
function filteredPage(json, token) {
    var items = searchRows(json).map(function(hit) { return hit.card; })
        .filter(function(card) { return card.kind !== "track" || card.artist; });
    var next = ytmContinuationToken(json);
    return { filters: SEARCH_FILTERS, items: items, next: next && next !== token ? next : null };
}

// No filter: the top result, then one section per kind.
function overviewPage(json) {
    var hits = searchRows(json);
    var shelf = collectRenderers(json, "musicCardShelfRenderer")[0];
    var top = shelf && parseYtmTwoRow({
        navigationEndpoint: shelf.onTap,
        title: shelf.title,
        subtitle: shelf.subtitle,
        thumbnailRenderer: shelf.thumbnail
    }, null);
    if (top && top.kind === "track" && !top.artist) top = null;

    var groups = { songs: [], videos: [], albums: [], artists: [], playlists: [] };
    var tracks = top && top.kind === "track" ? [top] : [];
    for (var i = 0; i < hits.length; i++) {
        var card = hits[i].card;
        if (top && card.id === top.id) continue;
        if (card.kind === "track") {
            // Songs listed under the artist's own top result do not repeat the name.
            if (!card.artist && top && top.kind === "artist") {
                card.artist = top.title;
                card.artists = [{ id: top.id, title: top.title }];
            }
            if (!card.artist) continue;
            tracks.push(card);
        }
        groups[hits[i].group].push(card);
    }
    fillDurations(tracks);

    var sections = top ? [{ title: "Top Result", layout: "top", items: [top] }] : [];
    // The app learns which filter lists a kind from a section of that kind: when
    // the top result is the only one of its kind, it has to say so itself.
    var topFilter = top && (top.kind === "track" ? "songs" : top.kind + "s");
    if (top && groups[topFilter] && !groups[topFilter].length) sections[0].more = { filter: topFilter };
    for (var f = 0; f < SEARCH_FILTERS.length; f++) {
        var name = SEARCH_FILTERS[f].input;
        if (!groups[name].length) continue;
        sections.push({
            title: SEARCH_FILTERS[f].title,
            layout: name === "songs" || name === "videos" ? "list" : "shelf",
            items: groups[name],
            more: { filter: name }
        });
    }
    return { filters: SEARCH_FILTERS, sections: sections, items: [], next: null };
}

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = trimText(input.next || "");
    if (!query && !next) {
        return Response.success({ filters: [], sections: [], items: [], next: null });
    }
    if (!SEARCH_PARAMS[filter]) filter = "";

    var cacheKey = "s:" + filter + ":" + (next || query);
    var cached = cacheGet(cacheKey);
    if (cached) return Response.success(cached);

    var body = next ? { continuation: next } : { query: query };
    if (filter && !next) body.params = SEARCH_PARAMS[filter];
    var wrap = ytmRequest(body, "search");
    if (wrap.failure) return wrap.failure;

    var page = filter || next ? filteredPage(wrap.json, next) : overviewPage(wrap.json);
    cacheSet(cacheKey, page, 60000);
    return Response.success(page);
}
