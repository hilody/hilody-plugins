load("common.js");
load("ytm.js");

var YTM_CHART_PLAYLIST = "VLPL4fGSI1pDJn4FPCRZtojwqQro5GPY6cuV"; // 100 video nhạc hàng đầu tại Việt Nam

function webContext() {
    return {
        client: {
            clientName: "WEB",
            clientVersion: "2.20260320.01.00",
            hl: YT_PREFERRED_HL,
            gl: YT_PREFERRED_GL
        }
    };
}
function parseTwoRowItem(item) {
    if (!item) return null;
    var ep = item.navigationEndpoint || {};
    var videoId = ep.watchEndpoint && ep.watchEndpoint.videoId;
    // An album (or playlist) row has no videoId: its browse endpoint names the
    // browse id, and a "VL"-prefixed one is the playlist id album.js reads.
    var browseId = ep.browseEndpoint && ep.browseEndpoint.browseId;
    var isAlbum = !videoId && typeof browseId === "string" && /^(VL|PL|OLAK5uy_)/.test(browseId);
    if (!videoId && !isAlbum) return null;
    var playlistId = isAlbum ? browseId.replace(/^VL/, "") : "";

    var title = getTextValue(item.title) || "Không có tiêu đề";
    if (isAlbum) title = stripKindPrefix(title);
    var rawParts = splitYtmRuns(item.subtitle);
    var cleanParts = [];
    for (var p = 0; p < rawParts.length; p++) {
        if (!KIND_ONLY_PART.test(rawParts[p]) && !COUNT_ONLY_PART.test(rawParts[p])) {
            cleanParts.push(rawParts[p]);
        }
    }
    var artist = cleanParts.length ? cleanParts[0] : "";
    if (SOURCE_ONLY_PART.test(artist)) artist = "";
    var extra = joinExtraParts(cleanParts.slice(1), artist);
    var thumbs = null;
    if (item.thumbnailRenderer && item.thumbnailRenderer.musicThumbnailRenderer) {
        var tn = item.thumbnailRenderer.musicThumbnailRenderer.thumbnail;
        thumbs = tn && tn.thumbnails ? tn.thumbnails : null;
    }
    var artworkUrl = chooseArtworkUrl(thumbs, videoId || playlistId);
    if (isAlbum) {
        var albumCard = {
            kind: "album",
            id: playlistId,
            title: title,
            artworkUrl: artworkUrl,
            webUrl: YT_BASE + "/playlist?list=" + playlistId
        };
        if (artist) {
            albumCard.artist = artist;
            albumCard.artists = [{ id: "", title: artist }];
        }
        if (extra) albumCard.subtitle = extra;
        return albumCard;
    }
    var trackArtist = artist || "YouTube Music";
    var trackCard = {
        kind: "track",
        id: videoId,
        title: title,
        artist: trackArtist,
        artists: [{ id: "", title: trackArtist }],
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + videoId
    };
    if (extra) trackCard.subtitle = extra;
    return trackCard;
}

function collectCards(root, rendererKey, parser, ranked, limit) {
    var renderers = collectRenderers(root, rendererKey);
    var items = [];
    var seen = {};
    for (var i = 0; i < renderers.length && (!limit || items.length < limit); i++) {
        var card = parser(renderers[i], ranked);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return items;
}

function buildDiscoverPage() {
    var rsp = fetch(YT_BASE + "/youtubei/v1/browse?prettyPrint=false", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": YT_BASE,
            "Referer": YT_BASE + "/"
        },
        body: JSON.stringify({
            browseId: "UC-9-kyTW8ZkZNDHQJ6FgpwQ", // YouTube Music Topic
            context: webContext()
        })
    });

    if (!rsp.ok) {
        return { failure: Response.error("Không tải được trang chủ YouTube (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { failure: Response.error("Dữ liệu trang chủ YouTube không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    var sections = [];
    var richSections = collectRenderers(json, "richSectionRenderer");
    for (var i = 0; i < richSections.length; i++) {
        var shelf = richSections[i].content ? richSections[i].content.richShelfRenderer : null;
        if (!shelf) continue;

        var title = getTextValue(shelf.title) || "Nổi bật";
        var contents = shelf.contents || [];
        var items = [];
        var seen = {};
        for (var j = 0; j < contents.length; j++) {
            var lockup = contents[j].richItemRenderer && contents[j].richItemRenderer.content
                ? contents[j].richItemRenderer.content.lockupViewModel
                : null;
            if (!lockup) continue;
            var card = parseCardFromLockup(lockup);
            if (card && !seen[card.id]) {
                seen[card.id] = true;
                items.push(card);
            }
        }
        if (items.length > 0) {
            sections.push({ title: title, layout: i === 0 ? "list" : "shelf", items: items });
        }
    }

    if (!sections.length) {
        var parsed = parseCardsFromInitialData(json);
        if (parsed.items.length > 0) {
            sections.push({ title: "Thịnh hành âm nhạc", layout: "list", items: parsed.items.slice(0, 20) });
        }
    }

    // Nothing usable is a failed page (an error with its kind), not a blank tab.
    if (!sections.length) {
        return { failure: Response.error("Trang khám phá YouTube Music không có nội dung", { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    return { page: { sections: sections, next: null } };
}

function buildChartPage() {
    var chartWrap = ytmBrowse(YTM_CHART_PLAYLIST);
    if (chartWrap.failure) return chartWrap;

    var items = collectCards(chartWrap.json, "musicResponsiveListItemRenderer", parseResponsiveListItem, true, 100);
    if (!items.length) {
        return { failure: Response.error("Bảng xếp hạng YouTube Music không có dữ liệu", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: items, rank: true, next: null } };
}

function buildNewReleasePage() {
    var wrap = ytmBrowse("FEmusic_new_releases");
    if (wrap.failure) return wrap;

    var items = collectCards(wrap.json, "musicTwoRowItemRenderer", parseTwoRowItem, false, 30);
    if (!items.length) {
        return { failure: Response.error("Danh sách video nhạc mới đang trống", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    fillDurations(items);
    return { page: { items: items, next: null } };
}

// "See all" of an artist page shelf. `which` is the JSON string artist.js put in
// the section's `more.input`: { b: browseId, p: params, a: { id, title } }.
// `next` is the continuation token of the previous page.
function buildMorePage(which, next) {
    var spec = safeJsonParse(which);
    var owner = spec && spec.a;
    if (!spec || typeof spec.b !== "string" || !spec.b || spec.b.length > 300
        || (spec.p && typeof spec.p !== "string") || !owner
        || typeof owner.id !== "string" || typeof owner.title !== "string") {
        return { failure: Response.error("Tab không hợp lệ", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var wrap = next ? ytmContinue(next) : ytmBrowse(spec.b, spec.p || "");
    if (wrap.failure) return wrap;

    var items = [];
    var seen = {};
    var rows = collectRenderers(wrap.json, "musicResponsiveListItemRenderer");
    for (var i = 0; i < rows.length; i++) {
        var song = parseResponsiveListItem(rows[i], false);
        if (!song || seen[song.id]) continue;
        // The list belongs to the artist whose page opened it.
        song.artists = [{ id: owner.id, title: owner.title }];
        seen[song.id] = true;
        items.push(song);
    }
    var cards = collectRenderers(wrap.json, "musicTwoRowItemRenderer");
    for (var j = 0; j < cards.length; j++) {
        var card = parseYtmTwoRow(cards[j], owner);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        items.push(card);
    }
    if (!items.length) {
        return { failure: Response.error("Danh sách trống", { kind: ERROR_KIND.UNAVAILABLE }) };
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
        if (more.failure) return more.failure;
        return Response.success(more.page);
    }
    var cacheKey = "tab:" + which;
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

    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
