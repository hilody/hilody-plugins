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
            var section = {
                title: s.title,
                layout: layout,
                items: items
            };
            if (layout === "shelf" && (s.sectionId === "h100" || s.link === "/top100")) {
                section.more = { script: "tab.js", input: "top100" };
            }
            sections.push(section);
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

var MAX_MORE_CARDS = 200;

function buildTop100Page() {
    var res = zingGet("/page/get/top-100", {});
    if (res.failure) {
        return { failure: res.failure };
    }
    var groups = Array.isArray(res.data) ? res.data : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < groups.length && items.length < MAX_MORE_CARDS; i++) {
        var gItems = groups[i] && Array.isArray(groups[i].items) ? groups[i].items : [];
        for (var j = 0; j < gItems.length && items.length < MAX_MORE_CARDS; j++) {
            var card = parsePlaylistCard(gItems[j]);
            if (card && !seen[card.id]) {
                seen[card.id] = true;
                items.push(card);
            }
        }
    }
    if (!items.length) {
        return { failure: Response.error("Danh sách Top 100 của Zing MP3 đang trống", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, next: null } };
}

function buildArtistPlaylistsPage(artistId, next) {
    if (!artistId) {
        return { failure: Response.error("Thiếu mã nghệ sĩ", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var page = next ? (parseInt(next, 10) || 1) : 1;
    if (page < 1) page = 1;
    var res = zingGet("/playlist/get/list", { id: artistId, type: "artist", page: page, count: 20 });
    if (res.failure) {
        return { failure: res.failure };
    }
    var rawItems = res.data && Array.isArray(res.data.items) ? res.data.items : [];
    var items = [];
    var seen = {};
    for (var i = 0; i < rawItems.length && items.length < MAX_MORE_CARDS; i++) {
        var card = parsePlaylistCard(rawItems[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    if (!items.length && page === 1) {
        return { failure: Response.error("Nghệ sĩ chưa có tuyển tập nào trên Zing MP3", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var nextToken = (res.data && res.data.hasMore && items.length > 0) ? String(page + 1) : null;
    if (nextToken === next) nextToken = null;
    return { page: { items: items, next: nextToken } };
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
    var next = input.next ? trimText(input.next) : null;
    var cacheKey = "tab2:" + which + ":" + (next || "");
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
    } else if (which === "top100") {
        built = buildTop100Page();
    } else if (which.indexOf("artist-playlists:") === 0) {
        built = buildArtistPlaylistsPage(trimText(which.substring("artist-playlists:".length)), next);
    } else {
        return Response.error("Tab không hợp lệ: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) {
        return built.failure;
    }

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
