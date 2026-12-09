load("common.js");

function parseList(list, limit) {
    var items = [];
    var seen = {};
    var max = limit && list.length > limit ? limit : list.length;
    for (var i = 0; i < max; i++) {
        var card = parseTrackCard(list[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return items;
}

function fetchJson(url) {
    var rsp = fetchBili(url);
    if (rsp.status === 412 || rsp.status === 429 || rsp.status >= 500) {
        return { failure: Response.error("Bilibili request blocked or server error (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    if (!rsp.ok) {
        return { failure: Response.error("Failed to load Bilibili data (HTTP " + rsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data) {
        var err = biliApiError(json, "Invalid Bilibili data format");
        return { failure: Response.error(err.message, { kind: err.kind }) };
    }
    return { json: json };
}

// Trending: /x/web-interface/popular pages by pn.
function buildPopularPage(pageNo) {
    var wrap = fetchJson(BILI_API_BASE + "/x/web-interface/popular?pn=" + pageNo + "&ps=20");
    if (wrap.failure) return wrap;
    var list = wrap.json.data.list;
    var items = parseList(Array.isArray(list) ? list : []);
    var hasMore = !!(wrap.json.data.no_more === false && items.length > 0);
    return { page: { items: items, next: hasMore ? String(pageNo + 1) : null } };
}

// New Uploads: /x/web-interface/newlist (music region). The endpoint ignores pn
// and always answers the newest 50 entries, so it is one page, no paging.
function buildNewPage() {
    var wrap = fetchJson(BILI_API_BASE + "/x/web-interface/newlist?rid=3&type=0&pn=1&ps=50");
    if (wrap.failure) return wrap;
    var list = wrap.json.data.archives;
    var items = parseList(Array.isArray(list) ? list : []);
    if (!items.length) {
        return { failure: Response.error("No new videos found in Bilibili Music", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, next: null } };
}

// Music Charts: stable top 100, ranked.
function buildRankPage() {
    var wrap = fetchJson(BILI_API_BASE + "/x/web-interface/ranking/v2?rid=3&type=all");
    if (wrap.failure) return wrap;
    var list = wrap.json.data.list;
    var items = parseList(Array.isArray(list) ? list : [], 100);
    if (!items.length) {
        return { failure: Response.error("Bilibili chart is empty", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, rank: true, next: null } };
}

// The first video of page 1 of a paged tab, kept in the plugin's storage so a
// later page can tell that the API answered page 1 again (it then stops).
function firstPageMarker(which) {
    var store = getStorage();
    if (!store) return "";
    try {
        return store.getItem("bili_first_" + which) || "";
    } catch (e) {
        return "";
    }
}

function rememberFirstPageMarker(which, id) {
    var store = getStorage();
    if (!store || !id) return;
    try {
        store.setItem("bili_first_" + which, id);
    } catch (e) {}
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "rank") || "rank";
    var pageNo = input.next ? (parseInt(input.next, 10) || 1) : 1;
    if (pageNo < 1) pageNo = 1;

    var cacheKey = "tab:" + which + ":" + pageNo;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built;
    if (which === "rank") {
        built = buildRankPage();
    } else if (which === "popular") {
        built = buildPopularPage(pageNo);
    } else if (which === "new") {
        built = buildNewPage();
    } else {
        return Response.error("Invalid tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    if (which === "popular") {
        var firstId = built.page.items.length ? built.page.items[0].id : "";
        var marker = firstPageMarker(which);
        if (pageNo === 1) {
            rememberFirstPageMarker(which, firstId);
        } else if (firstId && marker && firstId === marker) {
            // The API answered page 1 again: end the list, never repeat it.
            built.page.next = null;
        }
    }

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
