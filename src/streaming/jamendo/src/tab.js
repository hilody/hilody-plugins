load("common.js");

var PAGE_SIZE = 20;

function collectTracks(rawList, out) {
    for (var i = 0; i < rawList.length; i++) {
        var card = parseJamendoTrack(rawList[i]);
        if (card) out.push(card);
    }
    return out;
}

function sectionFromTracks(title, layout, params) {
    var wrap = jamendoGet("tracks/", params);
    if (wrap.failure || !wrap.json || !Array.isArray(wrap.json.results)) return null;
    var items = collectTracks(wrap.json.results, []);
    if (!items.length) return null;
    return { title: title, layout: layout, items: items };
}

function buildDiscoverPage() {
    var quality = getAudioQuality();
    var sections = [];

    var hot = sectionFromTracks("Thịnh hành trong tuần (Jamendo Hot)", "grid", {
        order: "popularity_week",
        limit: 10,
        audioformat: quality
    });
    if (hot) sections.push(hot);

    var acoustic = sectionFromTracks("Acoustic & Indie chọn lọc", "list", {
        fuzzytags: "acoustic",
        order: "popularity_month",
        limit: 8,
        audioformat: quality
    });
    if (acoustic) sections.push(acoustic);

    var chill = sectionFromTracks("Chillout & Thư giãn", "grid", {
        fuzzytags: "chillout",
        order: "popularity_total",
        limit: 8,
        audioformat: quality
    });
    if (chill) sections.push(chill);

    return { sections: sections, next: null };
}

var TAB_ORDER = {
    trending: "popularity_week",
    "new": "releasedate_desc"
};

function buildListPage(which, offset) {
    var wrap = jamendoGet("tracks/", {
        order: TAB_ORDER[which],
        limit: PAGE_SIZE,
        offset: offset,
        audioformat: getAudioQuality()
    });
    if (wrap.failure) return { failure: wrap.failure };

    var rawTracks = (wrap.json && Array.isArray(wrap.json.results)) ? wrap.json.results : [];
    var items = collectTracks(rawTracks, []);
    var page = {
        items: items,
        next: rawTracks.length >= PAGE_SIZE ? String(offset + PAGE_SIZE) : null
    };
    if (which === "trending") page.rank = true;
    return { page: page };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    var offset = input.next ? (parseInt(input.next, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var cacheKey = "tab:" + which + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built;
    if (which === "discover") {
        built = { page: buildDiscoverPage() };
    } else if (TAB_ORDER.hasOwnProperty(which)) {
        built = buildListPage(which, offset);
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
