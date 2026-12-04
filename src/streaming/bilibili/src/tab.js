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
    if (rsp.status === 412 || rsp.status === 429) {
        return { failure: Response.error("Bilibili giới hạn tần suất yêu cầu (HTTP " + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    if (!rsp.ok) {
        return { failure: Response.error("Không tải được dữ liệu Bilibili (HTTP " + rsp.status + ")", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || json.code !== 0 || !json.data) {
        return { failure: Response.error((json && json.message) || "Định dạng dữ liệu Bilibili không đúng", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    return { json: json };
}

// Thịnh hành: /x/web-interface/popular pages by pn.
function buildPopularPage(pageNo) {
    var wrap = fetchJson(BILI_API_BASE + "/x/web-interface/popular?pn=" + pageNo + "&ps=20");
    if (wrap.failure) return wrap;
    var list = wrap.json.data.list;
    var items = parseList(Array.isArray(list) ? list : []);
    var hasMore = !!(wrap.json.data.no_more === false && items.length > 0);
    return { page: { items: items, next: hasMore ? String(pageNo + 1) : null } };
}

// Mới đăng: /x/web-interface/newlist (music region) pages by pn.
function buildNewPage(pageNo) {
    var wrap = fetchJson(BILI_API_BASE + "/x/web-interface/newlist?rid=3&type=0&pn=" + pageNo + "&ps=20");
    if (wrap.failure) return wrap;
    var list = wrap.json.data.archives;
    var items = parseList(Array.isArray(list) ? list : []);
    return { page: { items: items, next: items.length >= 20 ? String(pageNo + 1) : null } };
}

// Bảng xếp hạng âm nhạc: stable top 100, ranked.
function buildRankPage() {
    var wrap = fetchJson(BILI_API_BASE + "/x/web-interface/ranking/v2?rid=3&type=all");
    if (wrap.failure) return wrap;
    var list = wrap.json.data.list;
    var items = parseList(Array.isArray(list) ? list : [], 100);
    if (!items.length) {
        return { failure: Response.error("Bảng xếp hạng Bilibili trống", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, rank: true, next: null } };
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
        built = buildNewPage(pageNo);
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
