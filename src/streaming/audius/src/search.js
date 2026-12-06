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

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = input.next ? trimText(input.next) : null;

    if (!query && !next) {
        return Response.success({ filters: [], sections: [], items: [], next: null });
    }

    var filters = [
        { title: "Tracks", input: "tracks" },
        { title: "Playlists", input: "playlists" },
        { title: "Artists", input: "users" }
    ];

    var cacheKey = "s:q:" + query + ":f:" + filter + (next ? (":n:" + next) : "");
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

    if (filter === "playlists") {
        var plUrl = AUDIUS_API_BASE + "/v1/playlists/search?query=" + encodeURIComponent(query)
            + "&limit=" + limit + "&offset=" + offset + "&app_name=" + encodeURIComponent(appName);
        var plRsp = fetch(plUrl);
        if (plRsp.status >= 500) {
            return Response.error("Audius server error (HTTP " + plRsp.status + ")", { kind: ERROR_KIND.NETWORK });
        }
        if (!plRsp.ok) {
            return Response.error("Failed to load Audius playlists (HTTP " + plRsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var plJson = safeJsonParse(plRsp.text());
        if (!plJson || !Array.isArray(plJson.data)) {
            return Response.error("Invalid Audius playlist search response", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var plItems = [];
        var plSeen = {};
        for (var p = 0; p < plJson.data.length; p++) {
            var pCard = parsePlaylistCard(plJson.data[p]);
            if (pCard && !plSeen[pCard.id]) {
                plSeen[pCard.id] = true;
                plItems.push(pCard);
            }
        }
        var plNext = (plJson.data.length >= limit) ? String(offset + limit) : null;
        var plPage = {
            filters: filters,
            sections: plItems.length ? [{ title: "Playlists", layout: "list", items: plItems }] : [],
            items: plItems,
            next: plNext
        };
        cacheSet(cacheKey, plPage, 60000);
        return Response.success(plPage);
    }

    if (filter === "users") {
        var uUrl = AUDIUS_API_BASE + "/v1/users/search?query=" + encodeURIComponent(query)
            + "&limit=" + limit + "&offset=" + offset + "&app_name=" + encodeURIComponent(appName);
        var uRsp = fetch(uUrl);
        if (uRsp.status >= 500) {
            return Response.error("Audius server error (HTTP " + uRsp.status + ")", { kind: ERROR_KIND.NETWORK });
        }
        if (!uRsp.ok) {
            return Response.error("Failed to load Audius artists (HTTP " + uRsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var uJson = safeJsonParse(uRsp.text());
        if (!uJson || !Array.isArray(uJson.data)) {
            return Response.error("Invalid Audius artist search response", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var uItems = [];
        var uSeen = {};
        for (var u = 0; u < uJson.data.length; u++) {
            var uCard = parseUserCard(uJson.data[u]);
            if (uCard && !uSeen[uCard.id]) {
                uSeen[uCard.id] = true;
                uItems.push(uCard);
            }
        }
        var uNext = (uJson.data.length >= limit) ? String(offset + limit) : null;
        var uPage = {
            filters: filters,
            sections: uItems.length ? [{ title: "Artists", layout: "list", items: uItems }] : [],
            items: uItems,
            next: uNext
        };
        cacheSet(cacheKey, uPage, 60000);
        return Response.success(uPage);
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
            sections.push({
                title: "Top Tracks",
                layout: "list",
                items: items.slice(1),
                more: { filter: "tracks" }
            });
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
