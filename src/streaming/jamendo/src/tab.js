load("common.js");

var PAGE_SIZE = 20;

function collectTracks(rawList, out) {
    for (var i = 0; i < rawList.length; i++) {
        var card = parseJamendoTrack(rawList[i]);
        if (card) out.push(card);
    }
    return out;
}

// One section of the discover page. `failure` is kept so the caller can tell
// "this section failed" from "this section is empty".
function sectionFromTracks(title, layout, params) {
    var wrap = jamendoGet("tracks/", params);
    if (wrap.failure) return { failure: wrap.failure };
    if (!wrap.json || !Array.isArray(wrap.json.results)) {
        return { failure: Response.error("Jamendo trả về dữ liệu không đúng định dạng", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var items = collectTracks(wrap.json.results, []);
    if (!items.length) return { empty: true };
    return { section: { title: title, layout: layout, items: items } };
}

// The three discover sections are one page; `offset` past 0 has nothing more.
function buildDiscoverPage(offset) {
    if (offset > 0) {
        return { page: { sections: [], next: null } };
    }
    var quality = getAudioQuality();
    var sections = [];
    var failures = [];

    var hot = sectionFromTracks("Thịnh hành trong tuần (Jamendo Hot)", "shelf", {
        order: "popularity_week",
        limit: 10,
        audioformat: quality
    });
    if (hot.section) sections.push(hot.section);
    if (hot.failure) failures.push(hot.failure);

    var acoustic = sectionFromTracks("Acoustic & Indie chọn lọc", "list", {
        fuzzytags: "acoustic",
        order: "popularity_month",
        limit: 8,
        audioformat: quality
    });
    if (acoustic.section) sections.push(acoustic.section);
    if (acoustic.failure) failures.push(acoustic.failure);

    var chill = sectionFromTracks("Chillout & Thư giãn", "shelf", {
        fuzzytags: "chillout",
        order: "popularity_total",
        limit: 8,
        audioformat: quality
    });
    if (chill.section) sections.push(chill.section);
    if (chill.failure) failures.push(chill.failure);

    // Every request failed: that is an error, not an empty success.
    if (!sections.length && failures.length) {
        return { failure: failures[0] };
    }
    // A partial failure is not cached: the caller sets `cacheable: false`.
    return {
        page: { sections: sections, next: null },
        cacheable: failures.length === 0
    };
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
    return { page: page, cacheable: true };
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
        built = buildDiscoverPage(offset);
    } else if (TAB_ORDER.hasOwnProperty(which)) {
        built = buildListPage(which, offset);
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    if (built.cacheable !== false) {
        cacheSet(cacheKey, built.page, 300000);
    }
    return Response.success(built.page);
}
