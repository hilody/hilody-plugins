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
    var id = trimText((input && input.id) || "");
    if (!/^MPREb_/.test(id)) {
        return Response.error("Not a YouTube Music album ID", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var cacheKey = "alb:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) return Response.success(cached);

    var got = fetchYtmAlbum(id);
    if (got.failure) return got.failure;
    cacheSet(cacheKey, got.page, 120000);
    return Response.success(got.page);
}
