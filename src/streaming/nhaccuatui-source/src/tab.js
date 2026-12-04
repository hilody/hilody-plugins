load("common.js");

// Each tab is one region of the Top 100 playlists; "discover" keeps the mixed page.
var TABS = {
    vn: "Vietnam",
    usuk: "US-UK",
    asia: "Asia",
    lofi: "Lo-fi"
};

function parseArea(area) {
    if (!area || !Array.isArray(area.data) || !area.data.length) return null;
    var items = [];
    for (var i = 0; i < area.data.length; i++) {
        var card = parsePlaylistCard(area.data[i]);
        if (card) items.push(card);
    }
    return items.length ? items : null;
}

function fallbackSections() {
    var fallbackRes = nctGet("/search/all", { keyword: "top" });
    if (fallbackRes.failure || !fallbackRes.data) return [];

    var playlists = Array.isArray(fallbackRes.data.playlists) ? fallbackRes.data.playlists : [];
    var items = [];
    for (var i = 0; i < playlists.length; i++) {
        var card = parsePlaylistCard(playlists[i]);
        if (card) items.push(card);
    }
    if (!items.length) return [];
    return [{ title: "Bảng xếp hạng & Tuyển tập", layout: "shelf", items: items }];
}

function buildDiscoverPage() {
    var res = nctGet("/app/playlist/top-100");
    if (res.failure) return res;

    var rawAreas = Array.isArray(res.data) ? res.data : [];
    var sections = [];
    for (var i = 0; i < rawAreas.length; i++) {
        var items = parseArea(rawAreas[i]);
        if (!items) continue;
        sections.push({
            title: "Bảng xếp hạng Top 100 · " + (rawAreas[i].area || "Thịnh hành"),
            layout: "shelf",
            items: items
        });
    }

    if (!sections.length) sections = fallbackSections();

    return { page: { sections: sections, next: null } };
}

function buildAreaPage(areaName) {
    var res = nctGet("/app/playlist/top-100");
    if (res.failure) return res;

    var rawAreas = Array.isArray(res.data) ? res.data : [];
    var items = null;
    for (var i = 0; i < rawAreas.length; i++) {
        if (rawAreas[i] && rawAreas[i].area === areaName) {
            items = parseArea(rawAreas[i]);
            break;
        }
    }

    if (!items) {
        return { failure: Response.error("Không có bảng xếp hạng cho khu vực " + areaName, { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    return {
        page: {
            sections: [{ title: "Top 100 · " + areaName, layout: "shelf", items: items }],
            next: null
        }
    };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";

    if (which !== "discover" && !TABS.hasOwnProperty(which)) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "tab:" + which;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built = which === "discover" ? buildDiscoverPage() : buildAreaPage(TABS[which]);
    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
