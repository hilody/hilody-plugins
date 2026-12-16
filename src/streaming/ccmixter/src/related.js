load("common.js");

var PAGE_SIZE = 20;

var PREFERRED_TAGS = {
    "electronic": true,
    "ambient": true,
    "hip_hop": true,
    "rock": true,
    "jazz": true,
    "chill": true,
    "downtempo": true,
    "acoustic": true,
    "classical": true,
    "folk": true,
    "blues": true,
    "funk": true,
    "soul": true,
    "pop": true,
    "house": true,
    "trip_hop": true,
    "reggae": true,
    "experimental": true,
    "instrumental": true,
    "music_for_film": true
};

function pickBestTag(upload) {
    var tags = extractMusicalTags(upload);
    if (!tags.length) return "";
    for (var i = 0; i < tags.length; i++) {
        if (PREFERRED_TAGS[tags[i]]) return tags[i];
    }
    return tags[0];
}

function parseNextToken(token) {
    if (!token) return null;
    var m = String(token).match(/^(tag|u):([A-Za-z0-9_.-]+):(\d+)$/);
    if (!m) return null;
    return {
        mode: m[1],
        value: m[2],
        offset: parseInt(m[3], 10) || 0
    };
}

function execute(input) {
    input = input || {};
    var rawId = trimText((typeof input === "string") ? input : (input.id || ""));
    if (!/^\d+$/.test(rawId)) {
        return Response.error("Invalid ccMixter track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var rawNext = input.next ? trimText(input.next) : null;
    if (rawNext) {
        var parsedNext = parseNextToken(rawNext);
        if (!parsedNext) {
            return Response.success({ items: [], next: null });
        }
        var nextParams = { sort: "rank", ord: "desc" };
        if (parsedNext.mode === "tag") {
            nextParams.tags = parsedNext.value;
        } else {
            nextParams.u = parsedNext.value;
        }
        var paged = fetchPagedTracks(nextParams, parsedNext.offset, PAGE_SIZE, null, rawId);
        if (paged.failure) return paged.failure;
        var outNext = paged.next ? (parsedNext.mode + ":" + parsedNext.value + ":" + paged.next) : null;
        if (outNext === rawNext) outNext = null;
        return Response.success({
            items: paged.items,
            next: outNext
        });
    }

    var seedWrap = ccmixterQuery({ ids: rawId });
    if (seedWrap.failure) return seedWrap.failure;
    if (!seedWrap.data.length) {
        return Response.error("Track not found on ccMixter", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var seed = seedWrap.data[0];
    var merged = [];
    var seen = {};
    seen[rawId] = true;

    // 1. Include remixes of this track if any exist
    var remixWrap = ccmixterQuery({
        remixes: rawId,
        sort: "rank",
        ord: "desc",
        limit: 8
    });
    if (!remixWrap.failure && remixWrap.data.length > 0) {
        var remixCards = collectPlayableCards(remixWrap.data, rawId, 8);
        for (var r = 0; r < remixCards.length; r++) {
            if (!seen[remixCards[r].id]) {
                seen[remixCards[r].id] = true;
                merged.push(remixCards[r]);
            }
        }
    }

    // 2. Fetch tracks sharing the primary musical tag (or same artist fallback)
    var primaryTag = pickBestTag(seed);
    var userName = trimText(seed.user_name || "");
    var mode = "tag";
    var value = primaryTag || "remix";
    var relParams = { sort: "rank", ord: "desc" };

    if (primaryTag) {
        relParams.tags = primaryTag;
    } else if (userName) {
        mode = "u";
        value = userName;
        relParams.u = userName;
    } else {
        relParams.tags = "remix";
    }

    var relRes = fetchPagedTracks(relParams, 0, PAGE_SIZE, null, rawId);
    if (relRes.failure && merged.length === 0) {
        return relRes.failure;
    }
    if (!relRes.failure) {
        for (var i = 0; i < relRes.items.length; i++) {
            var card = relRes.items[i];
            if (!seen[card.id]) {
                seen[card.id] = true;
                merged.push(card);
            }
        }
    }

    var nextToken = (!relRes.failure && relRes.next) ? (mode + ":" + value + ":" + relRes.next) : null;
    return Response.success({
        items: merged,
        next: nextToken
    });
}
