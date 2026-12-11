load("common.js");
load("ytm.js");

function webNextContext() {
    return {
        client: {
            clientName: "WEB",
            clientVersion: "2.20260320.01.00",
            hl: YT_PREFERRED_HL,
            gl: getYoutubeGl()
        }
    };
}

function ytmRadioContinuationToken(json) {
    var radio = collectRenderers(json, "nextRadioContinuationData");
    for (var i = 0; i < radio.length; i++) {
        if (radio[i] && radio[i].continuation) return radio[i].continuation;
    }
    return ytmContinuationToken(json) || null;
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
    var channelId = parsed.channelId;
    var durationMs = parseDurationMs(getTextValue(panel.lengthText)) || parsed.durationMs;
    var thumbs = panel.thumbnail && panel.thumbnail.thumbnails ? panel.thumbnail.thumbnails : null;
    var artworkUrl = chooseArtworkUrl(thumbs, videoId);
    var extra = joinExtraParts(parsed.extraParts, artist);

    var card = {
        kind: "track",
        id: videoId,
        title: title,
        artists: artist ? [{ id: channelId || "", title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + videoId
    };
    if (artist) card.artist = artist;
    if (parsed.albumInfo && parsed.albumInfo.title) {
        card.album = parsed.albumInfo.title;
        if (parsed.albumInfo.id) card.albums = [{ id: parsed.albumInfo.id, title: parsed.albumInfo.title }];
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

function fetchYtmMix(seedId, continuation) {
    var body = continuation
        ? { continuation: continuation, isAudioOnly: true, enablePersistentPlaylistPanel: true }
        : { videoId: seedId, playlistId: "RDAMVM" + seedId, isAudioOnly: true, enablePersistentPlaylistPanel: true };
    var wrap = ytmRequest(body, "next");
    if (wrap.failure) return { failure: wrap.failure };
    var items = parseYtmMixTracks(wrap.json, seedId);
    var nextTok = ytmRadioContinuationToken(wrap.json);
    var nextOut = nextTok && nextTok !== continuation ? ("ytm:" + nextTok) : null;
    return { page: { items: items, next: nextOut } };
}

function fetchWebRelated(seedId, continuation) {
    var body = continuation
        ? { continuation: continuation, context: webNextContext() }
        : { videoId: seedId, context: webNextContext() };
    var rsp = fetch(YT_BASE + "/youtubei/v1/next?prettyPrint=false", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": YT_BASE,
            "Referer": YT_BASE + "/"
        },
        body: JSON.stringify(body)
    });
    if (!rsp.ok) {
        return { failure: Response.error("Failed to load related tracks (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { failure: Response.error("Invalid related tracks response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var parsed = parseCardsFromInitialData(json);
    var items = parsed.items.filter(function(x) { return x.kind === "track" && x.id !== seedId; });
    fillDurations(items);
    var nextOut = parsed.next && parsed.next !== continuation ? ("web:" + parsed.next) : null;
    return { page: { items: items, next: nextOut } };
}

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var next = input.next ? trimText(input.next) : "";

    var cacheKey = next ? ("rel:" + id + ":n:" + next) : ("rel:" + id);
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var result;
    if (next) {
        var res = next.indexOf("web:") === 0
            ? fetchWebRelated(id, next.slice(4))
            : fetchYtmMix(id, next.indexOf("ytm:") === 0 ? next.slice(4) : next);
        if (res.failure) return res.failure;
        result = res.page;
    } else {
        var mix = fetchYtmMix(id, "");
        if (!mix.failure && mix.page.items.length > 0) {
            result = mix.page;
        } else {
            var web = fetchWebRelated(id, "");
            if (web.failure) return mix.failure || web.failure;
            result = web.page;
        }
    }

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
