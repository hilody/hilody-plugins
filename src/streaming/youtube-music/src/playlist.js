load("common.js");
load("ytm.js");

// Auto-generated mixes (RDEM..., RDMM..., RDAMVM..., RD<videoId>) have no page
// and are loaded via `next`. Curated playlists (RDCLAK5uy_...) have one.
function isMixPlaylistId(id) {
    return /^RD(?!CLAK5uy_)/.test(id);
}

function extractMixTitle(json) {
    var headers = collectRenderers(json, "musicQueueHeaderRenderer");
    for (var i = 0; i < headers.length; i++) {
        var sub = trimText(getTextValue(headers[i].subtitle));
        if (sub) return stripKindPrefix(sub) || sub;
    }
    return "";
}

function fetchMixPlaylist(id, continuation) {
    var body;
    if (continuation) {
        body = {
            continuation: continuation,
            isAudioOnly: true,
            enablePersistentPlaylistPanel: true
        };
    } else {
        body = {
            playlistId: id,
            isAudioOnly: true,
            enablePersistentPlaylistPanel: true
        };
        var videoMatch = id.match(/^RD(?:AMVM)?([A-Za-z0-9_-]{11})$/);
        if (videoMatch) body.videoId = videoMatch[1];
    }
    var wrap = ytmRequest(body, "next");
    if (wrap.failure) return { failure: wrap.failure };

    var tracks = parseYtmMixTracks(wrap.json, "");
    var rawNext = ytmRadioContinuationToken(wrap.json);
    var nextToken = rawNext && rawNext !== continuation ? ("ytm:" + rawNext) : null;

    if (continuation) {
        return {
            page: {
                tracks: tracks,
                next: nextToken,
                sections: []
            }
        };
    }
    if (!tracks.length) {
        return { failure: Response.error("Playlist not found", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var title = extractMixTitle(wrap.json) || "Mix";
    var artworkUrl = tracks[0].artworkUrl || chooseArtworkUrl(null, tracks[0].id);
    return {
        page: {
            info: {
                title: title,
                artworkUrl: artworkUrl,
                description: "",
                webUrl: YTM_BASE + "/playlist?list=" + id,
                artists: []
            },
            tracks: tracks,
            next: nextToken,
            sections: []
        }
    };
}

function playlistTracks(root) {
    var rows = collectRenderers(root, "musicResponsiveListItemRenderer");
    var tracks = [];
    var seen = {};
    for (var i = 0; i < rows.length; i++) {
        var card = parseResponsiveListItem(rows[i], false);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        tracks.push(card);
    }
    return tracks;
}

function fetchPlaylist(id) {
    var wrap = ytmBrowse("VL" + id);
    if (wrap.failure) return wrap;
    var shelves = collectRenderers(wrap.json, "musicPlaylistShelfRenderer");
    var tracks = shelves.length ? playlistTracks(shelves[0]) : [];
    if (!tracks.length) {
        return { failure: Response.error("Playlist not found", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var header = collectRenderers(wrap.json, "musicResponsiveHeaderRenderer")[0] || {};
    var mf = (wrap.json.microformat && wrap.json.microformat.microformatDataRenderer) || {};
    var about = header.description && header.description.musicDescriptionShelfRenderer;
    var thumb = header.thumbnail && header.thumbnail.musicThumbnailRenderer && header.thumbnail.musicThumbnailRenderer.thumbnail;
    var info = {
        title: getTextValue(header.title) || mf.title || "Playlist",
        artworkUrl: chooseArtworkUrl(thumb && thumb.thumbnails, tracks[0].id),
        description: getTextValue(about && about.description),
        webUrl: YTM_BASE + "/playlist?list=" + id,
        artists: []
    };
    var stack = header.facepile && header.facepile.avatarStackViewModel;
    var owner = trimText((stack && stack.text && stack.text.content) || "");
    if (owner && !SOURCE_ONLY_PART.test(owner)) info.subtitle = owner;
    // Only the token inside the shelf: the one beside it loads suggestions.
    return { page: { info: info, tracks: tracks, next: ytmContinuationToken(shelves[0]) || null, sections: [] } };
}

function fetchPlaylistContinuation(token) {
    var wrap = ytmContinue(token);
    if (wrap.failure) return wrap;
    var next = ytmContinuationToken(wrap.json);
    return { page: { tracks: playlistTracks(wrap.json), next: next && next !== token ? next : null, sections: [] } };
}

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "").replace(/^VL/, "");
    if (!id) {
        return Response.error("Missing playlist ID", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var next = trimText(input.next || "");
    var cacheKey = "pl:" + id + (next ? ":n:" + next : "");
    var cached = cacheGet(cacheKey);
    if (cached) return Response.success(cached);

    var got;
    if (next.indexOf("ytm:") === 0) got = fetchMixPlaylist(id, next.slice(4));
    else if (next) got = fetchPlaylistContinuation(next);
    else got = isMixPlaylistId(id) ? fetchMixPlaylist(id, "") : fetchPlaylist(id);
    if (got.failure) return got.failure;

    cacheSet(cacheKey, got.page, 120000);
    return Response.success(got.page);
}
