load("common.js");

// All tabs read one response, GET /app/playlist/top-100 (the only endpoint
// with the rankings), cached once under "tab:top100" and shared by every tab
// so opening the page costs one request. Each area is a shelf; its tab title
// is the shelf's own title, so nothing here hard-codes a region name.
var TOP100_CACHE_KEY = "tab:top100";
var TOP100_TTL_MS = 300000;
var MIN_AREA_ITEMS = 5;

function parseArea(area) {
    if (!area || !Array.isArray(area.data) || !area.data.length) return null;
    var items = [];
    for (var i = 0; i < area.data.length; i++) {
        var card = parsePlaylistCard(area.data[i]);
        if (card) items.push(card);
    }
    return items.length ? items : null;
}

// One Top-100 response for every tab; only a complete response is cached.
function top100() {
    var cached = cacheGet(TOP100_CACHE_KEY);
    if (cached && Array.isArray(cached.areas)) return { areas: cached.areas };

    var res = nctGet("/app/playlist/top-100");
    if (res.failure) return { failure: res.failure };

    var rawAreas = Array.isArray(res.data) ? res.data : [];
    var areas = [];
    for (var i = 0; i < rawAreas.length; i++) {
        var items = parseArea(rawAreas[i]);
        if (!items) continue;
        var name = trimText(rawAreas[i].area || "");
        if (!name) continue;
        areas.push({ area: name, title: "Top 100 · " + name, items: items });
    }
    if (!areas.length) {
        return { failure: Response.error("NhacCuaTui không trả về bảng xếp hạng nào", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    cacheSet(TOP100_CACHE_KEY, { areas: areas }, TOP100_TTL_MS);
    return { areas: areas };
}

function findArea(areas, areaName) {
    for (var i = 0; i < areas.length; i++) {
        if (areas[i].area === areaName) return areas[i];
    }
    return null;
}

// "Khám phá": every area with at least MIN_AREA_ITEMS entries, as shelves.
// The one-entry "Lo-fi" area would look broken as a tab, so it rides here.
function buildDiscoverPage() {
    var top = top100();
    if (top.failure) return top;

    var sections = [];
    for (var i = 0; i < top.areas.length; i++) {
        var a = top.areas[i];
        if (a.items.length < MIN_AREA_ITEMS) continue;
        sections.push({ title: a.title, layout: "shelf", items: a.items });
    }
    if (!sections.length) {
        return { failure: Response.error("Bảng xếp hạng NhacCuaTui không có đủ dữ liệu", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { sections: sections, next: null } };
}

function buildAreaPage(areaName) {
    var top = top100();
    if (top.failure) return top;

    var area = findArea(top.areas, areaName);
    if (!area) {
        return { failure: Response.error("Không có bảng xếp hạng cho khu vực " + areaName, { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    return {
        page: {
            sections: [{ title: area.title, layout: "shelf", items: area.items }],
            next: null
        }
    };
}

var ARTIST_ALBUM_PAGE_SIZE = 20;
var MAX_MORE_CARDS = 200;

function buildArtistAlbumsPage(artistId, next) {
    if (!/^\d+$/.test(artistId)) {
        return { failure: Response.error("Mã nghệ sĩ NhacCuaTui không hợp lệ", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var page = next ? (parseInt(next, 10) || 1) : 1;
    if (page < 1) page = 1;

    var res = nctGet("/search/artist/album/" + artistId, { pageindex: page, pagesize: ARTIST_ALBUM_PAGE_SIZE });
    if (res.failure) return { failure: res.failure };

    var raw = Array.isArray(res.data) ? res.data : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < raw.length && items.length < MAX_MORE_CARDS; i++) {
        var card = parsePlaylistCard(raw[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    if (!items.length && page === 1) {
        return { failure: Response.error("Nghệ sĩ chưa có tuyển tập nào trên NhacCuaTui", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var nextToken = (raw.length >= ARTIST_ALBUM_PAGE_SIZE && items.length > 0) ? String(page + 1) : null;
    if (nextToken === next) nextToken = null;
    return { page: { items: items, next: nextToken } };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    var next = input.next ? trimText(input.next) : null;

    var cacheKey = "tab:" + which + (next ? (":" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built;
    if (which === "discover") {
        built = buildDiscoverPage();
    } else if (which.indexOf("area:") === 0) {
        built = buildAreaPage(which.substring("area:".length));
    } else if (which.indexOf("artist-albums:") === 0) {
        built = buildArtistAlbumsPage(trimText(which.substring("artist-albums:".length)), next);
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
