load("common.js");

function resolveAudiusUrl(url) {
    var appName = getAppName();
    var resolveUrl = AUDIUS_API_BASE + "/v1/resolve?url=" + encodeURIComponent(url) + "&app_name=" + encodeURIComponent(appName);
    var rsp = fetch(resolveUrl);

    if (rsp.status === 404) {
        return { error: "Audius content not found for this URL", kind: ERROR_KIND.UNAVAILABLE };
    }

    var directJson = safeJsonParse(rsp.text());
    var dDirect = directJson && directJson.data ? (Array.isArray(directJson.data) ? directJson.data[0] : directJson.data) : null;
    if (dDirect) {
        var directCard = null;
        if (dDirect.playlist_name) directCard = parsePlaylistCard(dDirect);
        else if (dDirect.handle && !dDirect.duration) directCard = parseUserCard(dDirect);
        else directCard = parseTrackCard(dDirect);
        if (directCard) {
            return {
                filters: [],
                sections: [{ title: "Result", layout: "list", items: [directCard] }],
                items: [directCard],
                next: null
            };
        }
    }

    var location = rsp.header ? rsp.header("location") : (rsp.headers && rsp.headers["location"]);
    if (rsp.status === 302 && location) {
        var targetUrl = location.indexOf("http") === 0 ? location : (AUDIUS_API_BASE + location);
        if (targetUrl.indexOf("app_name=") === -1) {
            targetUrl += (targetUrl.indexOf("?") === -1 ? "?" : "&") + "app_name=" + encodeURIComponent(appName);
        }
        var followed = fetch(targetUrl);
        if (followed.ok) {
            var dataJson = safeJsonParse(followed.text());
            var d = dataJson && dataJson.data ? dataJson.data : null;
            if (d) {
                var card = null;
                if (location.indexOf("/tracks/") !== -1) card = parseTrackCard(d);
                else if (location.indexOf("/playlists/") !== -1) card = parsePlaylistCard(d);
                else if (location.indexOf("/users/") !== -1) card = parseUserCard(d);
                if (card) {
                    return {
                        filters: [],
                        sections: [{ title: "Result", layout: "list", items: [card] }],
                        items: [card],
                        next: null
                    };
                }
            }
        }
    }

    return { error: "Failed to resolve Audius URL", kind: ERROR_KIND.INVALID_RESPONSE };
}

// The extra request gets 3 s after the songs, and ends by second 12: the app stops the whole search, songs and all, at 20 s.
var EXTRA_MS = 3000;
var EXTRA_UNTIL_MS = 12000;

var KINDS = {
    playlists: { title: "Playlists", many: "playlists", one: "playlist", path: "/v1/playlists/search", parse: parsePlaylistCard },
    users: { title: "Artists", many: "artists", one: "artist", path: "/v1/users/search", parse: parseUserCard }
};

// One page of playlists or artists: { items, next }, or { failure }.
function searchKind(filter, query, offset, limit) {
    var kind = KINDS[filter];
    var url = AUDIUS_API_BASE + kind.path + "?query=" + encodeURIComponent(query)
        + "&limit=" + limit + "&offset=" + offset + "&app_name=" + encodeURIComponent(getAppName());
    var rsp = fetch(url);
    if (rsp.status >= 500) {
        return { failure: Response.error("Audius server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    if (!rsp.ok) {
        return { failure: Response.error("Failed to load Audius " + kind.many + " (HTTP " + rsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.data)) {
        return { failure: Response.error("Invalid Audius " + kind.one + " search response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    return { items: uniqueCards(json.data, kind.parse), next: json.data.length >= limit ? String(offset + limit) : null };
}

function uniqueCards(list, parse) {
    var items = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
        var card = parse(list[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return items;
}

// The unfiltered page's playlists and artists, both from one request. Four of each: ten made a body
// over twice as big and a slightly slower answer. Best effort: the songs stand without them.
function extraSections(query, deadline) {
    var timeout = Math.min(EXTRA_MS, deadline - Date.now());
    var sections = [];
    if (timeout < 1000) return sections;
    try {
        var rsp = fetch(AUDIUS_API_BASE + "/v1/search/autocomplete?query=" + encodeURIComponent(query)
            + "&limit=4&app_name=" + encodeURIComponent(getAppName()), { timeout: timeout });
        var json = rsp.ok ? safeJsonParse(rsp.text()) : null;
        var data = (json && json.data) || {};
        var layouts = { playlists: "list", users: "shelf" };
        for (var filter in layouts) {
            var found = Array.isArray(data[filter]) ? uniqueCards(data[filter], KINDS[filter].parse) : [];
            if (found.length) {
                sections.push({ title: KINDS[filter].title, layout: layouts[filter], items: found.slice(0, 10), more: { filter: filter } });
            }
        }
    } catch (e) {}
    return sections;
}

function execute(input) {
    input = input || {};
    var extraDeadline = Date.now() + EXTRA_UNTIL_MS;
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = input.next ? trimText(input.next) : null;

    if (!query && !next) {
        return Response.success({ filters: [], sections: [], items: [], next: null });
    }

    var filters = [
        { title: "Tracks", input: "tracks", kind: "track" },
        { title: "Playlists", input: "playlists", kind: "playlist" },
        { title: "Artists", input: "users", kind: "artist" }
    ];

    // The unfiltered page has its own prefix: its sections changed shape.
    var cacheKey = (filter || next ? "s:q:" : "s2:q:") + query + ":f:" + filter + (next ? (":n:" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Direct link resolve
    if (isAudiusUrl(query) && !next) {
        var resolved = resolveAudiusUrl(query);
        if (resolved.error) {
            return Response.error(resolved.error, { kind: resolved.kind || ERROR_KIND.INVALID_RESPONSE });
        }
        cacheSet(cacheKey, resolved, 120000);
        return Response.success(resolved);
    }

    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var limit = 20;
    var appName = getAppName();

    // Filter-specific searches
    if (filter === "playlists" || filter === "users") {
        var found = searchKind(filter, query, offset, limit);
        if (found.failure) return found.failure;
        var kindPage = {
            filters: filters,
            sections: found.items.length ? [{ title: KINDS[filter].title, layout: "list", items: found.items }] : [],
            items: found.items,
            next: found.next
        };
        cacheSet(cacheKey, kindPage, 60000);
        return Response.success(kindPage);
    }

    // Default: Tracks search
    var searchUrl = AUDIUS_API_BASE + "/v1/tracks/search?query=" + encodeURIComponent(query)
        + "&limit=" + limit + "&offset=" + offset + "&app_name=" + encodeURIComponent(appName);
    var rsp = fetch(searchUrl);

    if (rsp.status >= 500) {
        return Response.error("Audius server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }
    if (!rsp.ok) {
        return Response.error("Failed to load Audius search results (HTTP " + rsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.data)) {
        return Response.error("Invalid Audius search data format", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var items = [];
    var seen = {};
    for (var i = 0; i < json.data.length; i++) {
        var item = json.data[i];
        var c = parseTrackCard(item);
        if (c && !seen[c.id]) {
            seen[c.id] = true;
            items.push(c);
        }
    }

    var nextToken = (json.data.length >= limit) ? String(offset + limit) : null;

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
                sections.push({ title: "Top Tracks", layout: "list", items: items.slice(1), more: { filter: "tracks" } });
            } else {
                sections[0].more = { filter: "tracks" };
            }
        }
        if (!filter) {
            sections = sections.concat(extraSections(query, extraDeadline));
        }
        result = {
            filters: filters,
            sections: sections,
            items: items,
            next: nextToken
        };
    }

    cacheSet(cacheKey, result, 60000);
    return Response.success(result);
}
