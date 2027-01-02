load("common.js");
load("ytm.js");

var YTM_CHART_PLAYLISTS = {
    ZZ: "VLPL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM", // Global
    US: "VLPL4fGSI1pDJn69On1f-8NAvX_CYlx7QyZc", // United States
    GB: "VLPL4fGSI1pDJn688ebB8czINn0_nov50e3A", // United Kingdom
    JP: "VLPL4fGSI1pDJn5FhDrWnRp2NLzJCoPliNgT", // Japan
    KR: "VLPL4fGSI1pDJn5S09aId3dUGp40ygUqmPGc", // South Korea
    VN: "VLPL4fGSI1pDJn4FPCRZtojwqQro5GPY6cuV", // Vietnam
    CA: "VLPL4fGSI1pDJn4IeWA7bBJYh__qgOCRMkIh", // Canada
    AU: "VLPL4fGSI1pDJn44PMHPLYatj8rta8WYtZ8_", // Australia
    DE: "VLPL4fGSI1pDJn4X-OicSCOy-dChXWdTgziQ", // Germany
    FR: "VLPL4fGSI1pDJn50iCQRUVmgUjOrCggCQ9nR", // France
    ES: "VLPL4fGSI1pDJn4jhQB4kb9M36dvVmJQPt4T", // Spain
    BR: "VLPL4fGSI1pDJn4Gs2meaJRo9O8PNYvhjHIg", // Brazil
    MX: "VLPL4fGSI1pDJn5cDciLg1q9tabl7gzBZWOp", // Mexico
    IN: "VLPL4fGSI1pDJn40WjZ6utkIuj2rNg-7iGsq", // India
    ID: "VLPL4fGSI1pDJn5QPpj0R4vVgRWk8sSq549G", // Indonesia
    TH: "VLPL4fGSI1pDJn5J-6eohuDgVr8lTdRpcVQo", // Thailand
    TW: "VLPL4fGSI1pDJn4eKyK8APGwl0S0wgyHvQyU"  // Taiwan
};

function buildDiscoverPage() {
    var wrap = ytmBrowse("FEmusic_home");
    if (wrap.failure) return wrap;
    var sections = shelfSections(wrap.json);
    // The first answer holds two or three shelves; the rest comes by continuation.
    for (var i = 0; i < 2; i++) {
        var token = ytmContinuationToken(wrap.json);
        if (!token) break;
        wrap = ytmContinue(token);
        if (wrap.failure) break;
        sections = sections.concat(shelfSections(wrap.json));
    }
    return sectionsPage(sections.slice(0, 16));
}

function sectionsPage(sections) {
    if (!sections.length) {
        return { failure: Response.error("YouTube Music sent an empty page", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { sections: sections, next: null } };
}

function buildChartPage() {
    var wrap = ytmBrowse(YTM_CHART_PLAYLISTS[getChartRegion()] || YTM_CHART_PLAYLISTS.ZZ);
    if (wrap.failure) return wrap;
    var rows = collectRenderers(wrap.json, "musicResponsiveListItemRenderer");
    var items = [];
    var seen = {};
    for (var i = 0; i < rows.length && items.length < 100; i++) {
        var card = parseResponsiveListItem(rows[i], true);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        items.push(card);
    }
    if (!items.length) {
        return { failure: Response.error("YouTube Music chart has no data", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, rank: true, next: null } };
}

function buildNewPage() {
    var wrap = ytmBrowse("FEmusic_explore");
    return wrap.failure ? wrap : sectionsPage(shelfSections(wrap.json));
}

var MAX_MORE_PAGE_CARDS = 200;

// "See all" of a YouTube / YouTube Music shelf. `which` is the JSON string
// moreCall put in the section's `more.input`: { b: browseId, p: params, a?: { id, title }, v?: visitorData }.
// `next` is the continuation token of the previous page.
function buildMorePage(which, next) {
    var spec = safeJsonParse(which);
    if (!spec || typeof spec.b !== "string" || !spec.b || spec.b.length > 300
        || (spec.p != null && typeof spec.p !== "string")
        || (spec.v != null && (typeof spec.v !== "string" || spec.v.length > 300))) {
        return { failure: Response.error("Invalid tab", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var owner = null;
    if (spec.a != null) {
        if (typeof spec.a !== "object" || typeof spec.a.id !== "string" || typeof spec.a.title !== "string") {
            return { failure: Response.error("Invalid tab", { kind: ERROR_KIND.UNAVAILABLE }) };
        }
        owner = spec.a;
    }
    // Only legacy targets carry a visitor. Never forward it across sign-in.
    var visitorData = spec.v || "";
    if (visitorData && usingWebSession()) {
        var origin = ytmBrowse(owner ? owner.id : spec.b);
        visitorData = origin.json && origin.json.responseContext && origin.json.responseContext.visitorData || "";
    }
    var wrap = next ? ytmContinue(next, visitorData) : ytmBrowse(spec.b, spec.p || "", visitorData);
    if (wrap.failure) return wrap;

    var items = [];
    var seen = {};
    var rows = collectRenderers(wrap.json, "musicResponsiveListItemRenderer");
    for (var i = 0; i < rows.length && items.length < MAX_MORE_PAGE_CARDS; i++) {
        var song = parseResponsiveListItem(rows[i], false);
        if (!song || seen[song.id]) continue;
        if (owner) {
            // The list belongs to the artist whose page opened it.
            song.artists = artistsOnOwnerPage(song, owner);
            if (!song.artist && owner.title) song.artist = owner.title;
        }
        if (song.kind === "track" && !song.artist) continue;
        seen[song.id] = true;
        items.push(song);
    }
    var cards = collectRenderers(wrap.json, "musicTwoRowItemRenderer");
    for (var j = 0; j < cards.length && items.length < MAX_MORE_PAGE_CARDS; j++) {
        var card = parseYtmTwoRow(cards[j], owner);
        if (!card || seen[card.id]) continue;
        if (card.kind === "track" && !card.artist) continue;
        seen[card.id] = true;
        items.push(card);
    }
    if (!items.length) {
        return { failure: Response.error("Empty list", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    fillDurations(items);
    var token = ytmContinuationToken(wrap.json);
    return { page: { items: items, next: token && token !== next ? token : null } };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    if (which.charAt(0) === "{") {
        var more = buildMorePage(which, trimText(input.next || ""));
        return more.failure || Response.success(more.page);
    }
    var build = { discover: buildDiscoverPage, chart: buildChartPage, "new": buildNewPage }[which];
    if (!build) return Response.error("Invalid tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });

    var cacheKey = "tab:" + which + ":" + getChartRegion();
    var cached = cacheGet(cacheKey);
    if (cached) return Response.success(cached);
    var built = build();
    if (built.failure) return built.failure;
    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
