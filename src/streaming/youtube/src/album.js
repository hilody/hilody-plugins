load("common.js");
load("ytm.js");

function parseYtmAlbumArtists(header) {
    var strap = header && header.straplineTextOne;
    var runs = strap && strap.runs ? strap.runs : [];
    var artists = [];
    var seen = {};
    for (var i = 0; i < runs.length; i++) {
        var r = runs[i];
        var name = trimText(r && r.text ? String(r.text) : "");
        var ep = r && r.navigationEndpoint && r.navigationEndpoint.browseEndpoint;
        var cid = ep && ep.browseId ? trimText(ep.browseId) : "";
        // A linked "X" is the band, not the joining word.
        if (!name || (!cid && (/^[,&•·\-\/]+$/.test(name) || ARTIST_SEP_TOKEN.test(name)))) continue;
        var key = (cid || name.toLowerCase());
        if (!seen[key]) {
            seen[key] = true;
            artists.push({ id: cid, title: name });
        }
    }
    return artists;
}

function parseYtmAlbumYear(header) {
    var parts = splitYtmRuns(header && header.subtitle);
    for (var i = 0; i < parts.length; i++) {
        if (/^(19|20)\d{2}$/.test(parts[i])) {
            return parseInt(parts[i], 10);
        }
    }
    return 0;
}

function fetchYtmAlbum(id) {
    var wrap = ytmBrowse(id);
    if (wrap.failure) return { failure: wrap.failure };

    var json = wrap.json;
    var headers = collectRenderers(json, "musicResponsiveHeaderRenderer");
    if (!headers.length) headers = collectRenderers(json, "musicDetailHeaderRenderer");
    var header = headers.length ? headers[0] : null;
    var mf = json.microformat && json.microformat.microformatDataRenderer ? json.microformat.microformatDataRenderer : null;

    var title = stripKindPrefix((header && getTextValue(header.title)) || (mf && mf.title)) || "Album";
    var description = (header && getTextValue(header.description)) || "";
    var thumbs = (header && header.thumbnail && header.thumbnail.musicThumbnailRenderer
        && header.thumbnail.musicThumbnailRenderer.thumbnail && header.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails)
        || (mf && mf.thumbnail && mf.thumbnail.thumbnails)
        || null;
    var artworkUrl = chooseArtworkUrl(thumbs, id);
    var artists = parseYtmAlbumArtists(header);
    var primaryArtist = artists.length ? artists[0].title : "";
    var year = parseYtmAlbumYear(header);

    var shelves = collectRenderers(json, "musicShelfRenderer");
    var rawRows = shelves.length
        ? collectRenderers(shelves[0], "musicResponsiveListItemRenderer")
        : collectRenderers(json, "musicResponsiveListItemRenderer");

    var tracks = [];
    var seen = {};
    for (var i = 0; i < rawRows.length; i++) {
        var card = parseResponsiveListItem(rawRows[i], false);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        // Album track rows omit row thumbnails and sometimes repeat-artist columns.
        if (artworkUrl && (!rawRows[i].thumbnail || !card.artworkUrl)) {
            card.artworkUrl = artworkUrl;
        }
        if (!card.artist && primaryArtist) {
            card.artist = artists.map(function (x) { return x.title; }).join(", ");
            card.artists = artists;
        }
        if (!card.album && title) {
            card.album = title;
            card.albums = [{ id: id, title: title }];
        }
        tracks.push(card);
    }

    if (!tracks.length) {
        return { failure: Response.error("Album not found", { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    var webUrl = (mf && mf.urlCanonical) || (YTM_BASE + "/browse/" + id);
    var info = {
        title: title,
        artworkUrl: artworkUrl,
        description: description,
        webUrl: webUrl,
        artists: artists
    };
    if (primaryArtist) info.subtitle = primaryArtist;
    if (year > 0) info.year = year;

    return {
        page: {
            info: info,
            tracks: tracks,
            next: null,
            sections: []
        }
    };
}

function execute(input) {
    input = input || {};
    var id = trimText(input.id || "");
    if (!id) {
        return Response.error("Missing album ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    id = id.replace(/^VLOLAK5uy_/, "OLAK5uy_");
    if (!/^(MPREb_|OLAK5uy_)/.test(id)) {
        return Response.error("Not a YouTube album ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var albumId = cacheGet("albumBrowse:" + id) || id;
    var cacheKey = "alb3:" + id + ":" + albumId;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    if (/^MPREb_/.test(id)) {
        var ytm = fetchYtmAlbum(id);
        if (ytm.failure) return ytm.failure;
        cacheSet(cacheKey, ytm.page, 120000);
        return Response.success(ytm.page);
    }

    var playlistUrl = YT_BASE + "/playlist?list=" + encodeURIComponent(id) + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
    // The playlist page sometimes comes back without its page data: ask once more.
    var initialData = null;
    for (var attempt = 0; attempt < 2 && !initialData; attempt++) {
        var rsp = fetch(playlistUrl, { headers: buildPreferredHeaders() });
        if (!rsp.ok) {
            return Response.error("Failed to load YouTube album (" + rsp.status + ")", { kind: ERROR_KIND.NETWORK });
        }
        initialData = extractInitialDataFromHtml(rsp.text());
    }
    if (!initialData) {
        return Response.error("Invalid YouTube album response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    if (initialData.alerts && initialData.alerts.length) {
        for (var a = 0; a < initialData.alerts.length; a++) {
            var alert = initialData.alerts[a].alertRenderer;
            if (alert && alert.type === "ERROR") {
                return Response.error(getTextValue(alert.text) || "Album not found", { kind: ERROR_KIND.UNAVAILABLE });
            }
        }
    }

    var mf = initialData.microformat && initialData.microformat.microformatDataRenderer ? initialData.microformat.microformatDataRenderer : null;
    var metadata = initialData.metadata && initialData.metadata.playlistMetadataRenderer;
    var title = stripKindPrefix((mf && mf.title) || (metadata && metadata.title));
    if (!title) return Response.error("Missing album title", { kind: ERROR_KIND.INVALID_RESPONSE });
    var description = (mf && mf.description) || "";
    var thumbnails = mf && mf.thumbnail && mf.thumbnail.thumbnails ? mf.thumbnail.thumbnails : null;
    var artworkUrl = chooseArtworkUrl(thumbnails, id);

    var cards = parseCardsFromInitialData(initialData);
    var tracks = cards.items.filter(function(x) { return x.kind === "track"; });

    for (var i = 0; i < tracks.length; i++) {
        var track = tracks[i];
        if (!track.album) track.album = title;
        if (track.album === title && (!track.albums || !track.albums.length)) {
            track.albums = [{ id: albumId, title: title }];
        }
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
        next: null,
        sections: []
    };
    // Owner / artist only: the app shows the track count itself.
    var owner = detailOwner(initialData);
    if (owner) result.info.subtitle = owner;

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
