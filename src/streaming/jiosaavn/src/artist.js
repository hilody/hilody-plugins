load("common.js");

function parseBio(rawBio) {
    if (!rawBio) return "";
    var parsed = typeof rawBio === "string" ? safeJsonParse(rawBio) : rawBio;
    if (Array.isArray(parsed)) {
        var parts = [];
        for (var i = 0; i < parsed.length; i++) {
            var entry = parsed[i];
            if (!entry || typeof entry !== "object") continue;
            var text = cleanMultilineText(entry.text || "");
            if (text) parts.push(text);
        }
        var joined = parts.join("\n\n");
        return joined.length > 5000 ? joined.substring(0, 5000) : joined;
    }
    if (typeof rawBio === "string") {
        var plain = cleanMultilineText(rawBio);
        return plain.length > 5000 ? plain.substring(0, 5000) : plain;
    }
    return "";
}

function mapCards(rawList, parser, limit) {
    if (!Array.isArray(rawList)) return [];
    var out = [];
    for (var i = 0; i < rawList.length; i++) {
        var card = parser(rawList[i]);
        if (card) out.push(card);
    }
    return dedupeCards(out, limit || 30);
}

function execute(input) {
    input = input || {};
    var idParam = (typeof input === "string") ? input : (input.id || "");
    var rawId = stripIdPrefix(idParam, "artist");
    if (!rawId) {
        return Response.error("Invalid JioSaavn artist ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var res = jioGet("artist.getArtistPageDetails", {
        artistId: rawId,
        n_song: 15,
        n_album: 10,
        p: 0
    });
    if (res.failure) return res.failure;

    var data = res.data;
    if (!data || typeof data !== "object" || !data.name) {
        return Response.error("Artist not found on JioSaavn", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var title = cleanText(data.name || "");
    if (!title) {
        return Response.error("Artist has no name", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var artworkUrl = upgradeArtworkUrl(data.image || "");
    var webUrl = safeHttpsUrl((data.urls && data.urls.overview) || "");
    var description = parseBio(data.bio);

    var sections = [];

    var topSongs = mapCards(data.topSongs, parseTrackCard, 20);
    if (topSongs.length) {
        sections.push({
            title: "Top Songs",
            layout: "list",
            items: topSongs,
            more: { script: "tab", input: "artist-songs:" + rawId }
        });
    }

    var topAlbums = mapCards(data.topAlbums, parseAlbumCard, 15);
    if (topAlbums.length) {
        sections.push({
            title: "Top Albums",
            layout: "shelf",
            items: topAlbums,
            more: { script: "tab", input: "artist-albums:" + rawId }
        });
    }

    var singles = mapCards(data.singles, parseEntityCard, 15);
    if (singles.length) {
        sections.push({
            title: "Singles",
            layout: "shelf",
            items: singles
        });
    }

    var rawPlaylists = [];
    if (Array.isArray(data.dedicated_artist_playlist)) {
        rawPlaylists = rawPlaylists.concat(data.dedicated_artist_playlist);
    }
    if (Array.isArray(data.featured_artist_playlist)) {
        rawPlaylists = rawPlaylists.concat(data.featured_artist_playlist);
    }
    var playlists = mapCards(rawPlaylists, parsePlaylistCard, 15);
    if (playlists.length) {
        sections.push({
            title: "Featured Playlists",
            layout: "shelf",
            items: playlists
        });
    }

    var similarArtists = mapCards(data.similarArtists, parseArtistCard, 15);
    if (similarArtists.length) {
        sections.push({
            title: "Similar Artists",
            layout: "shelf",
            items: similarArtists
        });
    }

    var info = { title: title };
    if (artworkUrl) info.artworkUrl = artworkUrl;
    if (webUrl) info.webUrl = webUrl;
    if (description) info.description = description;

    var lang = formatLanguageLabel(data.dominantLanguage);
    if (lang && isSafeSubtitle(lang, title, "")) {
        info.subtitle = lang;
    }

    return Response.success({
        info: info,
        sections: sections,
        next: null
    });
}
