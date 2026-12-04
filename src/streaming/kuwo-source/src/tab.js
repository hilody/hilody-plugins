load("common.js");

var PAGE_SIZE = 20;

var TABS = {
    hot: "热歌",
    douyin: "抖音",
    classic: "经典",
    anime: "动漫"
};

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "hot") || "hot";
    var query = TABS[which];
    if (!query) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var pn = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (pn < 0) pn = 0;

    var cacheKey = "tab:" + which + ":" + pn;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var searchUrl = "https://search.kuwo.cn/r.s?client=kt&all=" + encodeURIComponent(query) +
        "&pn=" + pn + "&rn=" + PAGE_SIZE + "&vipver=1&ft=music&encoding=utf8&rformat=json&mobi=1";

    var resWrap = kuwoGet(searchUrl);
    if (resWrap.failure) return resWrap.failure;

    var json = null;
    try {
        json = resWrap.res.json();
    } catch (e) {
        return Response.error("Kuwo Music phản hồi dữ liệu không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var abslist = (json && Array.isArray(json.abslist)) ? json.abslist : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < abslist.length; i++) {
        var card = parseTrackCard(abslist[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var page = {
        items: items,
        next: abslist.length >= PAGE_SIZE ? String(pn + 1) : null
    };

    cacheSet(cacheKey, page, 300000);
    return Response.success(page);
}
