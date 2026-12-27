load("common.js");
load("ytm.js");
load("account.js");

// Auto-generated YouTube Mixes (RDEM..., RDMM..., RDAMVM..., RD<videoId>) are
// unviewable on /playlist?list=... and must be loaded via YouTube Music `next`.
// Curated YTM playlists (RDCLAK5uy_...) still work via /playlist?list=...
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
                webUrl: YT_BASE + "/playlist?list=" + id,
                artists: []
            },
            tracks: tracks,
            next: nextToken,
            sections: []
        }
    };
}

function extractPlaylistContinuation(root) {
    // On page 1 (HTML ytInitialData), the playlist items and their own continuation
    // sit inside itemSectionRenderer / playlistVideoListRenderer. A sibling
    // continuationItemViewModel on sectionListRenderer loads unrelated recommendations,
    // so never read continuations outside the playlist container.
    var containers = collectRenderers(root, "playlistVideoListRenderer");
    if (!containers.length) {
        containers = collectRenderers(root, "itemSectionRenderer");
    }
    for (var i = 0; i < containers.length; i++) {
        var tok = extractContinuationToken(containers[i]);
        if (tok) return tok;
    }
    return null;
}

function fetchPlaylistContinuation(token) {
    var rsp = fetch(YT_BASE + "/youtubei/v1/browse?prettyPrint=false", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Origin": YT_BASE,
            "Referer": YT_BASE + "/"
        },
        body: JSON.stringify({
            continuation: token,
            context: {
                client: {
                    clientName: "WEB",
                    clientVersion: "2.20260320.01.00",
                    hl: YT_PREFERRED_HL,
                    gl: getYoutubeGl()
                }
            }
        })
    });
    if (!rsp.ok) {
        var kind = (rsp.status === 429 || rsp.status >= 500) ? ERROR_KIND.NETWORK : ERROR_KIND.INVALID_RESPONSE;
        return { failure: Response.error("Failed to load more YouTube playlist tracks (" + rsp.status + ")", { kind: kind }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json) {
        return { failure: Response.error("Invalid YouTube playlist continuation response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var actions = collectRenderers(json, "appendContinuationItemsAction");
    var scope = actions.length ? actions : json;
    var cards = parseCardsFromInitialData(scope);
    var tracks = cards.items.filter(function(x) { return x.kind === "track"; });
    var nextToken = cards.next && cards.next !== token ? cards.next : null;
    return {
        page: {
            tracks: tracks,
            next: nextToken,
            sections: []
        }
    };
}

// A playlist only its owner may see, read with the signed-in account. Never cached.
function fetchOwnPlaylist(id, next) {
    var title = "";
    var tracks = [];
    var names = "pageHeaderRenderer|playlistHeaderRenderer|" + Object.keys(VIDEO_PARSERS).join("|");
    var walk = walkOwnPage("/playlist?list=" + encodeURIComponent(id), next, names, function(name, read) {
        if (!VIDEO_PARSERS[name]) {
            var header = read();
            title = title || trimText(header && (header.pageTitle || getTextValue(header.title)));
            return null;
        }
        var card = VIDEO_PARSERS[name](read());
        return card && card.kind === "track" ? card : null;
    }, function(card) { tracks.push(card); });
    if (walk.failure) return walk;
    if (!next && !title && !tracks.length) {
        return { failure: Response.error("Playlist not found", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    var page = { tracks: tracks, next: walk.next && "own:" + walk.next, sections: [] };
    if (!next) {
        page.info = {
            title: title || "Playlist",
            artworkUrl: tracks.length ? tracks[0].artworkUrl : "",
            webUrl: YT_BASE + "/playlist?list=" + id,
            artists: []
        };
    }
    return { page: page };
}

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "").replace(/^VL/, "");
    if (!id) {
        return Response.error("Missing playlist ID", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var next = input.next ? trimText(input.next) : "";

    if (next.indexOf("own:") === 0) {
        var later = fetchOwnPlaylist(id, next.slice(4));
        return later.failure || Response.success(later.page);
    }

    var cacheKey = next ? ("pl2:" + id + ":n:" + next) : ("pl2:" + id);
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    if (next) {
        var cont = next.indexOf("ytm:") === 0
            ? fetchMixPlaylist(id, next.slice(4))
            : fetchPlaylistContinuation(next);
        if (cont.failure) return cont.failure;
        cacheSet(cacheKey, cont.page, 120000);
        return Response.success(cont.page);
    }

    if (isMixPlaylistId(id)) {
        var mix = fetchMixPlaylist(id, "");
        if (mix.failure) return mix.failure;
        cacheSet(cacheKey, mix.page, 120000);
        return Response.success(mix.page);
    }

    var playlistUrl = YT_BASE + "/playlist?list=" + encodeURIComponent(id) + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
    var rsp = fetch(playlistUrl, { headers: buildPreferredHeaders() });
    if (!rsp.ok) {
        return Response.error("Failed to load YouTube playlist (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
    }

    var initialData = extractInitialDataFromHtml(rsp.text());
    if (!initialData) {
        return Response.error("Invalid YouTube playlist response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    if (initialData.alerts && initialData.alerts.length) {
        for (var a = 0; a < initialData.alerts.length; a++) {
            var alert = initialData.alerts[a].alertRenderer;
            if (alert && alert.type === "ERROR") {
                // Private lists look missing to everyone else.
                if (localConfig.getItem("webSession") === true) {
                    var own = fetchOwnPlaylist(id, "");
                    return own.failure || Response.success(own.page);
                }
                return Response.error(getTextValue(alert.text) || "Playlist not found", { kind: ERROR_KIND.UNAVAILABLE });
            }
        }
    }

    var mf = initialData.microformat && initialData.microformat.microformatDataRenderer ? initialData.microformat.microformatDataRenderer : null;
    var title = stripKindPrefix(mf && mf.title) || "Playlist";
    var description = (mf && mf.description) || "";
    var thumbnails = mf && mf.thumbnail && mf.thumbnail.thumbnails ? mf.thumbnail.thumbnails : null;
    var artworkUrl = chooseArtworkUrl(thumbnails, id);

    var cards = parseCardsFromInitialData(initialData);
    var tracks = cards.items.filter(function(x) { return x.kind === "track"; });
    var nextToken = extractPlaylistContinuation(initialData);
    // Videos on the page but none read: YouTube changed the layout. An empty playlist has no videoId.
    if (!tracks.length && JSON.stringify(initialData.contents || {}).indexOf('"videoId"') !== -1) {
        return Response.error("Could not read the tracks of this YouTube playlist", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var result = {
        info: {
            title: title,
            artworkUrl: artworkUrl,
            description: description,
            webUrl: YT_BASE + "/playlist?list=" + id,
            artists: []
        },
        tracks: tracks,
        next: nextToken,
        sections: []
    };
    // Owner / artist only: the app shows the track count itself.
    var owner = detailOwner(initialData);
    if (owner) result.info.subtitle = owner;

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
