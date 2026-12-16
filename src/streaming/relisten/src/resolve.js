load("common.js");

function parseRelistenUrl(rawUrl) {
    var u = trimText(rawUrl);
    if (!u) return null;
    if (u.indexOf("http://") === 0) u = "https://" + u.slice(7);
    var m = u.match(/^https:\/\/(?:www\.)?relisten\.net\/([^?#]+)(?:\?([^#]*))?/i);
    if (!m) return null;

    var rawPath = m[1].replace(/\/+$/, "");
    var queryStr = m[2] || "";
    var sourceId = "";
    var sm = queryStr.match(/(?:^|&)source=([^&]+)/i);
    if (sm) {
        try { sourceId = decodeURIComponent(sm[1]); } catch (e) { sourceId = sm[1]; }
    }

    var segs = rawPath.split("/").filter(Boolean).map(function(s) {
        try { return decodeURIComponent(s); } catch (e) { return s; }
    });
    if (!segs.length) return null;

    var artistSlug = segs[0].toLowerCase();
    // Ignore non-artist site pages
    if (artistSlug === "live" || artistSlug === "today" || artistSlug === "recently-performed" || artistSlug === "about" || artistSlug === "chat") {
        return null;
    }

    // /<artistSlug>/<yyyy>/<mm>/<dd>[/<trackSlug>]
    if (segs.length >= 4 && /^\d{4}$/.test(segs[1]) && /^\d{1,2}$/.test(segs[2]) && /^\d{1,2}(?:-\d+)?$/.test(segs[3])) {
        var mm = segs[2].length === 1 ? ("0" + segs[2]) : segs[2];
        var ddParts = segs[3].split("-");
        var dd = ddParts[0].length === 1 ? ("0" + ddParts[0]) : ddParts[0];
        var displayDate = segs[1] + "-" + mm + "-" + dd + (ddParts[1] ? ("-" + ddParts[1]) : "");
        return {
            kind: segs[4] ? "track" : "show",
            artistSlug: artistSlug,
            year: segs[1],
            displayDate: displayDate,
            trackSlug: segs[4] || "",
            sourceId: sourceId
        };
    }

    // /<artistSlug>/<yyyy-mm-dd>[/<trackSlug>]
    if (segs.length >= 2 && /^\d{4}-\d{2}-\d{2}/.test(segs[1])) {
        return {
            kind: segs[2] ? "track" : "show",
            artistSlug: artistSlug,
            year: segs[1].slice(0, 4),
            displayDate: segs[1],
            trackSlug: segs[2] || "",
            sourceId: sourceId
        };
    }

    // /<artistSlug> (or /<artistSlug>/<yyyy>)
    return {
        kind: "artist",
        artistSlug: artistSlug
    };
}

function execute(input) {
    input = input || {};
    var rawUrl = (typeof input === "string") ? input : (input.url || "");
    var parsed = parseRelistenUrl(rawUrl);
    if (!parsed) {
        return Response.error("Unsupported Relisten URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var artistWrap = relistenGetJson("/artists/" + encodeURIComponent(parsed.artistSlug));
    if (artistWrap.failure) return artistWrap.failure;
    var artistObj = artistWrap.data || {};
    var artistName = cleanText(artistObj.name) || slugToDisplayName(parsed.artistSlug);
    var archiveId = getArchiveCollectionId(artistObj);
    var artistArtwork = buildArchiveArtwork(archiveId);
    setCachedArtistMeta(parsed.artistSlug, artistName, archiveId);

    if (parsed.kind === "artist") {
        var artistCard = buildArtistCard(artistObj);
        if (!artistCard) {
            return Response.error("Artist not found on Relisten", { kind: ERROR_KIND.UNAVAILABLE });
        }
        return Response.success(artistCard);
    }

    var showPath = "/artists/" + encodeURIComponent(parsed.artistSlug) +
        "/years/" + encodeURIComponent(parsed.year) +
        "/" + encodeURIComponent(parsed.displayDate);
    var showWrap = relistenGetJson(showPath);
    if (showWrap.failure) return showWrap.failure;
    var show = showWrap.data || {};
    var sources = Array.isArray(show.sources) ? show.sources : [];

    var chosen = null;
    if (parsed.sourceId) {
        for (var i = 0; i < sources.length; i++) {
            if (String(sources[i].id) === String(parsed.sourceId)) {
                var pl = flattenSourceTracks(sources[i]);
                if (pl.length) {
                    chosen = { source: sources[i], tracks: pl };
                    break;
                }
            }
        }
    }
    if (!chosen) {
        chosen = pickBestSource(sources, getSourcePreference());
    }

    var artworkUrl = chosen ? getSourceArtwork(chosen.source, artistArtwork) : artistArtwork;

    if (parsed.kind === "show") {
        var showCard = buildShowCard(show, parsed.artistSlug, artistName, artworkUrl);
        if (!showCard) {
            return Response.error("Concert not found on Relisten", { kind: ERROR_KIND.UNAVAILABLE });
        }
        return Response.success(showCard);
    }

    // Track URL
    if (!chosen || !chosen.tracks.length) {
        return Response.error("No playable tracks found for this Relisten link", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var targetSlug = parsed.trackSlug.toLowerCase();
    var found = null;
    var foundSource = chosen.source;

    // 1. Exact slug match in chosen source
    for (var j = 0; j < chosen.tracks.length; j++) {
        var t = chosen.tracks[j].track;
        if (t.slug && String(t.slug).toLowerCase() === targetSlug) {
            found = chosen.tracks[j];
            break;
        }
    }

    // 2. If no explicit ?source= was requested, try exact slug match in other playable sources (best-scored first)
    if (!found && !parsed.sourceId) {
        var pref = getSourcePreference();
        var scored = [];
        for (var sIdx = 0; sIdx < sources.length; sIdx++) {
            if (sources[sIdx].id === chosen.source.id) continue;
            var sTracks = flattenSourceTracks(sources[sIdx]);
            if (!sTracks.length) continue;
            scored.push({ source: sources[sIdx], tracks: sTracks, score: scoreSource(sources[sIdx], pref) });
        }
        scored.sort(function(a, b) { return b.score - a.score; });
        for (var si = 0; si < scored.length && !found; si++) {
            for (var ti = 0; ti < scored[si].tracks.length; ti++) {
                var st = scored[si].tracks[ti].track;
                if (st.slug && String(st.slug).toLowerCase() === targetSlug) {
                    found = scored[si].tracks[ti];
                    foundSource = scored[si].source;
                    break;
                }
            }
        }
    }

    // 3. Fuzzy match by normalized title or slug prefix (handles segue tracks like "scarlet-begonias--fire-on-the-mountain")
    if (!found) {
        var normTarget = targetSlug.replace(/[^a-z0-9]+/g, "");
        for (var k = 0; k < chosen.tracks.length; k++) {
            var cSlug = String(chosen.tracks[k].track.slug || "").toLowerCase();
            var nt = cleanText(chosen.tracks[k].track.title).toLowerCase().replace(/[^a-z0-9]+/g, "");
            if ((nt && nt === normTarget) || (cSlug && cSlug.indexOf(targetSlug) === 0)) {
                found = chosen.tracks[k];
                foundSource = chosen.source;
                break;
            }
        }
    }
    if (!found) {
        return Response.error("Track not found in this concert", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var venue = show.venue || foundSource.venue || null;
    var showTitle = buildShowTitle(show.display_date || parsed.displayDate, venue);
    var trackArtwork = getSourceArtwork(foundSource, artistArtwork);
    var trackCard = buildTrackCard(found.track, {
        artistSlug: parsed.artistSlug,
        artistName: artistName,
        displayDate: show.display_date || parsed.displayDate,
        sourceId: foundSource.id != null ? foundSource.id : 0,
        showTitle: showTitle,
        setName: found.setName,
        artworkUrl: trackArtwork
    });

    if (!trackCard) {
        return Response.error("Unable to build track card", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    return Response.success(trackCard);
}
