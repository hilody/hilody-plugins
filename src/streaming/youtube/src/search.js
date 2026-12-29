load("common.js");

function buildPageResult(items, playlists, channels, continuationToken, filter, topCard) {
    var filters = [
        { title: "Songs & Videos", input: "videos", kind: "track" },
        { title: "Playlists", input: "playlists", kind: "playlist" },
        { title: "Channels", input: "channels", kind: "artist" }
    ];

    items = items || [];
    playlists = playlists || [];
    channels = channels || [];

    if (filter === "playlists") {
        var pItems = [];
        var seenP = {};
        var allP = playlists.concat(items.filter(function(x) { return x.kind === "playlist"; }));
        for (var pi = 0; pi < allP.length; pi++) {
            if (allP[pi] && !seenP[allP[pi].id]) {
                seenP[allP[pi].id] = true;
                pItems.push(allP[pi]);
            }
        }
        return {
            filters: filters,
            sections: pItems.length ? [
                { title: "Playlists", layout: "list", items: pItems }
            ] : [],
            items: pItems,
            next: continuationToken
        };
    }

    if (filter === "channels") {
        var cItems = [];
        var seenC = {};
        var allC = channels.concat(items.filter(function(x) { return x.kind === "artist"; }));
        for (var ci = 0; ci < allC.length; ci++) {
            if (allC[ci] && !seenC[allC[ci].id]) {
                seenC[allC[ci].id] = true;
                cItems.push(allC[ci]);
            }
        }
        return {
            filters: filters,
            sections: cItems.length ? [
                { title: "Channels", layout: "list", items: cItems }
            ] : [],
            items: cItems,
            next: continuationToken
        };
    }

    if (filter === "videos") {
        var vItems = items.filter(function(x) { return x.kind === "track"; });
        return {
            filters: filters,
            items: vItems,
            next: continuationToken
        };
    }

    // Default: Multi-section Page
    var sections = [];
    var trackItems = [];
    var otherItems = [];

    for (var i = 0; i < items.length; i++) {
        if (items[i].kind === "track") trackItems.push(items[i]);
        else otherItems.push(items[i]);
    }

    if (topCard) {
        sections.push({
            title: "Top Result",
            layout: "top",
            items: [topCard]
        });
        var remainingTracks = trackItems.filter(function(x) { return x.id !== topCard.id; });
        if (remainingTracks.length > 0) {
            sections.push({
                title: "Songs & Videos",
                layout: "list",
                items: remainingTracks.slice(0, 15),
                more: { filter: "videos" }
            });
        }
    } else if (trackItems.length > 0) {
        sections.push({
            title: "Top Result",
            layout: "top",
            items: [trackItems[0]]
        });
        sections.push({
            title: "Songs & Videos",
            layout: "list",
            items: trackItems.slice(1, 15),
            more: { filter: "videos" }
        });
    }

    var allPlaylists = playlists.concat(otherItems.filter(function(x) { return x.kind === "playlist"; }));
    var shelfPlaylists = topCard
        ? allPlaylists.filter(function(x) { return x.id !== topCard.id; })
        : allPlaylists;
    if (shelfPlaylists.length > 0) {
        sections.push({
            title: "Playlists",
            layout: "shelf",
            items: shelfPlaylists.slice(0, 10),
            more: { filter: "playlists" }
        });
    }

    var allChannels = channels.concat(otherItems.filter(function(x) { return x.kind === "artist"; }));
    var shelfChannels = topCard
        ? allChannels.filter(function(x) { return x.id !== topCard.id; })
        : allChannels;
    if (shelfChannels.length > 0) {
        sections.push({
            title: "Channels",
            layout: "shelf",
            items: shelfChannels.slice(0, 10),
            more: { filter: "channels" }
        });
    }

    // The app learns which filter lists a kind from a section of that kind: when
    // the top result is the only one of its kind, it has to say so itself.
    if (sections.length > 0) {
        var topFilter = { track: "videos", playlist: "playlists", artist: "channels" }[sections[0].items[0].kind];
        var listed = sections.some(function(s) { return s.more && s.more.filter === topFilter && s.items.length > 0; });
        if (topFilter && !listed) sections[0].more = { filter: topFilter };
    }

    if (sections.length === 0 && items.length > 0) {
        sections.push({
            title: "Results",
            layout: "list",
            items: items
        });
    }

    return {
        filters: filters,
        sections: sections,
        items: items,
        next: null
    };
}

function parseAllFromInitialData(initialData) {
    var raw = parseCardsFromInitialData(initialData);
    var playlists = [];
    var channels = [];
    var seenChannels = {};
    var officialArtist = null;

    var pRenderers = collectRenderers(initialData, "playlistRenderer");
    for (var i = 0; i < pRenderers.length; i++) {
        var pCard = parseCardFromPlaylistRenderer(pRenderers[i]);
        if (pCard) playlists.push(pCard);
    }

    var oRenderers = collectRenderers(initialData, "officialCardViewModel");
    for (var o = 0; o < oRenderers.length; o++) {
        var oCard = parseCardFromOfficialCard(oRenderers[o]);
        if (oCard && !seenChannels[oCard.id]) {
            seenChannels[oCard.id] = true;
            if (!officialArtist) officialArtist = oCard;
            channels.push(oCard);
        }
    }

    var cRenderers = collectRenderers(initialData, "channelRenderer");
    for (var j = 0; j < cRenderers.length; j++) {
        var cCard = parseCardFromChannelRenderer(cRenderers[j]);
        if (cCard && !seenChannels[cCard.id]) {
            seenChannels[cCard.id] = true;
            channels.push(cCard);
        }
    }

    return {
        items: raw.items,
        playlists: playlists,
        channels: channels,
        officialArtist: officialArtist,
        next: raw.next
    };
}

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = input.next ? trimText(input.next) : null;

    if (!query && !next) {
        return Response.success({ filters: [], sections: [], items: [], next: null });
    }

    // Cache check
    var cacheKey = "s2:q:" + query + ":f:" + filter + (next ? ":n:" + next.slice(0, 32) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Case 1: Video link pasted
    var videoId = /https?:\/\/|youtu\.be/i.test(query) ? extractVideoId(query) : "";
    if (videoId && !next) {
        var oembedUrl = "https://www.youtube.com/oembed?url=" + encodeURIComponent(YT_BASE + "/watch?v=" + videoId) + "&format=json";
        var oembedRsp = fetch(oembedUrl, { headers: buildPreferredHeaders() });
        var oembedJson = safeJsonParse(oembedRsp.text()) || {};
        var itemArtist = trimText(oembedJson.author_name || "");
        if (SOURCE_ONLY_PART.test(itemArtist)) itemArtist = "";
        var item = {
            kind: "track",
            id: videoId,
            title: oembedJson.title || "YouTube Video",
            artists: itemArtist ? [{ id: "", title: itemArtist }] : [],
            artworkUrl: sanitizeArtworkUrl(oembedJson.thumbnail_url, videoId),
            webUrl: YT_BASE + "/watch?v=" + videoId
        };
        if (itemArtist) item.artist = itemArtist;
        var res = buildPageResult([item], [], [], null, filter);
        cacheSet(cacheKey, res, 120000);
        return Response.success(res);
    }

    // Case 2: Playlist link pasted
    var playlistId = /https?:\/\/|[?&]list=/i.test(query) ? extractPlaylistId(query) : "";
    if (playlistId && !next) {
        var playlistPageUrl = YT_BASE + "/playlist?list=" + encodeURIComponent(playlistId) + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
        var playlistRsp = fetch(playlistPageUrl, { headers: buildPreferredHeaders() });
        var playlistHtml = playlistRsp.text();
        var playlistData = extractInitialDataFromHtml(playlistHtml);
        if (!playlistData) {
            return Response.error("Failed to parse playlist data", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var parsedPlaylist = parseAllFromInitialData(playlistData);
        var pageRes = buildPageResult(parsedPlaylist.items, parsedPlaylist.playlists, parsedPlaylist.channels, parsedPlaylist.next, filter);
        cacheSet(cacheKey, pageRes, 120000);
        return Response.success(pageRes);
    }

    // Case 3: Continuation (page 2+)
    if (next) {
        var continuationUrl = YT_BASE + "/youtubei/v1/search?prettyPrint=false";
        var continuationBody = {
            continuation: next,
            context: {
                client: {
                    clientName: "WEB",
                    clientVersion: "2.20260320.01.00",
                    hl: YT_PREFERRED_HL,
                    gl: getYoutubeGl()
                }
            }
        };
        var continuationRsp = fetch(continuationUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Origin": YT_BASE,
                "Referer": YT_BASE + "/"
            },
            body: JSON.stringify(continuationBody)
        });
        if (!continuationRsp.ok) {
            return Response.error("Failed to load more YouTube results (HTTP " + continuationRsp.status + ")", {
                kind: continuationRsp.status >= 500 ? ERROR_KIND.NETWORK : ERROR_KIND.INVALID_RESPONSE
            });
        }
        var contJson = safeJsonParse(continuationRsp.text());
        if (!contJson) {
            return Response.error("Failed to parse YouTube continuation response", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var parsedCont = parseAllFromInitialData(contJson);
        var contPageRes = buildPageResult(parsedCont.items, parsedCont.playlists, parsedCont.channels, parsedCont.next, filter);
        cacheSet(cacheKey, contPageRes, 60000);
        return Response.success(contPageRes);
    }

    // Case 4: Standard search query
    var spMap = {
        videos: "EgIQAQ%3D%3D",
        channels: "EgIQAg%3D%3D",
        playlists: "EgIQAw%3D%3D"
    };
    var searchUrl = YT_BASE + "/results?search_query=" + encodeURIComponent(query)
        + (spMap[filter] ? "&sp=" + spMap[filter] : "")
        + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
    var searchRsp = fetch(searchUrl, { headers: buildPreferredHeaders() });
    if (!searchRsp.ok) {
        return Response.error("Failed to load YouTube search results (HTTP " + searchRsp.status + ")", {
            kind: searchRsp.status >= 500 ? ERROR_KIND.NETWORK : ERROR_KIND.INVALID_RESPONSE
        });
    }
    var searchHtml = searchRsp.text();
    var initialData = extractInitialDataFromHtml(searchHtml);
    if (!initialData) {
        return Response.error("Failed to read YouTube search results", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var parsedSearch = parseAllFromInitialData(initialData);
    var searchResult = buildPageResult(parsedSearch.items, parsedSearch.playlists, parsedSearch.channels, parsedSearch.next, filter, parsedSearch.officialArtist);
    cacheSet(cacheKey, searchResult, 60000);
    return Response.success(searchResult);
}
