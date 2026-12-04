load("common.js");

var PAGE_SIZE = 20;
var COUNTRY_LIMIT = 40;

var TABS = {
    topvote: { order: "votes" },
    topclick: { order: "clickcount" },
    vn: { order: "clickcount", countrycode: "VN" }
};

// "Quốc gia": every country as a card; each opens that country's stations
// through the existing `artist` script (bycountry).
function buildCountriesPage() {
    var res = fetchApi("/json/countries?order=stationcount&reverse=true&limit=" + COUNTRY_LIMIT);
    if (!res.ok) {
        return { failure: Response.error("Không thể kết nối đến hệ thống Radio Browser", { kind: ERROR_KIND.NETWORK }) };
    }
    var items = [];
    for (var i = 0; i < res.data.length; i++) {
        var card = parseCountryCard(res.data[i]);
        if (card) items.push(card);
    }
    if (!items.length) {
        return { failure: Response.error("Radio Browser không trả về quốc gia nào", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, next: null } };
}

function buildStationsPage(tab, offset) {
    var path = "/json/stations/search?order=" + tab.order + "&reverse=true&limit=" + PAGE_SIZE + "&offset=" + offset;
    if (tab.countrycode) path += "&countrycode=" + tab.countrycode;

    var apiRes = fetchApi(path);
    if (!apiRes.ok || !Array.isArray(apiRes.data)) {
        return { failure: Response.error("Không thể kết nối đến hệ thống Radio Browser", { kind: ERROR_KIND.NETWORK }) };
    }

    var items = [];
    var seen = {};
    for (var i = 0; i < apiRes.data.length; i++) {
        var card = parseRadioCard(apiRes.data[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return {
        page: {
            items: items,
            next: apiRes.data.length >= PAGE_SIZE ? String(offset + PAGE_SIZE) : null
        }
    };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "topvote") || "topvote";

    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var cacheKey = "tab:" + which + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built;
    if (which === "countries") {
        built = buildCountriesPage();
    } else if (TABS.hasOwnProperty(which)) {
        built = buildStationsPage(TABS[which], offset);
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
