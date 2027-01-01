load("common.js");

function resolveBilibiliUrl(url) {
    var bvid = extractBvid(url);
    if (!bvid) {
        return { error: "Bilibili video ID (BV/av) not found", kind: ERROR_KIND.UNAVAILABLE };
    }

    var viewUrl = BILI_API_BASE + "/x/web-interface/view?" + videoParam(bvid);
    var rsp = fetchBili(viewUrl);

    if (rsp.status === 404) {
        return { error: "Video not found on Bilibili", kind: ERROR_KIND.UNAVAILABLE };
    }
    if (!rsp.ok) {
        return { error: "Failed to load Bilibili video info (HTTP " + rsp.status + ")", kind: ERROR_KIND.NETWORK };
    }

    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data) {
        var err = biliApiError(json, "Invalid Bilibili video");
        return { error: err.message, kind: err.kind };
    }

    var card = parseTrackCard(json.data);
    if (!card) {
        return { error: "Failed to read Bilibili video data", kind: ERROR_KIND.INVALID_RESPONSE };
    }

    return {
        filters: [],
        sections: [{ title: "Link Result", layout: "list", items: [card] }],
        next: null
    };
}

// The extra requests get 3 s after the songs, and end by second 12: the app stops the whole search, songs and all, at 20 s.
var EXTRA_MS = 3000;
var EXTRA_UNTIL_MS = 12000;

var KINDS = { users: { title: "Creators / Artists" } };

// One page of creators: { items, next }, or { failure }.
function searchUsers(query, page, pageSize, timeout) {
    var url = BILI_API_BASE + "/x/web-interface/search/type?search_type=bili_user&keyword=" + encodeURIComponent(query)
        + "&page=" + page + "&page_size=" + pageSize;
    var rsp = fetchBili(url, timeout ? { timeout: timeout } : {});
    if (rsp.status === 412 || rsp.status === 429 || rsp.status >= 500) {
        return { failure: Response.error("Bilibili request blocked or server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    if (!rsp.ok) {
        return { failure: Response.error("Failed to load Bilibili creators (HTTP " + rsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data) {
        var err = biliApiError(json, "Invalid Bilibili creator search response");
        return { failure: Response.error(err.message, { kind: err.kind }) };
    }
    var items = [];
    var seen = {};
    var raw = Array.isArray(json.data.result) ? json.data.result : [];
    for (var i = 0; i < raw.length; i++) {
        var card = parseUserCard(raw[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return { items: items, next: raw.length >= pageSize ? String(page + 1) : null };
}

// The unfiltered page's section of one more kind. Best effort: the songs stand without it.
function extraSection(filter, layout, query, deadline) {
    var left = deadline - Date.now();
    if (left < 1000) return null;
    try {
        var found = searchUsers(query, 1, 20, left);
        if (!found.failure && found.items.length) {
            return { title: KINDS[filter].title, layout: layout, items: found.items.slice(0, 10) };
        }
    } catch (e) {}
    return null;
}

function execute(input) {
    input = input || {};
    var extraDeadline = Date.now() + EXTRA_UNTIL_MS;
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = input.next ? trimText(input.next) : null;

    if (!query && !next) {
        return Response.success({ filters: [], items: [], next: null });
    }

    var filters = [
        { title: "Videos & Music", input: "videos", kind: "track" },
        { title: "Creators / Artists", input: "users", kind: "artist" }
    ];

    // The unfiltered page has its own prefix: its sections changed shape.
    var cacheKey = (filter || next ? "s:q:" : "s2:q:") + query + ":f:" + filter + (next ? (":n:" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Direct link resolve
    if (/(?:bilibili\.com|b23\.tv)/i.test(query) && !next) {
        var resolved = resolveBilibiliUrl(query);
        if (resolved.error) {
            return Response.error(resolved.error, { kind: resolved.kind || ERROR_KIND.INVALID_RESPONSE });
        }
        cacheSet(cacheKey, resolved, 120000);
        return Response.success(resolved);
    }

    var page = next ? (parseInt(next, 10) || 1) : 1;
    var pageSize = 20;

    // Filter-specific searches
    if (filter === "users") {
        var found = searchUsers(query, page, pageSize);
        if (found.failure) return found.failure;
        var kindPage = {
            filters: filters,
            sections: found.items.length ? [{ title: KINDS[filter].title, layout: "list", items: found.items }] : [],
            next: found.next
        };
        if (kindPage.sections && !kindPage.sections.length) {
            kindPage = { filters: filters, items: [], next: null };
        }
        cacheSet(cacheKey, kindPage, 60000);
        return Response.success(kindPage);
    }

    // Default: Video search
    var searchUrl = BILI_API_BASE + "/x/web-interface/search/type?search_type=video&keyword=" + encodeURIComponent(query)
        + "&page=" + page + "&page_size=" + pageSize;
    var rsp = fetchBili(searchUrl);

    if (rsp.status === 412 || rsp.status === 429 || rsp.status >= 500) {
        return Response.error("Bilibili request blocked or server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }
    if (!rsp.ok) {
        return Response.error("Failed to load Bilibili search results (HTTP " + rsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data || !Array.isArray(json.data.result)) {
        var sErr = biliApiError(json, "Invalid Bilibili search data format");
        return Response.error(sErr.message, { kind: sErr.kind });
    }

    var items = [];
    var seen = {};
    for (var i = 0; i < json.data.result.length; i++) {
        var item = json.data.result[i];
        var c = parseTrackCard(item);
        if (c && !seen[c.id]) {
            seen[c.id] = true;
            items.push(c);
        }
    }

    var nextToken = (json.data.result.length >= pageSize) ? String(page + 1) : null;

    var result;
    if (filter === "videos" || next) {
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
                sections.push({ title: "Videos & Songs", layout: "list", items: items.slice(1) });
            }
        }
        if (!filter) sections.push(extraSection("users", "shelf", query, Math.min(extraDeadline, Date.now() + EXTRA_MS)));
        result = {
            filters: filters,
            sections: sections.filter(Boolean),
            next: nextToken
        };
    }

    if (result.sections && !result.sections.length) {
        result = { filters: filters, items: [], next: null };
    }
    cacheSet(cacheKey, result, 60000);
    return Response.success(result);
}
