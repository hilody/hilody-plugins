load("common.js");

var TABS = {
    recent: "Recently Added",
    frequent: "Most Played",
    starred: "Favorite Albums"
};

var PAGE_SIZE = 20;
var MAX_MORE_CARDS = 200;

function fetchAlbumCards(which, offset) {
    var params = { type: which, size: PAGE_SIZE };
    if (offset > 0) params.offset = offset;
    var res = subsonicGet("getAlbumList2.view", params);
    if (res.failure) return res;

    var albumList = res.data && res.data.albumList2 ? res.data.albumList2.album : null;
    var albums = Array.isArray(albumList) ? albumList : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < albums.length && items.length < MAX_MORE_CARDS; i++) {
        var card = parseAlbumCard(albums[i], res.baseUrl, res.auth);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return { items: items, rawCount: albums.length };
}

function buildTabPage(which) {
    var got = fetchAlbumCards(which, 0);
    if (got.failure) return got;

    var section = { title: TABS[which], layout: "shelf", items: got.items };
    if (got.items.length > 0) {
        section.more = { script: "tab.js", input: "more:" + which };
    }
    return {
        page: {
            sections: [section],
            next: null
        }
    };
}

function buildMorePage(which, next) {
    var offset = next ? (parseInt(next, 10) || 0) : 0;
    if (offset < 0) offset = 0;
    var got = fetchAlbumCards(which, offset);
    if (got.failure) return got;

    var nextToken = (got.rawCount >= PAGE_SIZE && got.items.length > 0)
        ? String(offset + PAGE_SIZE)
        : null;
    if (nextToken === next) nextToken = null;
    return {
        page: {
            items: got.items,
            next: nextToken
        }
    };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "recent") || "recent";
    var next = input.next ? trimText(input.next) : null;
    var isMore = which.indexOf("more:") === 0;
    var tabKey = isMore ? which.substring("more:".length) : which;
    if (!TABS.hasOwnProperty(tabKey)) {
        return Response.error("Invalid tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "tab:" + which + (next ? (":" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built = isMore ? buildMorePage(tabKey, next) : buildTabPage(tabKey);
    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
