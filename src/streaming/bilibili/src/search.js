load("common.js");

function resolveBilibiliUrl(url) {
    var bvid = extractBvid(url);
    if (!bvid) {
        return { error: "Bilibili video ID (BV/av) not found", kind: ERROR_KIND.UNAVAILABLE };
    }

    var viewUrl = BILI_API_BASE + "/x/web-interface/view?bvid=" + encodeURIComponent(bvid);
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
        items: [card],
        next: null
    };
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
        { title: "Videos & Music", input: "videos" },
        { title: "Creators / Artists", input: "users" }
    ];

    var cacheKey = "s:q:" + query + ":f:" + filter + (next ? (":n:" + next) : "");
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

    if (filter === "users") {
        var uUrl = BILI_API_BASE + "/x/web-interface/search/type?search_type=bili_user&keyword=" + encodeURIComponent(query)
            + "&page=" + page + "&page_size=" + pageSize;
        var uRsp = fetchBili(uUrl);
        if (uRsp.status === 412 || uRsp.status === 429 || uRsp.status >= 500) {
            return Response.error("Bilibili request blocked or server error (HTTP " + uRsp.status + ")", { kind: ERROR_KIND.NETWORK });
        }
        if (!uRsp.ok) {
            return Response.error("Failed to load Bilibili creators (HTTP " + uRsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var uJson = safeJsonParse(uRsp.text());
        if (!uJson || uJson.code !== 0 || !uJson.data) {
            var uErr = biliApiError(uJson, "Invalid Bilibili creator search response");
            return Response.error(uErr.message, { kind: uErr.kind });
        }
        var uItems = [];
        var uSeen = {};
        var rawUsers = Array.isArray(uJson.data.result) ? uJson.data.result : [];
        for (var u = 0; u < rawUsers.length; u++) {
            var uCard = parseUserCard(rawUsers[u]);
            if (uCard && !uSeen[uCard.id]) {
                uSeen[uCard.id] = true;
                uItems.push(uCard);
            }
        }
        var uNext = (rawUsers.length >= pageSize) ? String(page + 1) : null;
        var uPage = {
            filters: filters,
            sections: uItems.length ? [{ title: "Creators / Artists", layout: "list", items: uItems }] : [],
            items: uItems,
            next: uNext
        };
        cacheSet(cacheKey, uPage, 60000);
        return Response.success(uPage);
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
            sections.push({
                title: "Videos & Songs",
                layout: "list",
                items: items.slice(1),
                more: { filter: "videos" }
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
