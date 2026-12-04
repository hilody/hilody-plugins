load("common.js");

var PAGE_SIZE = 20;

var TABS = {
    vocaloid: { tag: "VOCALOID", label: "VOCALOID" },
    utaite: { tag: "歌ってみた", label: "Hát lại (歌ってみた)" },
    touhou: { tag: "東方", label: "Touhou (東方)" },
    music: { category: "音楽", label: "Âm nhạc" }
};

function buildTabPage(which, offset) {
    var tab = TABS[which];
    var url = "https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search?q=" +
        encodeURIComponent(tab.tag || tab.category) +
        "&targets=tags&fields=contentId,title,lengthSeconds,thumbnailUrl,viewCounter,categoryTags,tags" +
        "&_sort=-viewCounter&_limit=" + PAGE_SIZE + "&_offset=" + offset;

    if (tab.tag) {
        url += "&filters%5Btags%5D%5B0%5D=" + encodeURIComponent(tab.tag);
    } else {
        url += "&filters%5BcategoryTags%5D%5B0%5D=" + encodeURIComponent(tab.category);
    }

    var wrap = nicoGet(url);
    if (wrap.failure) return wrap;

    var json = null;
    try {
        json = wrap.res.json();
    } catch (e) {
        return { failure: Response.error("Phản hồi NicoNico không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    var rawData = (json && Array.isArray(json.data)) ? json.data : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < rawData.length; i++) {
        var card = parseNicoSnapshotItem(rawData[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }

    return {
        page: {
            items: items,
            rank: true,
            next: rawData.length >= PAGE_SIZE ? String(offset + PAGE_SIZE) : null
        }
    };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "vocaloid") || "vocaloid";
    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    if (!TABS.hasOwnProperty(which)) {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "tab:" + which + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built = buildTabPage(which, offset);
    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
