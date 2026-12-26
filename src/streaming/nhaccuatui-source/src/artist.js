load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || input.artistId || "");
    if (!id) {
        return Response.error("Thiếu mã hoặc tên nghệ sĩ", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "art3:" + id;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var artistId = id;
    var artistName = id;
    var artworkUrl = "";

    // If ID is numeric, we can query artist song/album endpoints directly
    var isNumeric = /^\d+$/.test(id);
    var songs = [];
    var albums = [];

    if (isNumeric) {
        var songRes = nctGet("/search/artist/song/" + id, { pageindex: 1, pagesize: 20 });
        if (songRes.failure) return songRes.failure;
        if (Array.isArray(songRes.data)) {
            for (var i = 0; i < songRes.data.length; i++) {
                var sc = parseTrackCard(songRes.data[i]);
                if (sc) songs.push(sc);
            }
        }

        var albRes = nctGet("/search/artist/album/" + id, { pageindex: 1, pagesize: 10 });
        // The songs alone still make a page; with neither, the failure shows.
        if (albRes.failure && !songs.length) return albRes.failure;
        if (!albRes.failure && Array.isArray(albRes.data)) {
            for (var j = 0; j < albRes.data.length; j++) {
                var ac = parsePlaylistCard(albRes.data[j]);
                if (ac) albums.push(ac);
            }
        }

        var detailRes = nctGet("/artist/detail/" + id);
        var detail = detailRes.data ? parseArtistCard(detailRes.data) : null;
        // A shared song's line names several people: take the entry with this ID.
        var own = songs.length ? songs[0].artists.filter(function (x) { return x.id === id; })[0] : null;
        if (detail) {
            artistName = detail.title;
        } else if (songs.length && songs[0].artist) {
            artistName = own ? own.title : songs[0].artist;
        } else if (!albums.length) {
            return detailRes.failure || Response.error("Không tìm thấy nghệ sĩ trên NhacCuaTui", { kind: ERROR_KIND.UNAVAILABLE });
        }
        artworkUrl = (detail && detail.artworkUrl) || (songs.length ? songs[0].artworkUrl : "") || "";
    } else {
        // Search by keyword/name
        var searchRes = nctGet("/search/all", { keyword: id });
        if (searchRes.failure) return searchRes.failure;
        if (searchRes.data) {
            var rawAr = Array.isArray(searchRes.data.artists) ? searchRes.data.artists : [];
            if (rawAr.length) {
                var first = rawAr[0];
                artistId = String(first.key || id);
                artistName = first.name || id;
                artworkUrl = upgradeArtworkUrl(first.image || first.cover || "");
            }
            var rawS = Array.isArray(searchRes.data.songs) ? searchRes.data.songs : [];
            for (var k = 0; k < rawS.length; k++) {
                var tc = parseTrackCard(rawS[k]);
                if (tc) songs.push(tc);
            }
            var rawPl = Array.isArray(searchRes.data.playlists) ? searchRes.data.playlists : [];
            for (var l = 0; l < rawPl.length; l++) {
                var pc = parsePlaylistCard(rawPl[l]);
                if (pc) albums.push(pc);
            }
        }
    }

    var sections = [];
    if (songs.length > 0) {
        sections.push({
            title: "Bài hát nổi bật",
            layout: "list",
            items: songs
        });
    }
    if (albums.length > 0) {
        var albSection = {
            title: "Tuyển tập & Album",
            layout: "shelf",
            items: albums
        };
        if (/^\d+$/.test(artistId)) {
            albSection.more = { script: "tab.js", input: "artist-albums:" + artistId };
        }
        sections.push(albSection);
    }

    var result = {
        info: {
            title: artistName,
            artworkUrl: artworkUrl,
            description: "",
            webUrl: "https://www.nhaccuatui.com/artist/" + artistId
        },
        sections: sections
    };

    cacheSet(cacheKey, result, 180000);
    return Response.success(result);
}
