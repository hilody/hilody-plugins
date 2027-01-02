load("common.js");
load("ytm.js");
load("account.js");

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

function webContext() {
    return {
        client: {
            clientName: "WEB",
            clientVersion: "2.20260320.01.00",
            hl: YT_PREFERRED_HL,
            gl: getYoutubeGl()
        }
    };
}
function parseTwoRowItem(item) {
    if (!item) return null;
    var ep = item.navigationEndpoint || {};
    var videoId = ep.watchEndpoint && ep.watchEndpoint.videoId;
    if (!videoId) return parseYtmTwoRow(item, null);

    var title = getTextValue(item.title) || "Untitled";
    var parsed = extractCardMetadata(tokensFromRuns(item.subtitle), { allowYtMusic: false, allowUnlinkedFallback: true });
    var artist = parsed.artist;
    var extra = joinExtraParts(parsed.extraParts, artist);
    var thumbs = null;
    if (item.thumbnailRenderer && item.thumbnailRenderer.musicThumbnailRenderer) {
        var tn = item.thumbnailRenderer.musicThumbnailRenderer.thumbnail;
        thumbs = tn && tn.thumbnails ? tn.thumbnails : null;
    }
    var artworkUrl = chooseArtworkUrl(thumbs, videoId);
    var trackCard = {
        kind: "track",
        id: videoId,
        title: title,
        artists: parsed.artists,
        artworkUrl: artworkUrl,
        webUrl: YT_BASE + "/watch?v=" + videoId
    };
    if (artist) trackCard.artist = artist;
    if (parsed.albumInfo && parsed.albumInfo.title) {
        trackCard.album = { title: parsed.albumInfo.title };
        if (parsed.albumInfo.id) trackCard.album.id = parsed.albumInfo.id;
    }
    if (parsed.plays > 0) trackCard.plays = parsed.plays;
    if (extra) trackCard.subtitle = extra;
    if (parsed.durationMs > 0) trackCard.durationMs = parsed.durationMs;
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
        return { failure: Response.error("Failed to load YouTube Music home (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { failure: Response.error("Invalid YouTube Music home response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    var sections = [];
    var richSections = collectRenderers(json, "richSectionRenderer");
    for (var i = 0; i < richSections.length; i++) {
        var shelf = richSections[i].content ? richSections[i].content.richShelfRenderer : null;
        if (!shelf) continue;

        var title = getTextValue(shelf.title) || "Featured";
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
            var section = { title: title, layout: i === 0 ? "list" : "shelf", items: items };
            var more = moreCall(shelfMoreEndpoint(shelf));
            if (more) section.more = more;
            sections.push(section);
        }
    }

    if (!sections.length) {
        var carousels = collectRenderers(json, "musicCarouselShelfRenderer");
        for (var c = 0; c < carousels.length; c++) {
            var carousel = carousels[c];
            var head = carousel.header && carousel.header.musicCarouselShelfBasicHeaderRenderer;
            var cTitle = (head && getTextValue(head.title)) || "Featured";
            var cRaw = carousel.contents || [];
            var cItems = [];
            var cSeen = {};
            for (var k = 0; k < cRaw.length; k++) {
                var cCard = cRaw[k].musicTwoRowItemRenderer
                    ? parseYtmTwoRow(cRaw[k].musicTwoRowItemRenderer, null)
                    : (cRaw[k].musicResponsiveListItemRenderer
                        ? parseResponsiveListItem(cRaw[k].musicResponsiveListItemRenderer, false)
                        : null);
                if (cCard && (!cSeen[cCard.id]) && (cCard.kind !== "track" || cCard.artist)) {
                    cSeen[cCard.id] = true;
                    cItems.push(cCard);
                }
            }
            if (cItems.length > 0) {
                var cSection = { title: cTitle, layout: sections.length === 0 ? "list" : "shelf", items: cItems };
                var cMore = moreCall(shelfMoreEndpoint(carousel));
                if (cMore) cSection.more = cMore;
                sections.push(cSection);
            }
        }
    }

    if (!sections.length) {
        var parsed = parseCardsFromInitialData(json);
        if (parsed.items.length > 0) {
            sections.push({ title: "Trending Music", layout: "list", items: parsed.items.slice(0, 20) });
        }
    }

    // Nothing usable is a failed page (an error with its kind), not a blank tab.
    if (!sections.length) {
        return { failure: Response.error("YouTube Music Discover has no content", { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    return { page: { sections: sections, next: null } };
}

function parseCompactViews(text) {
    var s = trimText(text || "").replace(/\u00a0/g, " ");
    var m = s.match(/^([\d.,]+)\s*(N|Tr|Tỉ|T|K|M|B)?\s*(?:views?|plays?|lượt\s*xem|lượt\s*phát|lượt\s*nghe)$/i);
    if (!m) return 0;
    var numStr = m[1];
    var unit = (m[2] || "").toLowerCase();
    var mult = 1;
    if (unit === "n" || unit === "k") mult = 1e3;
    else if (unit === "tr" || unit === "m") mult = 1e6;
    else if (unit === "t" || unit === "tỉ" || unit === "b") mult = 1e9;
    var normalized = mult > 1
        ? numStr.replace(",", ".")
        : numStr.replace(/[.,]/g, "");
    var val = parseFloat(normalized);
    if (!isFinite(val) || val <= 0) return 0;
    return Math.round(val * mult);
}

// YTM's chart playlist (WEB_REMIX) returns clean titles/artists and durations,
// but omits view counts. One WEB browse of the same playlist returns lockupViewModels
// with view counts per videoId; a failure leaves the chart items as they are.
function fillChartPlays(chartId, items) {
    var need = false;
    for (var i = 0; i < items.length; i++) {
        if (items[i].kind === "track" && !(items[i].plays > 0)) {
            need = true;
            break;
        }
    }
    if (!need) return;

    var rsp = fetch(YT_BASE + "/youtubei/v1/browse?prettyPrint=false", {
        method: "POST",
        headers: buildPreferredHeaders({
            "Content-Type": "application/json",
            "Origin": YT_BASE
        }),
        body: JSON.stringify({
            browseId: chartId,
            context: webContext()
        })
    });
    if (!rsp || !rsp.ok) return;
    var json = safeJsonParse(rsp.text());
    if (!json) return;

    var lockups = collectRenderers(json, "lockupViewModel");
    var byId = {};
    for (var l = 0; l < lockups.length; l++) {
        var lockup = lockups[l];
        var vid = lockup && lockup.contentId;
        if (!vid || byId[vid]) continue;
        var vm = lockup.metadata && lockup.metadata.lockupMetadataViewModel;
        var rows = (vm && vm.metadata && vm.metadata.contentMetadataViewModel && vm.metadata.contentMetadataViewModel.metadataRows)
            || (vm && vm.metadataRows)
            || [];
        for (var r = 0; r < rows.length && !byId[vid]; r++) {
            var parts = (rows[r] && rows[r].metadataParts) || [];
            for (var p = 0; p < parts.length; p++) {
                var txt = parts[p] && parts[p].text ? (parts[p].text.content || getTextValue(parts[p].text)) : "";
                var views = parseCompactViews(txt);
                if (views > 0) {
                    byId[vid] = views;
                    break;
                }
            }
        }
    }

    for (var k = 0; k < items.length; k++) {
        if (items[k].kind === "track" && !(items[k].plays > 0) && byId[items[k].id]) {
            items[k].plays = byId[items[k].id];
        }
    }
}

function buildChartPage() {
    var region = getChartRegion();
    var chartId = YTM_CHART_PLAYLISTS[region] || YTM_CHART_PLAYLISTS.ZZ;
    var chartWrap = ytmBrowse(chartId);
    if (chartWrap.failure) return chartWrap;

    var items = collectCards(chartWrap.json, "musicResponsiveListItemRenderer", parseResponsiveListItem, true, 100);
    if (!items.length) {
        return { failure: Response.error("YouTube Music chart has no data", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    fillChartPlays(chartId, items);
    return { page: { items: items, rank: true, next: null } };
}

function buildNewReleasePage() {
    var wrap = ytmBrowse("FEmusic_new_releases");
    if (wrap.failure) return wrap;

    var items = collectCards(wrap.json, "musicTwoRowItemRenderer", parseTwoRowItem, false, 30);
    if (!items.length) {
        return { failure: Response.error("New Releases list is empty", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    fillDurations(items);
    return { page: { items: items, next: null } };
}

function parseSubscribedChannel(row) {
    var browse = row && row.navigationEndpoint && row.navigationEndpoint.browseEndpoint;
    return row && parseCardFromChannelRenderer({
        channelId: row.channelId || (browse && browse.browseId),
        title: row.title || row.displayName,
        thumbnail: row.thumbnail
    });
}

function hasItems(section) {
    return section.items.length > 0;
}

// Watched videos, one section per day as on the site; the app takes 20 sections a page.
function buildHistoryPage(next) {
    var sections = [];
    var day = null;
    function startDay() {
        // A later page may go on with the last day: no title of our own there.
        day = next ? { layout: "list", items: [] } : { title: "History", layout: "list", items: [] };
        sections.push(day);
    }
    var names = ["itemSectionRenderer", "itemSectionHeaderRenderer"].concat(Object.keys(VIDEO_PARSERS)).join("|");
    var walk = walkOwnPage("/feed/history", next, names, function(name, read) {
        if (name === "itemSectionRenderer" && sections.filter(hasItems).length >= 20) return false;
        if (name === "itemSectionRenderer" || !day) startDay();
        if (name === "itemSectionRenderer") return null;
        if (name === "itemSectionHeaderRenderer") {
            var header = read();
            var title = header && getTextValue(header.title);
            if (title) day.title = title;
            return null;
        }
        var card = VIDEO_PARSERS[name](read());
        return card && card.kind === "track" ? card : null;
    }, function(card) { day.items.push(card); });
    if (walk.failure) return walk;
    sections = sections.filter(hasItems);
    if (sections.length) return { page: { sections: sections, next: walk.next } };
    if (next) return { page: { items: [], next: walk.next } };
    return { failure: Response.error("No watched videos found", { kind: ERROR_KIND.UNAVAILABLE }) };
}

function buildSubscriptionsPage(next) {
    var items = [];
    var walk = walkOwnPage("/feed/channels", next, "channelListItemRenderer|compactChannelRenderer|channelRenderer",
        function(name, read) { return parseSubscribedChannel(read()); },
        function(card) { items.push(card); });
    if (walk.failure) return walk;
    if (items.length || next) return { page: { items: items, next: walk.next } };
    return { failure: Response.error("No subscriptions found", { kind: ERROR_KIND.UNAVAILABLE }) };
}

var PLAYLIST_PARSERS = {
    lockupViewModel: parseCardFromLockup,
    compactPlaylistRenderer: parseCardFromPlaylistRenderer,
    playlistRenderer: parseCardFromPlaylistRenderer,
    gridPlaylistRenderer: parseCardFromPlaylistRenderer
};

function buildPlaylistsPage(next) {
    var items = [];
    var walk = walkOwnPage("/feed/playlists", next, Object.keys(PLAYLIST_PARSERS).join("|"), function(name, read) {
        var card = PLAYLIST_PARSERS[name](read());
        if (!card || card.kind !== "playlist") return null;
        // Your own lists say who may see them where others name the channel.
        if (/^(?:Private|Unlisted|Public)$/.test(card.artist || "")) {
            card.subtitle = card.artist;
            delete card.artist;
            delete card.artists;
        }
        return card;
    }, function(card) { items.push(card); });
    if (walk.failure) return walk;
    if (items.length || next) return { page: { items: items, next: walk.next } };
    return { failure: Response.error("No playlists found", { kind: ERROR_KIND.UNAVAILABLE }) };
}

var OWN_PAGES = { history: buildHistoryPage, subscriptions: buildSubscriptionsPage, playlists: buildPlaylistsPage };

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
        if (more.failure) return more.failure;
        return Response.success(more.page);
    }
    // Before the cache: what the user watched stays out of the plugin's storage.
    if (OWN_PAGES.hasOwnProperty(which)) {
        var own = OWN_PAGES[which](trimText(input.next || ""));
        return own.failure || Response.success(own.page);
    }
    var region = getChartRegion();
    var cacheKey = "tab3:" + which + ":" + region;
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
        return Response.error("Invalid tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;

    cacheSet(cacheKey, built.page, 300000);
    return Response.success(built.page);
}
