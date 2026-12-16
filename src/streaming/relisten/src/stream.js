load("common.js");

function parseTrackId(rawId) {
    var s = trimText(rawId);
    if (!s || s.indexOf("track:") !== 0) return null;
    var parts = s.slice("track:".length).split(":");
    // Canonical: track:<artistSlug>:<displayDate>:<sourceId>:<trackId>
    if (parts.length >= 4 && parts[0] && parts[1]) {
        var dp = parseDateParts(parts[1]);
        if (dp) {
            return {
                artistSlug: parts[0],
                year: dp.year,
                displayDate: parts[1],
                sourceId: parts[2],
                trackKey: parts.slice(3).join(":")
            };
        }
    }
    // Fallback: track:<artistSlug>:<displayDate>:<trackSlug>
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        var dp3 = parseDateParts(parts[1]);
        if (dp3) {
            return {
                artistSlug: parts[0],
                year: dp3.year,
                displayDate: parts[1],
                sourceId: "",
                trackKey: parts[2]
            };
        }
    }
    return null;
}

function findTrackInSource(source, trackKey) {
    var playable = flattenSourceTracks(source);
    if (!playable.length) return null;

    var baseKey = String(trackKey || "").replace(/_\d+$/, "");
    // 1. Exact numeric track.id match
    for (var i = 0; i < playable.length; i++) {
        var tr = playable[i].track;
        if (tr.id != null && (String(tr.id) === String(trackKey) || String(tr.id) === baseKey)) {
            return playable[i];
        }
    }
    // 2. Slug match
    var keyLower = baseKey.toLowerCase();
    for (var j = 0; j < playable.length; j++) {
        var tr2 = playable[j].track;
        if (tr2.slug && String(tr2.slug).toLowerCase() === keyLower) {
            return playable[j];
        }
    }
    // 3. Position match (if trackKey is a small 1-based index)
    var idx = parseInt(baseKey, 10);
    if (isFinite(idx) && idx >= 1 && idx <= playable.length) {
        return playable[idx - 1];
    }
    return null;
}

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var parsed = parseTrackId(rawId);
    if (!parsed) {
        return Response.error("Invalid Relisten track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var showPath = "/artists/" + encodeURIComponent(parsed.artistSlug) +
        "/years/" + encodeURIComponent(parsed.year) +
        "/" + encodeURIComponent(parsed.displayDate);
    var wrap = relistenGetJson(showPath);
    if (wrap.failure) return wrap.failure;

    var show = wrap.data || {};
    var sources = Array.isArray(show.sources) ? show.sources : [];
    if (!sources.length) {
        return Response.error("No recording sources found for this concert", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var matched = null;

    // 1. Try exact sourceId first
    if (parsed.sourceId) {
        for (var i = 0; i < sources.length; i++) {
            if (String(sources[i].id) === String(parsed.sourceId)) {
                matched = findTrackInSource(sources[i], parsed.trackKey);
                if (matched) break;
            }
        }
    }

    // 2. Fallback: search all sources for exact track.id
    if (!matched) {
        var baseKey = String(parsed.trackKey || "").replace(/_\d+$/, "");
        for (var j = 0; j < sources.length; j++) {
            var playable = flattenSourceTracks(sources[j]);
            for (var k = 0; k < playable.length; k++) {
                if (playable[k].track.id != null && String(playable[k].track.id) === baseKey) {
                    matched = playable[k];
                    break;
                }
            }
            if (matched) break;
        }
    }

    // 3. Fallback: pick best playable source and match slug/position
    if (!matched) {
        var best = pickBestSource(sources, getSourcePreference());
        if (best) {
            matched = findTrackInSource(best.source, parsed.trackKey);
        }
    }

    if (!matched || !matched.mp3Url) {
        return Response.error("No playable MP3 stream found for this track", { kind: ERROR_KIND.UNAVAILABLE });
    }

    return Response.success({
        url: matched.mp3Url,
        headers: {
            "User-Agent": USER_AGENT
        },
        mimeType: "audio/mpeg",
        bitrate: 192000
    });
}
