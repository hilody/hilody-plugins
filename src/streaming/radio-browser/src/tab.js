load("common.js");

var PAGE_SIZE = 20;

var TABS = {
    topvote: { order: "votes" },
    topclick: { order: "clickcount" },
    vn: { order: "clickcount", countrycode: "VN" }
};

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "topvote") || "topvote";
    var tab = TABS[which];
    if (!tab) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var cacheKey = "tab:" + which + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var path = "/json/stations/search?order=" + tab.order + "&reverse=true&limit=" + PAGE_SIZE + "&offset=" + offset;
    if (tab.countrycode) path += "&countrycode=" + tab.countrycode;

    var apiRes = fetchApi(path);
    if (!apiRes.ok || !Array.isArray(apiRes.data)) {
        return Response.error("Không thể kết nối đến hệ thống Radio Browser", { kind: ERROR_KIND.NETWORK });
    }

    var rawList = apiRes.data;
    var items = [];
    var seen = {};
    for (var i = 0; i < rawList.length; i++) {
        var card = parseRadioCard(rawList[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    var page = {
        items: items,
        next: rawList.length >= PAGE_SIZE ? String(offset + PAGE_SIZE) : null
    };

    cacheSet(cacheKey, page, 300000);
    return Response.success(page);
}
