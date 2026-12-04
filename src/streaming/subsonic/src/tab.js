load("common.js");

var TABS = {
    recent: "Mới thêm gần đây",
    frequent: "Nghe nhiều nhất",
    starred: "Album yêu thích"
};

function buildTabPage(which) {
    var res = subsonicGet("getAlbumList2.view", { type: which, size: 20 });
    if (res.failure) return res;

    var albumList = res.data && res.data.albumList2 ? res.data.albumList2.album : null;
    var albums = Array.isArray(albumList) ? albumList : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < albums.length; i++) {
        var card = parseAlbumCard(albums[i], res.baseUrl, res.auth);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    return {
        page: {
            sections: [{ title: TABS[which], layout: "shelf", items: items }],
            next: null
        }
    };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "recent") || "recent";
    if (!TABS.hasOwnProperty(which)) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "tab:" + which;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built = buildTabPage(which);
    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
