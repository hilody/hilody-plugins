load("common.js");

var GENRES = [
    // Moods & Genres (backed by JioSaavn editorial channels)
    { title: "Pop", group: "Moods & Genres", input: "ch:15", script: "genre.js" },
    { title: "Romance", group: "Moods & Genres", input: "ch:27", script: "genre.js" },
    { title: "Dance", group: "Moods & Genres", input: "ch:40", script: "genre.js" },
    { title: "Chill", group: "Moods & Genres", input: "ch:16", script: "genre.js" },
    { title: "Party", group: "Moods & Genres", input: "ch:17", script: "genre.js" },
    { title: "Workout", group: "Moods & Genres", input: "ch:29", script: "genre.js" },
    { title: "Happy", group: "Moods & Genres", input: "ch:76", script: "genre.js" },
    { title: "EDM", group: "Moods & Genres", input: "ch:38", script: "genre.js" },
    { title: "Desi Hip Hop", group: "Moods & Genres", input: "ch:69", script: "genre.js" },
    { title: "Retro", group: "Moods & Genres", input: "ch:28", script: "genre.js" },
    { title: "Sufi", group: "Moods & Genres", input: "ch:32", script: "genre.js" },
    { title: "Ghazal", group: "Moods & Genres", input: "ch:21", script: "genre.js" },
    { title: "Devotional", group: "Moods & Genres", input: "ch:30", script: "genre.js" },
    { title: "Country", group: "Moods & Genres", input: "ch:34", script: "genre.js" },
    { title: "The 2010s", group: "Decades", input: "ch:134", script: "genre.js" },
    { title: "The 2000s", group: "Decades", input: "ch:143", script: "genre.js" },
    { title: "The 1990s", group: "Decades", input: "ch:46", script: "genre.js" },
    // Languages
    { title: "English", group: "Languages", input: "lang:english", script: "genre.js" },
    { title: "Hindi", group: "Languages", input: "lang:hindi", script: "genre.js" },
    { title: "Punjabi", group: "Languages", input: "lang:punjabi", script: "genre.js" },
    { title: "Tamil", group: "Languages", input: "lang:tamil", script: "genre.js" },
    { title: "Telugu", group: "Languages", input: "lang:telugu", script: "genre.js" },
    { title: "Malayalam", group: "Languages", input: "lang:malayalam", script: "genre.js" },
    { title: "Kannada", group: "Languages", input: "lang:kannada", script: "genre.js" },
    { title: "Marathi", group: "Languages", input: "lang:marathi", script: "genre.js" },
    { title: "Bengali", group: "Languages", input: "lang:bengali", script: "genre.js" }
];

function buildChannelPage(channelId) {
    if (!/^\d+$/.test(channelId)) {
        return { failure: Response.error("Invalid genre channel ID", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    var res = jioGet("channel.getDetails", { channel_id: channelId });
    if (res.failure) return res;
    var data = res.data || {};

    var songs = [];
    if (Array.isArray(data.top_songs)) {
        for (var i = 0; i < data.top_songs.length; i++) {
            var sc = parseTrackCard(data.top_songs[i]);
            if (sc) songs.push(sc);
        }
    }
    songs = dedupeCards(songs, 50);

    var playlists = [];
    if (Array.isArray(data.top_playlists)) {
        for (var j = 0; j < data.top_playlists.length; j++) {
            var pc = parsePlaylistCard(data.top_playlists[j]);
            if (pc) playlists.push(pc);
        }
    }
    playlists = dedupeCards(playlists, 50);

    if (songs.length && playlists.length) {
        return {
            page: {
                sections: [
                    { title: "Top Songs", layout: "list", items: songs },
                    { title: "Playlists", layout: "shelf", items: playlists }
                ],
                next: null
            }
        };
    }

    var flat = songs.length ? songs : playlists;
    if (!flat.length) {
        return { failure: Response.error("No content found for this genre", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: flat, next: null } };
}

function buildLanguagePage(lang) {
    if (!/^[a-z]{2,20}$/.test(lang)) {
        return { failure: Response.error("Invalid language genre", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    var trendRes = jioGet("content.getTrending", { entity_type: "song", entity_language: lang }, { language: lang });
    var songs = [];
    if (!trendRes.failure && Array.isArray(trendRes.data)) {
        for (var i = 0; i < trendRes.data.length; i++) {
            var c = parseEntityCard(trendRes.data[i]);
            if (c) songs.push(c);
        }
    }
    songs = dedupeCards(songs, 30);

    var albRes = jioGet("content.getAlbums", { p: 1, n: 15 }, { language: lang });
    var albums = [];
    if (!albRes.failure && albRes.data && Array.isArray(albRes.data.data)) {
        for (var j = 0; j < albRes.data.data.length; j++) {
            var ac = parseEntityCard(albRes.data.data[j]);
            if (ac) albums.push(ac);
        }
    }
    albums = dedupeCards(albums, 30);

    if (songs.length && albums.length) {
        return {
            page: {
                sections: [
                    { title: "Trending", layout: "list", items: songs },
                    { title: "New Releases", layout: "shelf", items: albums }
                ],
                next: null
            }
        };
    }

    var flat = songs.length ? songs : albums;
    if (!flat.length) {
        if (trendRes.failure) return trendRes;
        if (albRes.failure) return albRes;
        return { failure: Response.error("No content found for language " + lang, { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { page: { items: flat, next: null } };
}

function execute(input) {
    input = input || {};
    var token = trimText(input.input || "");
    if (!token) {
        return Response.success(GENRES);
    }

    var built;
    if (token.indexOf("ch:") === 0) {
        built = buildChannelPage(token.substring(3));
    } else if (token.indexOf("lang:") === 0) {
        built = buildLanguagePage(token.substring(5).toLowerCase());
    } else {
        return Response.error("Unknown genre token: " + token, { kind: ERROR_KIND.UNAVAILABLE });
    }

    if (built.failure) return built.failure;
    return Response.success(built.page);
}
