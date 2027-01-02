load("common.js");

var PAGE_SIZE = 20;
var MAX_MORE_CARDS = 200;

function collectTracks(rawList, out) {
    var seen = {};
    for (var i = 0; i < rawList.length && out.length < MAX_MORE_CARDS; i++) {
        var card = parseJamendoTrack(rawList[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            out.push(card);
        }
    }
    return out;
}

// One section of the discover page. `failure` is kept so the caller can tell
// "this section failed" from "this section is empty".
function sectionFromTracks(title, layout, params, moreInput) {
    var wrap = jamendoGet("tracks/", params);
    if (wrap.failure) return { failure: wrap.failure };
    if (!wrap.json || !Array.isArray(wrap.json.results)) {
        return { failure: Response.error("Jamendo returned an invalid response format", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var items = collectTracks(wrap.json.results, []);
    if (!items.length) return { empty: true };
    var section = { title: title, layout: layout, items: items };
    if (moreInput) {
        section.more = { script: "tab.js", input: moreInput };
    }
    return { section: section };
}

// The three discover sections are one page; `offset` past 0 has nothing more.
function buildDiscoverPage(offset) {
    if (offset > 0) {
        return { page: { items: [], next: null } };
    }
    var quality = getAudioQuality();
    var sections = [];
    var failures = [];

    var hot = sectionFromTracks("Trending This Week (Jamendo Hot)", "shelf", {
        order: "popularity_week",
        limit: 10,
        audioformat: quality
    }, "trending");
    if (hot.section) sections.push(hot.section);
    if (hot.failure) failures.push(hot.failure);

    var acoustic = sectionFromTracks("Selected Acoustic & Indie", "list", {
        fuzzytags: "acoustic",
        order: "popularity_month",
        limit: 8,
        audioformat: quality
    });
    if (acoustic.section) sections.push(acoustic.section);
    if (acoustic.failure) failures.push(acoustic.failure);

    var chill = sectionFromTracks("Chillout & Relax", "shelf", {
        fuzzytags: "chillout",
        order: "popularity_total",
        limit: 8,
        audioformat: quality
    }, "more:chillout");
    if (chill.section) sections.push(chill.section);
    if (chill.failure) failures.push(chill.failure);

    // Every request failed: that is an error, not an empty success.
    if (!sections.length && failures.length) {
        return { failure: failures[0] };
    }
    // A partial failure is not cached: the caller sets `cacheable: false`.
    return {
        page: sections.length ? { sections: sections, next: null } : { items: [], next: null },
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
        next: (rawTracks.length >= PAGE_SIZE && items.length > 0) ? String(offset + PAGE_SIZE) : null
    };
    if (which === "trending") page.rank = true;
    return { page: page, cacheable: true };
}

function buildChilloutMorePage(offset, inputNext) {
    var wrap = jamendoGet("tracks/", {
        fuzzytags: "chillout",
        order: "popularity_total",
        limit: PAGE_SIZE,
        offset: offset,
        audioformat: getAudioQuality()
    });
    if (wrap.failure) return { failure: wrap.failure };
    if (!wrap.json || !Array.isArray(wrap.json.results)) {
        return { failure: Response.error("Jamendo returned an invalid response format", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var rawTracks = wrap.json.results;
    var items = collectTracks(rawTracks, []);
    if (!items.length && offset === 0) {
        return { failure: Response.error("Jamendo returned an empty list", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var nextToken = (rawTracks.length >= PAGE_SIZE && items.length > 0) ? String(offset + PAGE_SIZE) : null;
    if (nextToken === inputNext) nextToken = null;
    return { page: { items: items, next: nextToken }, cacheable: true };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    var rawNext = input.next ? trimText(input.next) : null;
    var offset = rawNext ? (parseInt(rawNext, 10) || 0) : 0;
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
    } else if (which === "more:chillout") {
        built = buildChilloutMorePage(offset, rawNext);
    } else {
        return Response.error("Invalid tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    if (built.cacheable !== false) {
        cacheSet(cacheKey, built.page, 300000);
    }
    return Response.success(built.page);
}
