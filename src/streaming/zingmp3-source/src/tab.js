load("common.js");

function buildDiscoverPage() {
    var res = zingGet("/page/get/home", { page: "1", segment: "1", count: "30" });
    if (res.failure) {
        return { failure: res.failure };
    }

    var rawSections = res.data && Array.isArray(res.data.items) ? res.data.items : [];
    var sections = [];

    for (var i = 0; i < rawSections.length; i++) {
        var s = rawSections[i];
        if (!s || !s.title || !Array.isArray(s.items) || s.items.length === 0) continue;

        var items = [];
        var layout = "shelf";

        if (s.sectionType === "newReleaseChart" || s.sectionType === "song") {
            layout = "list";
            for (var j = 0; j < s.items.length; j++) {
                var tCard = parseTrackCard(s.items[j]);
                if (tCard) items.push(tCard);
            }
        } else if (s.sectionType === "playlist" || s.sectionType === "album") {
            layout = "shelf";
            for (var k = 0; k < s.items.length; k++) {
                var pCard = parsePlaylistCard(s.items[k]);
                if (pCard) items.push(pCard);
            }
        }

        if (items.length > 0) {
            sections.push({
                title: s.title,
                layout: layout,
                items: items
            });
        }
    }

    // No usable section is a failed page, not an empty one: the app shows an
    // error with its kind instead of a blank tab.
    if (!sections.length) {
        return { failure: Response.error("Zing MP3 không trả về nội dung khám phá", { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    return { page: { sections: sections, next: null } };
}

function buildChartPage() {
    var res = zingGet("/page/get/chart-home", {});
    if (res.failure) {
        return { failure: res.failure };
    }
    var rawItems = res.data && res.data.RTChart && Array.isArray(res.data.RTChart.items)
        ? res.data.RTChart.items
        : [];
    var items = [];
    for (var i = 0; i < rawItems.length; i++) {
        var card = parseTrackCard(rawItems[i]);
        if (card) items.push(card);
    }
    if (!items.length) {
        return { failure: Response.error("Bảng xếp hạng Zing MP3 đang trống", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, rank: true, next: null } };
}

function buildNewReleasePage() {
    var res = zingGet("/page/get/newrelease-chart", {});
    if (res.failure) {
        return { failure: res.failure };
    }
    var rawItems = res.data && Array.isArray(res.data.items) ? res.data.items : [];
    var items = [];
    for (var i = 0; i < rawItems.length; i++) {
        var card = parseTrackCard(rawItems[i]);
        if (card) items.push(card);
    }
    if (!items.length) {
        return { failure: Response.error("Danh sách nhạc mới của Zing MP3 đang trống", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, next: null } };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    var next = input.next ? trimText(input.next) : null;
    var cacheKey = "tab:" + which + ":" + (next || "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built;
    if (which === "discover") {
        built = buildDiscoverPage();
    } else if (which === "chart") {
        built = buildChartPage();
    } else if (which === "new") {
        built = buildNewReleasePage();
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) {
        return built.failure;
    }

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
