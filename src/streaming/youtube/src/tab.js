load("common.js");

var YTM_BASE = "https://music.youtube.com";
var YTM_CLIENT_VERSION = "1.20260320.01.00";
var YTM_CHART_PLAYLIST = "VLPL4fGSI1pDJn4FPCRZtojwqQro5GPY6cuV"; // 100 video nhạc hàng đầu tại Việt Nam

function ytmContext() {
    return {
        client: {
            clientName: "WEB_REMIX",
            clientVersion: YTM_CLIENT_VERSION,
            hl: YT_PREFERRED_HL,
            gl: YT_PREFERRED_GL
        }
    };
}

// The topic channel only answers the plain web client.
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

function ytmBrowse(browseId) {
    var url = YTM_BASE + "/youtubei/v1/browse?prettyPrint=false";
    var rsp = fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": YTM_BASE,
            "Referer": YTM_BASE + "/"
        },
        body: JSON.stringify({ browseId: browseId, context: ytmContext() })
    });
    if (!rsp.ok) {
        // 429 and 5xx are the server's; a 4xx means the request/browse id is wrong.
        var kind = (rsp.status === 429 || rsp.status >= 500) ? ERROR_KIND.NETWORK : ERROR_KIND.UNAVAILABLE;
        return { failure: Response.error("Không tải được dữ liệu YouTube Music (HTTP " + rsp.status + ")", { kind: kind }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { failure: Response.error("Dữ liệu YouTube Music không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    return { json: json };
}

// A two-row card (new releases) carries no length. One batched get_queue call
// returns lengthText for every video id; a failure leaves the cards as they are.
function fillDurations(items) {
    var ids = [];
    for (var i = 0; i < items.length; i++) {
        if (items[i].kind === "track" && !(items[i].durationMs > 0)) ids.push(items[i].id);
    }
    if (!ids.length) return;
    var rsp = fetch(YTM_BASE + "/youtubei/v1/music/get_queue?prettyPrint=false", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": YTM_BASE,
            "Referer": YTM_BASE + "/"
        },
        body: JSON.stringify({ videoIds: ids, context: ytmContext() })
    });
    if (!rsp.ok) return;
    var json = safeJsonParse(rsp.text());
    if (!json) return;
    var panels = collectRenderers(json, "playlistPanelVideoRenderer");
    var byId = {};
    for (var p = 0; p < panels.length; p++) {
        var ms = parseDurationMs(getTextValue(panels[p].lengthText));
        if (panels[p].videoId && ms > 0) byId[panels[p].videoId] = ms;
    }
    for (var k = 0; k < items.length; k++) {
        if (byId[items[k].id]) items[k].durationMs = byId[items[k].id];
    }
}

function firstRunText(obj) {
    var text = getTextValue(obj);
    if (text) return text;
    var runs = obj && obj.runs ? obj.runs : [];
    var out = [];
    for (var i = 0; i < runs.length; i++) {
        if (runs[i] && runs[i].text && runs[i].text !== " • ") out.push(runs[i].text);
    }
    return trimText(out.join(""));
}

function channelIdFromColumn(column) {
    var renderer = column && column.musicResponsiveListItemFlexColumnRenderer;
    var text = renderer && renderer.text;
    var runs = text && text.runs ? text.runs : [];
    for (var i = 0; i < runs.length; i++) {
        var endpoint = runs[i] && runs[i].navigationEndpoint;
        var browse = endpoint && endpoint.browseEndpoint;
        if (browse && browse.browseId && browse.browseEndpointContextSupportedConfigs) {
            return browse.browseId;
        }
    }
    return "";
}

function parseResponsiveListItem(item, ranked) {
    if (!item) return null;
    var json = JSON.stringify(item);
    var videoMatch = json.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
    if (!videoMatch) return null;
    var id = videoMatch[1];

    var columns = item.flexColumns || [];
    var title = columns.length ? firstRunText((columns[0].musicResponsiveListItemFlexColumnRenderer || {}).text) : "";
    if (!title) return null;
    var artist = columns.length > 1 ? firstRunText((columns[1].musicResponsiveListItemFlexColumnRenderer || {}).text) : "";
    if (!artist) artist = "YouTube Music";
    var channelId = columns.length > 1 ? channelIdFromColumn(columns[1]) : "";

    var durationMs = 0;
    var fixed = item.fixedColumns || [];
    var fixedText = fixed.length
        ? (fixed[0].musicResponsiveListItemFixedColumnRenderer || {}).text
        : null;
    if (fixedText) durationMs = parseDurationMs(getTextValue(fixedText));
    var thumbs = null;
    if (item.thumbnail && item.thumbnail.musicThumbnailRenderer) {
        var tn = item.thumbnail.musicThumbnailRenderer.thumbnail;
        thumbs = tn && tn.thumbnails ? tn.thumbnails : null;
    }
    var artworkUrl = chooseArtworkUrl(thumbs, id);

    var card = {
        kind: "track",
        id: id,
        title: title,
        subtitle: artist,
        artist: artist,
        artists: [{ id: channelId, title: artist }],
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + id
    };
    if (durationMs > 0) card.durationMs = durationMs;
    if (ranked) card.rank = true;
    return card;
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
    var artist = firstRunText(item.subtitle) || "YouTube Music";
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
            subtitle: artist,
            artist: artist,
            artists: [{ id: "", title: artist }],
            artworkUrl: artworkUrl,
            webUrl: YT_BASE + "/playlist?list=" + playlistId
        };
        return albumCard;
    }
    return {
        kind: "track",
        id: videoId,
        title: title,
        subtitle: artist,
        artist: artist,
        artists: [{ id: "", title: artist }],
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + videoId
    };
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

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "discover") || "discover";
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
