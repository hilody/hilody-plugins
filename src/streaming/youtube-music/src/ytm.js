// Shared YouTube Music (music.youtube.com) helpers. Loaded after common.js.
var CARD_BASE = IS_MUSIC_SOURCE ? YTM_BASE : YT_BASE;
var YTM_CLIENT_VERSION = "1.20260320.01.00";
var YTM_VISITOR_CACHE_KEY = "ytm:vd";
var YTM_VISITOR_TTL_MS = 6 * 60 * 60 * 1000;
var _ytmVisitorData = "";

function getYtmVisitorData(override) {
    if (typeof override === "string" && override) return override;
    if (_ytmVisitorData) return _ytmVisitorData;
    var cached = readVisitor(YTM_VISITOR_CACHE_KEY);
    if (typeof cached === "string" && cached) {
        _ytmVisitorData = cached;
        return cached;
    }
    return "";
}

function saveYtmVisitorData(json) {
    if (usingWebSession()) return;
    var vd = json && json.responseContext && json.responseContext.visitorData;
    if (typeof vd !== "string" || !vd) return;
    // Do not overwrite/seed the session visitorData from an empty messageRenderer error page.
    if (collectRenderers(json, "messageRenderer").length) return;
    _ytmVisitorData = vd;
    saveVisitor(YTM_VISITOR_CACHE_KEY, vd, YTM_VISITOR_TTL_MS);
}

function ytmContext(visitorData) {
    var client = {
        clientName: "WEB_REMIX",
        clientVersion: YTM_CLIENT_VERSION,
        hl: YT_PREFERRED_HL,
        gl: getYoutubeGl()
    };
    var vd = getYtmVisitorData(visitorData);
    if (vd) client.visitorData = vd;
    return { client: client };
}


// POST a YouTube Music innertube request (`endpoint` defaults to "browse").
// A failure comes back as { failure } with its error kind.
function ytmRequest(body, endpoint, visitorData) {
    var vd = getYtmVisitorData(visitorData);
    body.context = ytmContext(vd);
    var ep = endpoint || "browse";
    var headers = {
        "Content-Type": "application/json",
        "Origin": YTM_BASE,
        "Referer": YTM_BASE + "/"
    };
    if (vd) headers["X-Goog-Visitor-Id"] = vd;
    var rsp = fetch(YTM_BASE + "/youtubei/v1/" + ep + "?prettyPrint=false", {
        method: "POST",
        headers: headers,
        body: JSON.stringify(body)
    });
    if (!rsp.ok) {
        // 429 and 5xx are the server's; a 4xx means the request/browse id is wrong.
        var kind = rsp.status === 401 ? ERROR_KIND.AUTH : (rsp.status === 429 || rsp.status >= 500) ? ERROR_KIND.NETWORK : ERROR_KIND.UNAVAILABLE;
        return { failure: Response.error("Failed to load YouTube Music data (HTTP " + rsp.status + ")", { kind: kind }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { failure: Response.error("Invalid YouTube Music response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    saveYtmVisitorData(json);
    return { json: json };
}

function ytmBrowse(browseId, params, visitorData) {
    var body = { browseId: browseId };
    if (params) body.params = params;
    return ytmRequest(body, "browse", visitorData);
}

function ytmContinue(token, visitorData) {
    return ytmRequest({ continuation: token }, "browse", visitorData);
}

function ytmNext(videoId) {
    return ytmRequest({ videoId: videoId, isAudioOnly: true }, "next");
}

// The token of the next page of a list (continuation item or legacy nextContinuationData), or "".
function ytmContinuationToken(json) {
    var items = collectRenderers(json, "continuationItemRenderer");
    for (var i = 0; i < items.length; i++) {
        var ep = items[i].continuationEndpoint;
        var token = ep && ep.continuationCommand && ep.continuationCommand.token;
        if (token) return token;
    }
    var nextData = collectRenderers(json, "nextContinuationData");
    for (var j = 0; j < nextData.length; j++) {
        if (nextData[j] && nextData[j].continuation) return nextData[j].continuation;
    }
    return "";
}

function ytmRadioContinuationToken(json) {
    var radio = collectRenderers(json, "nextRadioContinuationData");
    for (var i = 0; i < radio.length; i++) {
        if (radio[i] && radio[i].continuation) return radio[i].continuation;
    }
    return ytmContinuationToken(json) || null;
}

function foldName(name) {
    return String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\u0111/g, "d");
}

// The `artists` of a track listed on `owner`'s own page: the names its line shows,
// with the owner's ID on the owner's entry.
function artistsOnOwnerPage(card, owner) {
    var list = card.artists || [];
    if (!list.length || !card.artist) return [{ id: owner.id || "", title: owner.title }];
    // Also over the ID of the owner's other channel: the page's own one opens this page.
    for (var i = 0; i < list.length; i++) {
        if (owner.id && foldName(list[i].title) === foldName(owner.title)) list[i].id = owner.id;
    }
    return list;
}

function parsePlaylistPanelVideo(panel) {
    if (!panel || !panel.videoId || panel.unplayableText) return null;
    var videoId = trimText(panel.videoId);
    if (!videoId) return null;
    var title = getTextValue(panel.title);
    if (!title) return null;

    var byline = panel.longBylineText || panel.shortBylineText;
    var parsed = extractCardMetadata(tokensFromRuns(byline), {
        allowYtMusic: false,
        allowUnlinkedFallback: true
    });
    var artist = parsed.artist;
    var durationMs = parseDurationMs(getTextValue(panel.lengthText)) || parsed.durationMs;
    var thumbs = panel.thumbnail && panel.thumbnail.thumbnails ? panel.thumbnail.thumbnails : null;
    var artworkUrl = chooseArtworkUrl(thumbs, videoId);
    var extra = joinExtraParts(parsed.extraParts, artist);

    var card = {
        kind: "track",
        id: videoId,
        title: title,
        artists: parsed.artists,
        artworkUrl: artworkUrl,
        webUrl: CARD_BASE + "/watch?v=" + videoId
    };
    if (artist) card.artist = artist;
    if (parsed.albumInfo && parsed.albumInfo.title) {
        card.album = { title: parsed.albumInfo.title };
        if (parsed.albumInfo.id) card.album.id = parsed.albumInfo.id;
    }
    if (parsed.plays > 0) card.plays = parsed.plays;
    if (extra) card.subtitle = extra;
    if (durationMs > 0) card.durationMs = durationMs;
    return card;
}

function parseYtmMixTracks(json, seedId) {
    var panels = collectRenderers(json, "playlistPanelVideoRenderer");
    var items = [];
    var seen = {};
    if (seedId) seen[seedId] = true;
    for (var i = 0; i < panels.length; i++) {
        var card = parsePlaylistPanelVideo(panels[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return items;
}

function firstRunBrowseEndpoint(titleObj) {
    var runs = titleObj && titleObj.runs;
    if (!runs || !runs.length) return null;
    for (var i = 0; i < runs.length; i++) {
        var ep = runs[i] && runs[i].navigationEndpoint;
        if (ep && ep.browseEndpoint && ep.browseEndpoint.browseId) return ep;
    }
    return null;
}

// Extracts the "see all" navigationEndpoint (with browseEndpoint.browseId) from
// a YouTube / YouTube Music shelf (musicCarouselShelfRenderer, musicShelfRenderer,
// or richShelfRenderer), or null when the shelf has no see-all target.
function shelfMoreEndpoint(shelf) {
    if (!shelf || typeof shelf !== "object") return null;
    var head = shelf.header && shelf.header.musicCarouselShelfBasicHeaderRenderer;
    var btn = (head && head.moreContentButton && head.moreContentButton.buttonRenderer)
        || (shelf.moreContentButton && shelf.moreContentButton.buttonRenderer);
    var candidates = [
        btn && btn.navigationEndpoint,
        shelf.bottomEndpoint,
        shelf.endpoint,
        firstRunBrowseEndpoint(head && head.title),
        firstRunBrowseEndpoint(shelf.title)
    ];
    for (var i = 0; i < candidates.length; i++) {
        var ep = candidates[i];
        if (ep && ep.browseEndpoint && ep.browseEndpoint.browseId) return ep;
    }
    return null;
}

// The "see all" call of a YouTube / YouTube Music shelf: the tab script answers it
// (input is a JSON string: { b: browseId, p: params, a?: { id, title }, v?: visitorData }, see tab.js buildMorePage).
function moreCall(endpoint, owner, visitorData) {
    var browse = endpoint && endpoint.browseEndpoint;
    if (!browse || !browse.browseId) return null;
    // The moods page lists categories, not cards (genre.js shows it); the album one is 404 without an account.
    if (IS_MUSIC_SOURCE && /^FEmusic_(?:moods_and_genres|new_releases_albums)$/.test(browse.browseId)) return null;
    var payload = { b: browse.browseId, p: browse.params || "" };
    if (owner && owner.id && owner.title) {
        payload.a = { id: owner.id, title: owner.title };
    }
    // Visitor data belongs in localStorage and request headers. Never put it in a
    // page's cached navigation input, where it can leak into logs or stale pages.
    var input = JSON.stringify(payload);
    if (input.length > 2000) return null;
    return { script: "tab.js", input: input };
}

// The queue rows (title, artists, album, length) of video ids, or { failure }.
function ytmQueue(videoIds) {
    var wrap = ytmRequest({ videoIds: videoIds }, "music/get_queue");
    return wrap.failure ? wrap : { panels: collectRenderers(wrap.json, "playlistPanelVideoRenderer") };
}

// Many cards carry no length. One batched call returns it for every video id;
// a failure leaves the cards as they are.
function fillDurations(items) {
    var ids = [];
    for (var i = 0; i < items.length; i++) {
        if (items[i].kind === "track" && !(items[i].durationMs > 0)) ids.push(items[i].id);
    }
    if (!ids.length) return;
    var panels;
    if (IS_MUSIC_SOURCE) {
        try {
            panels = ytmQueue(ids).panels || [];
        } catch (e) {
            return;
        }
    } else {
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
        panels = collectRenderers(json, "playlistPanelVideoRenderer");
    }
    var byId = {};
    for (var p = 0; p < panels.length; p++) {
        var ms = parseDurationMs(getTextValue(panels[p].lengthText));
        if (panels[p].videoId && ms > 0) byId[panels[p].videoId] = ms;
    }
    for (var k = 0; k < items.length; k++) {
        if (byId[items[k].id]) items[k].durationMs = byId[items[k].id];
    }
}

var MAX_SHELF_CARDS = 12; // a mood page has 15 shelves; the app takes 200 cards a page

// Every carousel of a YouTube Music page as a section, with its "see all" call.
function shelfSections(json) {
    var sections = [];
    var tracks = [];
    var carousels = collectRenderers(json, "musicCarouselShelfRenderer");
    for (var c = 0; c < carousels.length && sections.length < 16; c++) {
        var head = carousels[c].header && carousels[c].header.musicCarouselShelfBasicHeaderRenderer;
        var raw = carousels[c].contents || [];
        var items = [];
        var seen = {};
        var rows = false;
        for (var i = 0; i < raw.length && items.length < MAX_SHELF_CARDS; i++) {
            var row = raw[i].musicResponsiveListItemRenderer;
            var card = row ? parseResponsiveListItem(row, false) : parseYtmTwoRow(raw[i].musicTwoRowItemRenderer, null);
            if (!card || seen[card.id] || (card.kind === "track" && !card.artist)) continue;
            if (row) rows = true;
            seen[card.id] = true;
            items.push(card);
            if (card.kind === "track") tracks.push(card);
        }
        if (!items.length) continue;
        var section = { title: getTextValue(head && head.title) || "Featured", layout: rows ? "list" : "shelf", items: items };
        var more = moreCall(shelfMoreEndpoint(carousels[c]), null, getYtmVisitorData());
        if (more) section.more = more;
        sections.push(section);
    }
    fillDurations(tracks);
    return sections;
}

function pushSplitParts(parts, text) {
    var split = trimText(text || "").split(/\s*[\u2022\u00b7]\s*/);
    for (var i = 0; i < split.length; i++) {
        var s = trimText(split[i]);
        if (s) parts.push(s);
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
                pushSplitParts(parts, cur.join(""));
                cur = [];
            } else {
                cur.push(t);
            }
        }
        pushSplitParts(parts, cur.join(""));
        return parts;
    }
    pushSplitParts(parts, getTextValue(obj));
    return parts;
}

function firstRunText(obj) {
    var parts = splitYtmRuns(obj);
    return parts.length ? parts[0] : "";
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

    var col1Text = columns.length > 1 ? (columns[1].musicResponsiveListItemFlexColumnRenderer || {}).text : null;
    var parsedCol1 = extractCardMetadata(tokensFromRuns(col1Text), { allowYtMusic: false, allowUnlinkedFallback: true });
    var artist = parsedCol1.artist;
    var artists = parsedCol1.artists;
    var extraParts = parsedCol1.extraParts.slice();
    var plays = parsedCol1.plays;
    var albumInfo = parsedCol1.albumInfo;
    var durationMs = parsedCol1.durationMs;

    for (var cx = 2; cx < columns.length; cx++) {
        var colText = (columns[cx].musicResponsiveListItemFlexColumnRenderer || {}).text;
        var alb = albumFromColumn(columns[cx]);
        if (alb && alb.title) {
            if (!albumInfo) albumInfo = alb;
            continue;
        }
        var moreParts = splitYtmRuns(colText);
        for (var mp = 0; mp < moreParts.length; mp++) {
            if (DURATION_ONLY_PART.test(moreParts[mp])) {
                var dm = parseDurationMs(moreParts[mp]);
                if (dm > 0 && !durationMs) durationMs = dm;
                continue;
            }
            var parsedPlays = parseCompactPlays(moreParts[mp]);
            if (parsedPlays > 0 && !plays) {
                plays = parsedPlays;
            } else {
                extraParts.push(moreParts[mp]);
            }
        }
    }
    var filteredExtra = [];
    for (var fe = 0; fe < extraParts.length; fe++) {
        if (albumInfo && albumInfo.title && extraParts[fe].toLowerCase() === albumInfo.title.toLowerCase()) continue;
        filteredExtra.push(extraParts[fe]);
    }
    var extra = joinExtraParts(filteredExtra, artist);

    var fixed = item.fixedColumns || [];
    var fixedText = fixed.length
        ? (fixed[0].musicResponsiveListItemFixedColumnRenderer || {}).text
        : null;
    if (fixedText) {
        var fixedMs = parseDurationMs(getTextValue(fixedText));
        if (fixedMs > 0) durationMs = fixedMs;
    }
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
        artists: artists,
        artworkUrl: artworkUrl,
        webUrl: CARD_BASE + "/watch?v=" + id
    };
    if (artist) card.artist = artist;
    if (albumInfo && albumInfo.title) {
        card.album = { title: albumInfo.title };
        if (albumInfo.id) card.album.id = albumInfo.id;
    }
    if (plays > 0) card.plays = plays;
    if (extra) card.subtitle = extra;
    if (durationMs > 0) card.durationMs = durationMs;
    if (ranked) card.rank = true;
    return card;
}

// A two-row card of an artist page, discover shelf, or see-all grid: an album / single
// (MPREb_ on Music, OLAK on YouTube), a playlist, an artist, or a track/video.
// `owner` is optional { id, title } when the page belongs to a single artist.
// Returns null when the card has no id the other scripts can open.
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
    var hasOwner = !!(owner && owner.title);
    var ownerArtists = hasOwner ? [{ id: owner.id || "", title: owner.title }] : [];

    var videoId = ep.watchEndpoint && ep.watchEndpoint.videoId;
    if (videoId) {
        var parsedTrack = extractCardMetadata(tokensFromRuns(item.subtitle), { allowYtMusic: false, allowUnlinkedFallback: true });
        var artist = parsedTrack.artist || (hasOwner ? owner.title : "");
        var trackExtra = joinExtraParts(parsedTrack.extraParts, artist);
        var trackCard = {
            kind: "track",
            id: videoId,
            title: title,
            artists: parsedTrack.artists,
            artworkUrl: chooseArtworkUrl(thumbs, videoId),
            webUrl: CARD_BASE + "/watch?v=" + videoId
        };
        if (artist) trackCard.artist = artist;
        if (hasOwner) trackCard.artists = artistsOnOwnerPage(trackCard, owner);
        if (parsedTrack.albumInfo && parsedTrack.albumInfo.title) {
            trackCard.album = { title: parsedTrack.albumInfo.title };
            if (parsedTrack.albumInfo.id) trackCard.album.id = parsedTrack.albumInfo.id;
        }
        if (parsedTrack.plays > 0) trackCard.plays = parsedTrack.plays;
        if (trackExtra) trackCard.subtitle = trackExtra;
        if (parsedTrack.durationMs > 0) trackCard.durationMs = parsedTrack.durationMs;
        return trackCard;
    }

    var browse = ep.browseEndpoint || {};
    var browseId = browse.browseId || "";
    var cfg = browse.browseEndpointContextSupportedConfigs;
    var pageType = cfg && cfg.browseEndpointContextMusicConfig && cfg.browseEndpointContextMusicConfig.pageType;

    if (pageType === "MUSIC_PAGE_TYPE_ARTIST" || /^UC[A-Za-z0-9_-]{22}$/.test(browseId)) {
        if (!browseId) return null;
        var artistExtra = joinExtraParts(subParts, title);
        var artistCard = {
            kind: "artist",
            id: browseId,
            title: title,
            artworkUrl: chooseAvatarUrl(thumbs) || chooseArtworkUrl(thumbs, browseId),
            webUrl: CARD_BASE + "/channel/" + browseId
        };
        if (artistExtra) artistCard.subtitle = artistExtra;
        return artistCard;
    }

    title = stripKindPrefix(title); // albums and playlists only: tracks and artists returned above
    var parsedSub = extractCardMetadata(tokensFromRuns(item.subtitle), { allowYtMusic: !IS_MUSIC_SOURCE, allowUnlinkedFallback: true });
    var cardArtist = hasOwner ? owner.title : parsedSub.artist;
    var cardExtraParts = hasOwner ? subParts : parsedSub.extraParts;
    var cardExtra = joinExtraParts(cardExtraParts, cardArtist);

    var listId = browseId.replace(/^VL/, "");
    var isAlbum;
    if (IS_MUSIC_SOURCE) {
        isAlbum = /^MPREb_/.test(browseId);
        if (!isAlbum && !/^VL./.test(browseId)) return null;
    } else {
        var isList = /^(VL|PL|OLAK5uy_)/.test(browseId);
        if (!isList && (pageType === "MUSIC_PAGE_TYPE_ALBUM" || /^MPREb_/.test(browseId))) {
            var m = JSON.stringify(item).match(/"playlistId":"(OLAK5uy_[A-Za-z0-9_-]+)"/);
            if (!m) return null;
            listId = m[1];
            if (/^MPREb_/.test(browseId)) cacheSet("albumBrowse:" + listId, browseId, 300000);
        } else if (!isList || !listId) {
            return null;
        }
        isAlbum = /^OLAK5uy_/.test(listId);
    }
    if (isAlbum && SOURCE_ONLY_PART.test(cardArtist)) cardArtist = "";
    var card = {
        kind: isAlbum ? "album" : "playlist",
        id: listId,
        title: title,
        artworkUrl: chooseArtworkUrl(thumbs, listId),
        webUrl: CARD_BASE + (IS_MUSIC_SOURCE && isAlbum ? "/browse/" : "/playlist?list=") + listId
    };
    if (cardArtist) {
        card.artist = cardArtist;
        card.artists = hasOwner ? ownerArtists : parsedSub.artists;
    }
    if (cardExtra) card.subtitle = cardExtra;
    return card;
}
