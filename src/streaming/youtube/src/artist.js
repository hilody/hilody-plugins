load("common.js");
load("ytm.js");

var ARTIST_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

// The "see all" call of a YouTube Music shelf: the tab script answers it
// (input is a JSON string, see tab.js buildMorePage).
function moreCall(endpoint, owner) {
    var browse = endpoint && endpoint.browseEndpoint;
    if (!browse || !browse.browseId) return null;
    var input = JSON.stringify({ b: browse.browseId, p: browse.params || "", a: owner });
    if (input.length > 2000) return null;
    return { script: "tab.js", input: input };
}

function pageTypeOf(browse) {
    var cfg = browse && browse.browseEndpointContextSupportedConfigs;
    return cfg && cfg.browseEndpointContextMusicConfig ? cfg.browseEndpointContextMusicConfig.pageType : "";
}

// The artist header (immersive or visual) of a YouTube Music browse answer, or
// null when the answer is not an artist page.
function ytmArtistHeader(json) {
    var header = json && json.header;
    var h = header && (header.musicImmersiveHeaderRenderer || header.musicVisualHeaderRenderer);
    if (!h || !getTextValue(h.title)) return null;
    // Sections only an artist page has: a plain channel answers without them.
    var contents = json.contents && json.contents.singleColumnBrowseResultsRenderer;
    if (!contents) return null;
    return h;
}

function ytmAvatar(json, header) {
    var mf = json.microformat && json.microformat.microformatDataRenderer;
    var url = chooseAvatarUrl(mf && mf.thumbnail && mf.thumbnail.thumbnails);
    if (url) return url;
    var fg = header.foregroundThumbnail && header.foregroundThumbnail.musicThumbnailRenderer;
    url = chooseAvatarUrl(fg && fg.thumbnail && fg.thumbnail.thumbnails);
    if (url) return url;
    var th = header.thumbnail && header.thumbnail.musicThumbnailRenderer;
    return chooseAvatarUrl(th && th.thumbnail && th.thumbnail.thumbnails);
}

function carouselKind(title) {
    if (/đĩa đơn|single/i.test(title)) return "single";
    if (/đĩa nhạc|album/i.test(title)) return "album";
    if (/^video/i.test(title)) return "video";
    return "";
}

function pushUnique(items, card, seen) {
    if (card && !seen[card.id]) {
        seen[card.id] = true;
        items.push(card);
    }
}

// Sections of the artist page: top songs, albums, singles & EPs, videos.
function buildArtistSections(json, owner) {
    var tabs = json.contents.singleColumnBrowseResultsRenderer.tabs || [];
    var content = tabs[0] && tabs[0].tabRenderer && tabs[0].tabRenderer.content;
    var rows = (content && content.sectionListRenderer && content.sectionListRenderer.contents) || [];
    var sections = [];
    var needLength = [];
    var songsDone = false;

    for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (row.musicShelfRenderer && !songsDone) {
            songsDone = true;
            var shelf = row.musicShelfRenderer;
            var songs = [];
            var seenSongs = {};
            var entries = shelf.contents || [];
            for (var j = 0; j < entries.length; j++) {
                var card = parseResponsiveListItem(entries[j].musicResponsiveListItemRenderer, false);
                if (!card) continue;
                // On the artist's own page every top song is theirs.
                card.artists = [{ id: owner.id, title: owner.title }];
                pushUnique(songs, card, seenSongs);
            }
            if (songs.length) {
                needLength.push(songs);
                var songsSection = { title: "Bài nổi bật", layout: "list", items: songs };
                var more = moreCall(shelf.bottomEndpoint, owner);
                if (more) songsSection.more = more;
                sections.push(songsSection);
            }
        } else if (row.musicCarouselShelfRenderer) {
            var carousel = row.musicCarouselShelfRenderer;
            var head = carousel.header && carousel.header.musicCarouselShelfBasicHeaderRenderer;
            var kind = head ? carouselKind(getTextValue(head.title)) : "";
            if (!kind) continue;
            var cards = [];
            var seen = {};
            var raw = carousel.contents || [];
            for (var k = 0; k < raw.length; k++) {
                var parsed = parseYtmTwoRow(raw[k].musicTwoRowItemRenderer, owner);
                if (!parsed) continue;
                if (kind === "video" ? parsed.kind === "track" : parsed.kind === "album") pushUnique(cards, parsed, seen);
            }
            if (!cards.length) continue;
            if (kind === "video") needLength.push(cards);
            var title = kind === "album" ? "Album" : (kind === "single" ? "Single & EP" : "Video");
            var section = { title: title, layout: "shelf", items: cards };
            var button = head.moreContentButton && head.moreContentButton.buttonRenderer;
            var moreEndpoint = button ? button.navigationEndpoint : (head.title && head.title.runs && head.title.runs[0]);
            var call = moreCall(moreEndpoint, owner);
            if (call) section.more = call;
            sections.push(section);
        }
    }

    // Video cards and songs without a length: one batched call, failure leaves them as they are.
    var flat = [];
    for (var n = 0; n < needLength.length; n++) flat = flat.concat(needLength[n]);
    fillDurations(flat);
    return sections;
}

// The artist page from YouTube Music, or { failure } / { notArtist }.
function buildYtmArtist(id) {
    var wrap = ytmBrowse(id);
    if (wrap.failure) return wrap;
    var header = ytmArtistHeader(wrap.json);
    if (!header) return { notArtist: true };

    var title = getTextValue(header.title);
    var owner = { id: id, title: title };
    var sections = buildArtistSections(wrap.json, owner);
    if (!sections.length) return { notArtist: true };

    var description = getTextValue(header.description);
    var descShelves = collectRenderers(wrap.json, "musicDescriptionShelfRenderer");
    if (descShelves.length) description = getTextValue(descShelves[0].description) || description;

    var info = {
        title: title,
        artworkUrl: ytmAvatar(wrap.json, header),
        description: description || "",
        webUrl: "https://music.youtube.com/channel/" + id
    };
    var subscribers = ytmSubscribers(header);
    if (subscribers) info.subtitle = subscribers;
    return { page: { info: info, sections: sections } };
}

// Subscriber count text of the artist header ("57,5 Tr người đăng ký"), or "".
function ytmSubscribers(header) {
    var btn = header && header.subscriptionButton && header.subscriptionButton.subscribeButtonRenderer;
    var text = btn ? trimText(getTextValue(btn.subscriberCountText) || getTextValue(btn.longSubscriberCountText) || "") : "";
    // The bare count ("63,5 Tr") gets its noun; a full phrase stays as YouTube wrote it.
    return text && /^[\d.,\s]+(N|Tr|Tỉ)?$/.test(text) ? (text + " người đăng ký") : text;
}

// The channel's Videos tab (handles, plain channels, or a YouTube Music miss).
function buildChannelArtist(id) {
    var channelPath = ARTIST_ID_RE.test(id) ? ("/channel/" + id) : ("/@" + encodeURIComponent(id.replace(/^@/, "")));
    var channelUrl = YT_BASE + channelPath + "/videos?hl=" + YT_PREFERRED_HL + "&gl=" + YT_PREFERRED_GL;
    var rsp = fetch(channelUrl, { headers: buildPreferredHeaders() });
    if (rsp.status === 404) {
        return { failure: Response.error("Không tìm thấy nghệ sĩ YouTube", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    if (!rsp.ok) {
        return { failure: Response.error("Không tải được trang nghệ sĩ YouTube (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK }) };
    }

    var initialData = extractInitialDataFromHtml(rsp.text());
    var meta = initialData && initialData.metadata && initialData.metadata.channelMetadataRenderer;
    if (!meta || !meta.title) {
        return { failure: Response.error("Không tìm thấy nghệ sĩ YouTube", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var parsed = parseCardsFromInitialData(initialData);

    var trackItems = [];
    var playlistItems = [];
    for (var i = 0; i < parsed.items.length; i++) {
        var it = parsed.items[i];
        if (it.kind === "track") trackItems.push(it);
        else if (it.kind === "playlist") playlistItems.push(it);
    }

    var title = meta.title;
    var ownId = meta.externalId || id;
    // Channel-tab cards carry the view count as "artist": set the channel.
    for (var k = 0; k < trackItems.length; k++) {
        trackItems[k].artist = title;
        if (trackItems[k].subtitle && trimText(trackItems[k].subtitle).toLowerCase() === trimText(title).toLowerCase()) {
            delete trackItems[k].subtitle;
        }
        trackItems[k].artists = [{ id: ownId, title: title }];
    }

    var sections = [];
    if (trackItems.length > 0) {
        sections.push({ title: "Bài hát & Video nổi bật", layout: "list", items: trackItems.slice(0, 20) });
    }
    if (playlistItems.length > 0) {
        sections.push({ title: "Danh sách phát", layout: "shelf", items: playlistItems.slice(0, 10) });
    }

    return {
        page: {
            info: {
                title: title,
                artworkUrl: chooseAvatarUrl(meta.avatar && meta.avatar.thumbnails),
                description: meta.description || "",
                webUrl: YT_BASE + (/^UC/.test(ownId) ? ("/channel/" + ownId) : ("/@" + id.replace(/^@/, "")))
            },
            sections: sections
        }
    };
}

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Thiếu mã nghệ sĩ (id)", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "art2:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var built = null;
    if (ARTIST_ID_RE.test(id)) {
        // A failed or non-artist YouTube Music answer falls back to the channel page.
        var ytm = buildYtmArtist(id);
        if (ytm.page) built = ytm;
    }
    if (!built) built = buildChannelArtist(id);
    if (built.failure) return built.failure;

    // Only a good page is cached, never a failure.
    cacheSet(cacheKey, built.page, 120000);
    return Response.success(built.page);
}
