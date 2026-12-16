load("common.js");

function parseSaavnUrl(url) {
    var clean = trimText(url).split(/[?#]/)[0].replace(/\/+$/, "");
    var m = clean.match(/^https?:\/\/(?:(?:www|m)\.)?(?:jio)?saavn\.com\/(.+)$/i);
    if (!m) return null;
    var path = m[1];

    // /song/<slug>/<token>
    var songM = path.match(/^song\/[^\/]+\/([A-Za-z0-9_,.-]+)$/i);
    if (songM) return { type: "song", token: songM[1] };

    // /album/<slug>/<token>
    var albumM = path.match(/^album\/[^\/]+\/([A-Za-z0-9_,.-]+)$/i);
    if (albumM) return { type: "album", token: albumM[1] };

    // /featured/<slug>/<token>
    var featM = path.match(/^featured\/[^\/]+\/([A-Za-z0-9_,.-]+)$/i);
    if (featM) return { type: "playlist", token: featM[1] };

    // /s/playlist/<user>/<slug>/<token>
    var plM = path.match(/^s\/playlist\/[^\/]+\/[^\/]+\/([A-Za-z0-9_,.-]+)$/i);
    if (plM) return { type: "playlist", token: plM[1] };

    // /artist/<slug>/<token>
    var artM = path.match(/^artist\/[^\/]+\/([A-Za-z0-9_,.-]+)$/i);
    if (artM) return { type: "artist", token: artM[1] };

    return null;
}

function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    if (!url) {
        return Response.error("Missing URL to resolve", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var parsed = parseSaavnUrl(url);
    if (!parsed) {
        return Response.error("Unsupported JioSaavn URL", { kind: ERROR_KIND.UNSUPPORTED });
    }

    var res = jioGet("webapi.get", {
        token: parsed.token,
        type: parsed.type
    });
    if (res.failure) return res.failure;

    var data = res.data;
    if (!data || typeof data !== "object") {
        return Response.error("Could not resolve JioSaavn URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var card = null;
    if (parsed.type === "song") {
        var song = (Array.isArray(data.songs) && data.songs[0]) ? data.songs[0] : null;
        card = parseTrackCard(song);
    } else if (parsed.type === "album") {
        card = parseAlbumCard(data);
    } else if (parsed.type === "playlist") {
        card = parsePlaylistCard(data);
    } else if (parsed.type === "artist") {
        card = parseArtistCard(data);
    }

    if (!card) {
        return Response.error("Item not found for JioSaavn URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    return Response.success(card);
}
