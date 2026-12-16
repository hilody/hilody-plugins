load("common.js");

function parseShowId(rawId) {
    var s = trimText(rawId);
    if (!s) return null;
    if (s.indexOf("show:") === 0) {
        var parts = s.slice("show:".length).split(":");
        if (parts.length === 2 && parts[0] && parts[1]) {
            var dp2 = parseDateParts(parts[1]);
            if (!dp2) return null;
            return { artistSlug: parts[0], year: dp2.year, displayDate: parts[1] };
        }
        if (parts.length >= 3 && parts[0] && parts[1] && parts[2]) {
            return { artistSlug: parts[0], year: parts[1], displayDate: parts[2] };
        }
    }
    return null;
}

function buildConcertDescription(source, show) {
    var lines = [];
    if (show && show.tour && show.tour.name) {
        lines.push("Tour: " + cleanText(show.tour.name));
    }
    if (source) {
        var recType = source.is_soundboard ? "Soundboard" : "Audience / Matrix";
        if (source.is_remaster) recType += " (Remaster)";
        lines.push("Recording: " + recType);
        if (source.taper) lines.push("Taper: " + cleanText(source.taper));
        if (source.transferrer) lines.push("Transfer: " + cleanText(source.transferrer));
        if (source.source) lines.push("Source: " + cleanText(source.source));
        if (source.lineage) lines.push("Lineage: " + cleanText(source.lineage));
        if (source.description) {
            lines.push("");
            lines.push(cleanDescription(source.description));
        }
    }
    return cleanDescription(lines.join("\n"));
}

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var parsed = parseShowId(rawId);
    if (!parsed) {
        return Response.error("Invalid Relisten concert ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var showPath = "/artists/" + encodeURIComponent(parsed.artistSlug) +
        "/years/" + encodeURIComponent(parsed.year) +
        "/" + encodeURIComponent(parsed.displayDate);
    var wrap = relistenGetJson(showPath);
    if (wrap.failure) return wrap.failure;

    var show = wrap.data || {};
    var meta = fetchArtistMeta(parsed.artistSlug);
    var picked = pickBestSource(show.sources || [], getSourcePreference());
    if (!picked || !picked.tracks.length) {
        return Response.error("No playable MP3 recordings found for this concert", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var source = picked.source;
    var venue = show.venue || source.venue || null;
    var showTitle = buildShowTitle(show.display_date || parsed.displayDate, venue);
    var artworkUrl = getSourceArtwork(source, meta.artworkUrl);

    var tracks = [];
    var seenIds = {};
    for (var i = 0; i < picked.tracks.length; i++) {
        var item = picked.tracks[i];
        var card = buildTrackCard(item.track, {
            artistSlug: parsed.artistSlug,
            artistName: meta.name,
            displayDate: show.display_date || parsed.displayDate,
            sourceId: source.id != null ? source.id : 0,
            showTitle: showTitle,
            setName: item.setName,
            artworkUrl: artworkUrl
        });
        if (!card) continue;
        if (seenIds[card.id]) {
            card.id = card.id + "_" + (i + 1);
        }
        seenIds[card.id] = true;
        tracks.push(card);
    }

    if (!tracks.length) {
        return Response.error("No playable tracks found in this concert", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var page = input.next ? (parseInt(input.next, 10) || 1) : 1;
    var paged = paginateItems(tracks, page, 200);

    var subParts = [];
    if (venue && venue.location) subParts.push(venue.location);
    if (source.is_soundboard) subParts.push("Soundboard");
    var ratingStr = formatRating(source.avg_rating || show.avg_rating);
    if (ratingStr) subParts.push(ratingStr);
    if (Array.isArray(show.sources) && show.sources.length > 1) {
        subParts.push(show.sources.length + " sources");
    }

    var info = {
        title: showTitle,
        artist: meta.name,
        artists: [{ id: "artist:" + parsed.artistSlug, title: meta.name }],
        year: parseInt(parsed.year, 10) || undefined,
        trackCount: tracks.length,
        webUrl: buildShowWebUrl(parsed.artistSlug, show.display_date || parsed.displayDate)
    };
    var sub = buildSafeSubtitle(subParts, meta.name, showTitle);
    if (sub) info.subtitle = sub;
    if (artworkUrl) info.artworkUrl = artworkUrl;
    var desc = buildConcertDescription(source, show);
    if (desc) info.description = desc;

    return Response.success({
        info: info,
        tracks: paged.items,
        next: paged.next
    });
}
