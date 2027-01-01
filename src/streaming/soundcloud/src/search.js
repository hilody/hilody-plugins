load("common.js");

function resolveSoundCloudUrl(url) {
    var resolveUrl = SC_API_BASE + "/resolve?url=" + encodeURIComponent(url);
    var rsp = fetchWithAuth(resolveUrl);

    if (rsp.status === 404) {
        return { error: "SoundCloud content not found for this URL", kind: ERROR_KIND.UNAVAILABLE };
    }
    if (!rsp.ok) {
        return { error: "Failed to resolve SoundCloud URL (HTTP " + rsp.status + ")", kind: rsp.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.NETWORK };
    }

    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { error: "Invalid SoundCloud URL resolve response", kind: ERROR_KIND.INVALID_RESPONSE };
    }

    var cards = [];
    var seen = {};

    if (json.kind === "track") {
        var card = parseTrackCard(json);
        if (card) cards.push(card);
    } else if (json.kind === "playlist" && Array.isArray(json.tracks)) {
        for (var i = 0; i < json.tracks.length; i++) {
            var tCard = parseTrackCard(json.tracks[i]);
            if (tCard && !seen[tCard.id]) {
                seen[tCard.id] = true;
                cards.push(tCard);
            }
        }
    } else if (json.kind === "user") {
        var uCard = parseUserCard(json);
        if (uCard) cards.push(uCard);
    }

    if (!cards.length) return { filters: [], items: [], next: null };
    return {
        filters: [],
        sections: [
            { title: "Link Result", layout: "list", items: cards }
        ],
        next: null
    };
}

// The extra requests share 3 s after the songs, and end by second 12: the app stops the whole search, songs and all, at 20 s.
var EXTRA_MS = 3000;
var EXTRA_UNTIL_MS = 12000;

var KINDS = {
    playlists: { title: "Playlists & Albums", many: "playlists", one: "playlist", path: "/search/playlists", parse: parsePlaylistCard },
    users: { title: "Artists", many: "artists", one: "artist", path: "/search/users", parse: parseUserCard }
};

// One page of playlists or artists: { items, next }, or { failure }.
function searchKind(filter, query, offset, limit, timeout) {
    var kind = KINDS[filter];
    var url = SC_API_BASE + kind.path + "?q=" + encodeURIComponent(query) + "&limit=" + limit + "&offset=" + offset;
    var rsp = fetchWithAuth(url, timeout ? { timeout: timeout } : {});
    if (rsp.status >= 500) {
        return { failure: Response.error("SoundCloud server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    if (!rsp.ok) {
        return { failure: Response.error("Failed to load SoundCloud " + kind.many + " (HTTP " + rsp.status + ")", { kind: rsp.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.INVALID_RESPONSE }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.collection)) {
        return { failure: Response.error("Invalid SoundCloud " + kind.one + " search response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var items = [];
    var seen = {};
    for (var i = 0; i < json.collection.length; i++) {
        var card = kind.parse(json.collection[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return { items: items, next: json.collection.length >= limit ? String(offset + limit) : null };
}

// The unfiltered page's section of one more kind. Best effort: the songs stand without it.
function extraSection(filter, layout, query, deadline) {
    var left = deadline - Date.now();
    if (left < 1000) return null;
    try {
        var found = searchKind(filter, query, 0, 10, left);
        if (!found.failure && found.items.length) {
            return { title: KINDS[filter].title, layout: layout, items: found.items.slice(0, 10) };
        }
    } catch (e) {}
    return null;
}

function execute(input) {
    SC_ACTIVE_REQUEST_BUDGET = { left: 10 };
    input = input || {};
    var extraDeadline = Date.now() + EXTRA_UNTIL_MS;
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = input.next ? trimText(input.next) : null;
    // Without a known client id this search may first have to find one: no extras on top of that.
    var hadClientId = !!rememberedClientId();

    if (!query && !next) {
        return Response.success({ filters: [], items: [], next: null });
    }

    var filters = [
        { title: "Tracks", input: "tracks", kind: "track" },
        { title: "Playlists & Albums", input: "playlists", kind: "playlist" },
        { title: "Artists", input: "users", kind: "artist" }
    ];

    // Cache check
    var cacheKey = "s3:q:" + query + ":f:" + filter + (next ? (":n:" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Case 1: Pasted SoundCloud link
    if (isSoundCloudUrl(query) && !next) {
        var resolved = resolveSoundCloudUrl(query);
        if (resolved.error) {
            return Response.error(resolved.error, { kind: resolved.kind || ERROR_KIND.INVALID_RESPONSE });
        }
        cacheSet(cacheKey, resolved, 120000);
        return Response.success(resolved);
    }

    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var limit = 20;

    // Filter-specific searches
    if (filter === "playlists" || filter === "users") {
        var found = searchKind(filter, query, offset, limit);
        if (found.failure) return found.failure;
        var kindPage = {
            filters: filters,
            sections: [{ title: KINDS[filter].title, layout: "list", items: found.items }],
            next: found.next
        };
        if (!found.items.length) kindPage = { filters: filters, items: [], next: found.next };
        cacheSet(cacheKey, kindPage, 60000);
        return Response.success(kindPage);
    }

    // Default: Track search with multi-section layout
    var searchUrl = SC_API_BASE + "/search/tracks?q=" + encodeURIComponent(query) + "&limit=" + limit + "&offset=" + offset;
    var rsp = fetchWithAuth(searchUrl);

    if (rsp.status >= 500) {
        return Response.error("SoundCloud server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }
    if (!rsp.ok) {
        return Response.error("Failed to load SoundCloud search results (HTTP " + rsp.status + ")", { kind: rsp.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.INVALID_RESPONSE });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.collection)) {
        return Response.error("Invalid SoundCloud search data format", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var items = [];
    var seen = {};
    for (var i = 0; i < json.collection.length; i++) {
        var item = json.collection[i];
        var c = parseTrackCard(item);
        if (c && !seen[c.id]) {
            seen[c.id] = true;
            items.push(c);
        }
    }

    var nextToken = (json.collection.length >= limit) ? String(offset + limit) : null;

    var result;
    if (filter === "tracks" || next) {
        result = {
            filters: filters,
            items: items,
            next: nextToken
        };
    } else {
        var sections = [];
        if (items.length > 0) {
            sections.push({
                title: "Top Result",
                layout: "top",
                items: [items[0]]
            });
            if (items.length > 1) {
                sections.push({ title: "Top Tracks", layout: "list", items: items.slice(1) });
            }
        }
        if (!filter && hadClientId) {
            var deadline = Math.min(extraDeadline, Date.now() + EXTRA_MS);
            // Artists first: the slower playlist search must not use up their time.
            var artists = extraSection("users", "shelf", query, deadline);
            sections.push(extraSection("playlists", "list", query, deadline), artists);
        }
        result = {
            filters: filters,
            sections: sections.filter(Boolean),
            next: nextToken
        };
    }

    if (result.sections && !result.sections.length) result = { filters: filters, items: [], next: nextToken };
    cacheSet(cacheKey, result, 60000);
    return Response.success(result);
}
