load("common.js");

var PAGE_SIZE = 25;

function handleTodayTab(page) {
    var d = new Date();
    var dayKey = "today:" + d.getUTCFullYear() + "-" + (d.getUTCMonth() + 1) + "-" + d.getUTCDate();
    var compact = getCompactCache(dayKey);

    if (!Array.isArray(compact)) {
        var wrap = relistenGetJson("/shows/today");
        if (wrap.failure) return wrap.failure;
        var list = Array.isArray(wrap.data) ? wrap.data : [];

        // Sort by featured artist, soundboard availability, rating, then source count
        list.sort(function(a, b) {
            var fa = (a && a.artist && a.artist.featured) ? 1 : 0;
            var fb = (b && b.artist && b.artist.featured) ? 1 : 0;
            if (fa !== fb) return fb - fa;
            var sa = (a && a.has_soundboard_source) ? 1 : 0;
            var sb = (b && b.has_soundboard_source) ? 1 : 0;
            if (sa !== sb) return sb - sa;
            var ra = Number(a && a.avg_rating) || 0;
            var rb = Number(b && b.avg_rating) || 0;
            if (ra !== rb) return rb - ra;
            return (Number(b && b.source_count) || 0) - (Number(a && a.source_count) || 0);
        });

        compact = [];
        var seen = {};
        var limit = list.length > 100 ? 100 : list.length;
        for (var i = 0; i < limit; i++) {
            var show = list[i];
            if (!show || !show.display_date || !show.artist || !show.artist.slug) continue;
            var key = show.artist.slug + ":" + show.display_date;
            if (seen[key]) continue;
            seen[key] = true;
            compact.push([
                show.artist.slug,
                show.artist.name || "",
                show.display_date,
                (show.venue && show.venue.name) ? show.venue.name : "",
                (show.venue && show.venue.location) ? show.venue.location : "",
                show.has_soundboard_source ? 1 : 0,
                Number(show.avg_rating) || 0,
                Number(show.source_count) || 0
            ]);
        }
        setCompactCache(dayKey, compact, 1800000);
    }

    var cards = [];
    for (var j = 0; j < compact.length; j++) {
        var r = compact[j];
        var card = buildShowCard({
            display_date: r[2],
            venue: (r[3] || r[4]) ? { name: r[3], location: r[4] } : null,
            has_soundboard_source: Boolean(r[5]),
            avg_rating: r[6],
            source_count: r[7]
        }, r[0], r[1], "");
        if (card) cards.push(card);
    }

    return Response.success(paginateItems(cards, page, PAGE_SIZE));
}

function handleLiveTab() {
    var wrap = relistenGetJson("/live/history");
    if (wrap.failure) return wrap.failure;
    var list = Array.isArray(wrap.data) ? wrap.data : [];

    var cards = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        var wrapper = entry && entry.track;
        var tr = wrapper && wrapper.track;
        var src = wrapper && wrapper.source;
        if (!tr || !src) continue;
        if (!isValidMp3Url(tr.mp3_url)) continue;

        var artistObj = src.artist || {};
        var artistSlug = trimText(artistObj.slug);
        var artistName = cleanText(artistObj.name) || slugToDisplayName(artistSlug);
        var showObj = src.show || {};
        var displayDate = trimText(src.display_date || showObj.display_date || "");
        if (!artistSlug || !displayDate) continue;

        var venue = src.venue || showObj.venue || null;
        var showTitle = buildShowTitle(displayDate, venue);
        var artworkUrl = "";
        if (src.upstream_identifier && /archive\.org/i.test(String(tr.mp3_url || ""))) {
            artworkUrl = buildArchiveArtwork(src.upstream_identifier);
        }

        var subParts = [];
        if (venue && venue.location) subParts.push(venue.location);
        if (src.is_soundboard) subParts.push("Soundboard");

        var card = buildTrackCard(tr, {
            artistSlug: artistSlug,
            artistName: artistName,
            displayDate: displayDate,
            sourceId: src.id != null ? src.id : 0,
            showTitle: showTitle,
            subtitleParts: subParts,
            artworkUrl: artworkUrl
        });
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            cards.push(card);
        }
    }

    return Response.success({ items: cards, next: null });
}

function handleRecentTab() {
    var wrap = relistenGetJson("/shows/recently-added");
    if (wrap.failure) return wrap.failure;
    var list = Array.isArray(wrap.data) ? wrap.data : [];

    var cards = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
        var card = buildShowCard(list[i], null, null, "");
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            cards.push(card);
        }
    }

    return Response.success({ items: cards, next: null });
}

function handleArtistsTab(page) {
    var compact = getCompactCache("artists");

    if (!Array.isArray(compact)) {
        var wrap = relistenGetJson("/artists");
        if (wrap.failure) return wrap.failure;
        var list = Array.isArray(wrap.data) ? wrap.data : [];

        list.sort(function(a, b) {
            var fa = (a && a.featured === 1) ? 1 : 0;
            var fb = (b && b.featured === 1) ? 1 : 0;
            if (fa !== fb) return fb - fa;
            return (Number(b && b.show_count) || 0) - (Number(a && a.show_count) || 0);
        });

        compact = [];
        var seen = {};
        for (var i = 0; i < list.length; i++) {
            var a = list[i];
            if (!a || !a.slug || seen[a.slug]) continue;
            seen[a.slug] = true;
            compact.push([
                a.slug,
                a.name || "",
                Number(a.show_count) || 0,
                Number(a.source_count) || 0,
                getArchiveCollectionId(a)
            ]);
        }
        setCompactCache("artists", compact, 1800000);
    }

    var cards = [];
    for (var j = 0; j < compact.length; j++) {
        var r = compact[j];
        var card = buildArtistCard({
            slug: r[0],
            name: r[1],
            show_count: r[2],
            source_count: r[3],
            upstream_sources: r[4] ? [{ upstream_source: { name: "archive.org" }, upstream_identifier: r[4] }] : []
        });
        if (card) cards.push(card);
    }

    return Response.success(paginateItems(cards, page, 30));
}

function handleArtistTopMore(slug, page) {
    var meta = fetchArtistMeta(slug);
    var wrap = relistenGetJson("/artists/" + encodeURIComponent(slug) + "/shows/top");
    if (wrap.failure) return wrap.failure;
    var list = Array.isArray(wrap.data) ? wrap.data : [];

    var cards = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
        var card = buildShowCard(list[i], slug, meta.name, meta.artworkUrl);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            cards.push(card);
        }
    }

    return Response.success(paginateItems(cards, page, PAGE_SIZE));
}

function handleArtistYearMore(slug, year, page) {
    var meta = fetchArtistMeta(slug);
    var wrap = relistenGetJson("/artists/" + encodeURIComponent(slug) + "/years/" + encodeURIComponent(year));
    if (wrap.failure) return wrap.failure;
    var list = (wrap.data && Array.isArray(wrap.data.shows)) ? wrap.data.shows : [];

    // Sort newest first inside the year
    list.sort(function(a, b) {
        var da = String(a && a.display_date || "");
        var db = String(b && b.display_date || "");
        return db.localeCompare(da);
    });

    var cards = [];
    var seen = {};
    for (var i = 0; i < list.length; i++) {
        var card = buildShowCard(list[i], slug, meta.name, meta.artworkUrl);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            cards.push(card);
        }
    }

    return Response.success(paginateItems(cards, page, PAGE_SIZE));
}

function execute(input) {
    input = input || {};
    var which = trimText(input.input || "today") || "today";
    var page = input.next ? (parseInt(input.next, 10) || 1) : 1;

    if (which === "today") return handleTodayTab(page);
    if (which === "live") return handleLiveTab();
    if (which === "recent") return handleRecentTab();
    if (which === "artists") return handleArtistsTab(page);

    if (which.indexOf("artist_top:") === 0) {
        var topSlug = trimText(which.slice("artist_top:".length));
        if (!topSlug) return Response.error("Missing artist slug", { kind: ERROR_KIND.UNAVAILABLE });
        return handleArtistTopMore(topSlug, page);
    }

    if (which.indexOf("artist_year:") === 0) {
        var rest = which.slice("artist_year:".length);
        var parts = rest.split(":");
        if (parts.length < 2 || !parts[0] || !parts[1]) {
            return Response.error("Invalid artist year tab", { kind: ERROR_KIND.UNAVAILABLE });
        }
        return handleArtistYearMore(trimText(parts[0]), trimText(parts[1]), page);
    }

    return Response.error("Unknown tab: " + which, { kind: ERROR_KIND.UNAVAILABLE });
}
