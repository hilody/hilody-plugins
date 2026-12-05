// Shared YouTube Music (music.youtube.com) helpers. Loaded after common.js.
var YTM_BASE = "https://music.youtube.com";
var YTM_CLIENT_VERSION = "1.20260320.01.00";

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


// POST a browse request. `params` (a see-all endpoint's) and `continuation`
// are optional; a failure comes back as { failure } with its error kind.
function ytmRequest(body) {
    body.context = ytmContext();
    var rsp = fetch(YTM_BASE + "/youtubei/v1/browse?prettyPrint=false", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": YTM_BASE,
            "Referer": YTM_BASE + "/"
        },
        body: JSON.stringify(body)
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

function ytmBrowse(browseId, params) {
    var body = { browseId: browseId };
    if (params) body.params = params;
    return ytmRequest(body);
}

function ytmContinue(token) {
    return ytmRequest({ continuation: token });
}

// The token of the next page of a list (continuation item), or "".
function ytmContinuationToken(json) {
    var items = collectRenderers(json, "continuationItemRenderer");
    for (var i = 0; i < items.length; i++) {
        var ep = items[i].continuationEndpoint;
        var token = ep && ep.continuationCommand && ep.continuationCommand.token;
        if (token) return token;
    }
    return "";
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

function splitYtmRuns(obj) {
    if (!obj) return [];
    var parts = [];
    if (obj.runs && obj.runs.length) {
        var cur = [];
        for (var i = 0; i < obj.runs.length; i++) {
            var t = obj.runs[i] && obj.runs[i].text ? String(obj.runs[i].text) : "";
            if (/^\s*[\u2022\u00b7]\s*$/.test(t)) {
                var joined = trimText(cur.join(""));
                if (joined) parts.push(joined);
                cur = [];
            } else {
                cur.push(t);
            }
        }
        var tail = trimText(cur.join(""));
        if (tail) parts.push(tail);
        return parts;
    }
    var raw = getTextValue(obj);
    if (!raw) return [];
    var split = raw.split(/\s*[\u2022\u00b7]\s*/);
    for (var j = 0; j < split.length; j++) {
        var s = trimText(split[j]);
        if (s) parts.push(s);
    }
    return parts;
}

function firstRunText(obj) {
    var parts = splitYtmRuns(obj);
    return parts.length ? parts[0] : "";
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

function albumFromColumn(column) {
    var renderer = column && column.musicResponsiveListItemFlexColumnRenderer;
    var text = renderer && renderer.text;
    var runs = text && text.runs ? text.runs : [];
    for (var i = 0; i < runs.length; i++) {
        var endpoint = runs[i] && runs[i].navigationEndpoint;
        var browse = endpoint && endpoint.browseEndpoint;
        var cfg = browse && browse.browseEndpointContextSupportedConfigs;
        var pageType = cfg && cfg.browseEndpointContextMusicConfig && cfg.browseEndpointContextMusicConfig.pageType;
        if (pageType === "MUSIC_PAGE_TYPE_ALBUM") {
            return { id: browse.browseId || "", title: trimText(runs[i].text || getTextValue(text)) };
        }
    }
    return null;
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

    var col1Parts = columns.length > 1
        ? splitYtmRuns((columns[1].musicResponsiveListItemFlexColumnRenderer || {}).text)
        : [];
    var cleanCol1 = [];
    for (var c = 0; c < col1Parts.length; c++) {
        if (!KIND_ONLY_PART.test(col1Parts[c]) && !COUNT_ONLY_PART.test(col1Parts[c])) {
            cleanCol1.push(col1Parts[c]);
        }
    }
    var mergedCol1 = mergeArtistParts(cleanCol1);
    var artist = mergedCol1.artist;
    if (SOURCE_ONLY_PART.test(artist)) artist = "";
    var extraParts = [];
    var plays = 0;
    var albumInfo = null;

    for (var r1 = 0; r1 < mergedCol1.rest.length; r1++) {
        var p1 = parseCompactPlays(mergedCol1.rest[r1]);
        if (p1 > 0 && !plays) plays = p1;
        else extraParts.push(mergedCol1.rest[r1]);
    }

    for (var cx = 2; cx < columns.length; cx++) {
        var alb = albumFromColumn(columns[cx]);
        if (alb && alb.title) {
            if (!albumInfo) albumInfo = alb;
            continue;
        }
        var moreParts = splitYtmRuns((columns[cx].musicResponsiveListItemFlexColumnRenderer || {}).text);
        for (var mp = 0; mp < moreParts.length; mp++) {
            var parsedPlays = parseCompactPlays(moreParts[mp]);
            if (parsedPlays > 0 && !plays) {
                plays = parsedPlays;
            } else {
                extraParts.push(moreParts[mp]);
            }
        }
    }
    var channelId = columns.length > 1 ? channelIdFromColumn(columns[1]) : "";
    var extra = joinExtraParts(extraParts, artist);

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
        artists: artist ? [{ id: channelId, title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + id
    };
    if (artist) card.artist = artist;
    if (albumInfo && albumInfo.title) {
        card.album = albumInfo.title;
        if (albumInfo.id) card.albums = [{ id: albumInfo.id, title: albumInfo.title }];
    }
    if (plays > 0) card.plays = plays;
    if (extra) card.subtitle = extra;
    if (durationMs > 0) card.durationMs = durationMs;
    if (ranked) card.rank = true;
    return card;
}

// A two-row card of an artist page or its see-all pages: an album / single
// (id = the OLAK playlist album.js opens), a playlist or a video. `owner` is
// { id, title }, the artist the page belongs to. Returns null when the card
// has no id the other scripts can open.
function parseYtmTwoRow(item, owner) {
    if (!item) return null;
    var ep = item.navigationEndpoint || {};
    var title = getTextValue(item.title);
    if (!title) return null;
    var thumbs = null;
    if (item.thumbnailRenderer && item.thumbnailRenderer.musicThumbnailRenderer) {
        var tn = item.thumbnailRenderer.musicThumbnailRenderer.thumbnail;
        thumbs = tn && tn.thumbnails ? tn.thumbnails : null;
    }
    var subParts = splitYtmRuns(item.subtitle);
    var artists = [{ id: owner.id, title: owner.title }];

    var videoId = ep.watchEndpoint && ep.watchEndpoint.videoId;
    if (videoId) {
        var clean = [];
        for (var i = 0; i < subParts.length; i++) {
            if (!KIND_ONLY_PART.test(subParts[i]) && !COUNT_ONLY_PART.test(subParts[i])) {
                clean.push(subParts[i]);
            }
        }
        var artist = owner.title;
        var extraParts = clean;
        if (clean.length && !/^\d[\d.,\s]*(?:N|Tr|Tỉ|T|K|M|B)?\s*(?:lượt xem|lượt phát|views?|plays?)/i.test(clean[0])) {
            var merged = mergeArtistParts(clean);
            artist = merged.artist || owner.title;
            extraParts = merged.rest;
        }
        var trackExtra = joinExtraParts(extraParts, artist);
        var trackCard = {
            kind: "track",
            id: videoId,
            title: title,
            artist: artist,
            artists: artists,
            artworkUrl: chooseArtworkUrl(thumbs, videoId),
            webUrl: YT_BASE + "/watch?v=" + videoId
        };
        if (trackExtra) trackCard.subtitle = trackExtra;
        return trackCard;
    }

    title = stripKindPrefix(title); // albums and playlists only: tracks returned above
    var browse = ep.browseEndpoint || {};
    var browseId = browse.browseId || "";
    var cfg = browse.browseEndpointContextSupportedConfigs;
    var pageType = cfg && cfg.browseEndpointContextMusicConfig && cfg.browseEndpointContextMusicConfig.pageType;
    var cardExtra = joinExtraParts(subParts, owner.title);
    if (pageType === "MUSIC_PAGE_TYPE_ALBUM") {
        // The album's playlist id sits in the card's menu / play button.
        var m = JSON.stringify(item).match(/"playlistId":"(OLAK5uy_[A-Za-z0-9_-]+)"/);
        if (!m) return null;
        var albCard = {
            kind: "album",
            id: m[1],
            title: title,
            artist: owner.title,
            artists: artists,
            artworkUrl: chooseArtworkUrl(thumbs, m[1]),
            webUrl: YT_BASE + "/playlist?list=" + m[1]
        };
        if (cardExtra) albCard.subtitle = cardExtra;
        return albCard;
    }
    if (/^VL(PL|OLAK5uy_)/.test(browseId)) {
        var listId = browseId.replace(/^VL/, "");
        var plCard = {
            kind: "playlist",
            id: listId,
            title: title,
            artist: owner.title,
            artists: artists,
            artworkUrl: chooseArtworkUrl(thumbs, listId),
            webUrl: YT_BASE + "/playlist?list=" + listId
        };
        if (cardExtra) plCard.subtitle = cardExtra;
        return plCard;
    }
    return null;
}
