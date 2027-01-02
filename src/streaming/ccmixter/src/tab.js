load("common.js");

var PAGE_SIZE = 25;

function sectionFromQuery(title, layout, params, moreInput) {
    var wrap = ccmixterQuery(params);
    if (wrap.failure) return { failure: wrap.failure };
    var items = collectPlayableCards(wrap.data, null, 20);
    if (!items.length) return { empty: true };
    var section = {
        title: title,
        layout: layout,
        items: items
    };
    if (moreInput) {
        section.more = { script: "tab", input: moreInput };
    }
    return { section: section };
}

function buildDiscoverPage(offset) {
    if (offset > 0) {
        return { page: { items: [], next: null } };
    }
    var sections = [];
    var failures = [];

    var picks = sectionFromQuery("Editor's Picks", "shelf", {
        tags: "editorial_pick",
        sort: "date",
        ord: "desc",
        limit: 12
    }, "more:picks");
    if (picks.section) sections.push(picks.section);
    if (picks.failure) failures.push(picks.failure);

    var remixes = sectionFromQuery("Top Remixes", "list", {
        tags: "remix",
        sort: "rank",
        ord: "desc",
        limit: 10
    }, "remixes");
    if (remixes.section) sections.push(remixes.section);
    if (remixes.failure) failures.push(remixes.failure);

    var inst = sectionFromQuery("Instrumental & Chill", "shelf", {
        tags: "instrumental",
        sort: "rank",
        ord: "desc",
        limit: 12
    }, "more:instrumental");
    if (inst.section) sections.push(inst.section);
    if (inst.failure) failures.push(inst.failure);

    if (!sections.length && failures.length) {
        return { failure: failures[0] };
    }
    return {
        page: sections.length ? { sections: sections, next: null } : { items: [], next: null }
    };
}

var LIST_TABS = {
    "top": { sort: "rank", ord: "desc", ranked: true },
    "latest": { sort: "date", ord: "desc", ranked: false },
    "remixes": { tags: "remix", sort: "rank", ord: "desc", ranked: false },
    "more:picks": { tags: "editorial_pick", sort: "date", ord: "desc", ranked: false },
    "more:instrumental": { tags: "instrumental", sort: "rank", ord: "desc", ranked: false }
};

function buildListTab(which, offset, inputNext) {
    var cfg = LIST_TABS[which];
    var params = {
        sort: cfg.sort,
        ord: cfg.ord
    };
    if (cfg.tags) params.tags = cfg.tags;

    var res = fetchPagedTracks(params, offset, PAGE_SIZE, inputNext, null);
    if (res.failure) return { failure: res.failure };

    var page = {
        items: res.items,
        next: res.next
    };
    if (cfg.ranked) {
        page.rank = true;
    }
    return { page: page };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    var rawNext = input.next ? trimText(input.next) : null;
    var offset = rawNext ? (parseInt(rawNext, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var built;
    if (which === "discover") {
        built = buildDiscoverPage(offset);
    } else if (Object.prototype.hasOwnProperty.call(LIST_TABS, which)) {
        built = buildListTab(which, offset, rawNext);
    } else {
        return Response.error("Unknown ccMixter tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;
    return Response.success(built.page);
}
