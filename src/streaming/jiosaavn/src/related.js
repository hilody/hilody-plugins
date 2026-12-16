load("common.js");

function parseTracksExcluding(rawList, excludeId) {
    if (!Array.isArray(rawList)) return [];
    var out = [];
    for (var i = 0; i < rawList.length; i++) {
        var card = parseTrackCard(rawList[i]);
        if (card && card.id !== excludeId) {
            out.push(card);
        }
    }
    return dedupeCards(out, 30);
}

function execute(input) {
    input = input || {};
    var idParam = (typeof input === "string") ? input : (input.id || "");
    var rawId = stripIdPrefix(idParam, "song");
    if (!rawId) {
        return Response.error("Invalid JioSaavn track ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var fullId = makeId("song", rawId);
    var lang = getPrimaryLanguage();
    var primaryArtistIds = [];

    // 1. Fetch song details to know language and primary artist IDs
    var detailRes = jioGet("song.getDetails", { pids: rawId });
    if (!detailRes.failure && detailRes.data && Array.isArray(detailRes.data.songs) && detailRes.data.songs[0]) {
        var song = detailRes.data.songs[0];
        if (song.language) lang = String(song.language).toLowerCase();
        var map = song.more_info && song.more_info.artistMap;
        if (map && Array.isArray(map.primary_artists)) {
            for (var i = 0; i < map.primary_artists.length && primaryArtistIds.length < 3; i++) {
                if (map.primary_artists[i] && map.primary_artists[i].id) {
                    primaryArtistIds.push(String(map.primary_artists[i].id));
                }
            }
        }
    }

    var items = [];

    // 2. Primary: JioSaavn recommendation endpoint
    var recoRes = jioGet("reco.getreco", { pid: rawId, language: lang });
    if (!recoRes.failure && Array.isArray(recoRes.data)) {
        items = parseTracksExcluding(recoRes.data, fullId);
    }

    // 3. Fallback: top songs by same primary artist(s)
    if (!items.length && primaryArtistIds.length) {
        var artistSongsRes = jioGet("search.artistOtherTopSongs", {
            artist_ids: primaryArtistIds.join(","),
            song_id: rawId,
            language: lang
        });
        if (!artistSongsRes.failure && Array.isArray(artistSongsRes.data)) {
            items = parseTracksExcluding(artistSongsRes.data, fullId);
        }
    }

    // 4. Final fallback: trending songs in the same language
    if (!items.length) {
        var trendRes = jioGet("content.getTrending", {
            entity_type: "song",
            entity_language: lang
        }, { language: lang });
        if (!trendRes.failure && Array.isArray(trendRes.data)) {
            items = parseTracksExcluding(trendRes.data, fullId);
        } else if (detailRes.failure && recoRes.failure) {
            return detailRes.failure;
        }
    }

    return Response.success({
        items: items,
        next: null
    });
}
