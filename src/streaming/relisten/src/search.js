load("common.js");

var PAGE_SIZE = 20;

function extractSearchCards(data) {
    var artistCards = [];
    var artistSeen = {};
    var rawArtists = Array.isArray(data && data.Artists) ? data.Artists : [];
    for (var i = 0; i < rawArtists.length; i++) {
        var ac = buildArtistCard(rawArtists[i]);
        if (ac && !artistSeen[ac.id]) {
            artistSeen[ac.id] = true;
            artistCards.push(ac);
        }
    }

    var showCards = [];
    var showSeen = {};

    // First, explicit Shows matches (e.g. date queries like "1977-05-08")
    var rawShows = Array.isArray(data && data.Shows) ? data.Shows : [];
    for (var j = 0; j < rawShows.length; j++) {
        var sh = rawShows[j];
        var sc = buildShowCard(sh, null, null, "");
        if (sc && !showSeen[sc.id]) {
            showSeen[sc.id] = true;
            showCards.push(sc);
        }
    }

    // Next, Sources matches (deduplicated per artist + show date)
    var rawSources = Array.isArray(data && data.Sources) ? data.Sources : [];
    for (var k = 0; k < rawSources.length; k++) {
        var src = rawSources[k];
        if (!src || !src.display_date || !src.slim_artist || !src.slim_artist.slug) continue;
        var slug = trimText(src.slim_artist.slug);
        var aName = cleanText(src.slim_artist.name) || slugToDisplayName(slug);
        var artUrl = "";
        if (
            src.upstream_identifier &&
            slug !== "phish" &&
            slug !== "trey" &&
            !/^\d+$/.test(String(src.upstream_identifier))
        ) {
            artUrl = buildArchiveArtwork(src.upstream_identifier);
        }
        var card = buildShowCard(src, slug, aName, artUrl);
        if (card && !showSeen[card.id]) {
            showSeen[card.id] = true;
            showCards.push(card);
        }
    }

    return {
        artists: artistCards,
        shows: showCards
    };
}

function searchArtistsLocalFallback(query) {
    var wrap = relistenGetJson("/artists");
    if (wrap.failure || !Array.isArray(wrap.data)) return [];
    var q = cleanText(query).toLowerCase();
    if (!q) return [];
    var matches = [];
    for (var i = 0; i < wrap.data.length; i++) {
        var a = wrap.data[i];
        if (!a || !a.slug) continue;
        var name = String(a.name || "").toLowerCase();
        var slug = String(a.slug || "").toLowerCase();
        if (name.indexOf(q) !== -1 || slug.indexOf(q) !== -1) {
            matches.push(a);
        }
    }
    matches.sort(function(a, b) {
        return (Number(b.show_count) || 0) - (Number(a.show_count) || 0);
    });
    var cards = [];
    for (var j = 0; j < matches.length; j++) {
        var c = buildArtistCard(matches[j]);
        if (c) cards.push(c);
    }
    return cards;
}

function execute(input) {
    input = input || {};
    var query = cleanText((typeof input === "string") ? input : (input.query || ""));
    if (!query) {
        return Response.error("Please enter a search query", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var filter = typeof input.filter === "string" ? trimText(input.filter).toLowerCase() : "";
    if (filter === "all") filter = "";
    var page = input.next ? (parseInt(input.next, 10) || 1) : 1;

    var filters = [
        { title: "Bands", input: "artists", kind: "artist" },
        { title: "Concerts", input: "shows", kind: "album" }
    ];

    var wrap = relistenGetJson("/search?q=" + encodeURIComponent(query));
    if (wrap.failure) return wrap.failure;

    var extracted = extractSearchCards(wrap.data);

    if (filter === "artists") {
        var artistsList = extracted.artists;
        if (!artistsList.length) {
            artistsList = searchArtistsLocalFallback(query);
        }
        var aPaged = paginateItems(artistsList, page, PAGE_SIZE);
        return Response.success({
            filters: filters,
            items: aPaged.items,
            next: aPaged.next
        });
    }

    if (filter === "shows") {
        var sPaged = paginateItems(extracted.shows, page, PAGE_SIZE);
        return Response.success({
            filters: filters,
            items: sPaged.items,
            next: sPaged.next
        });
    }

    // Default unfiltered view: sections
    var sections = [];
    if (extracted.artists.length > 0) {
        sections.push({
            title: "Bands",
            layout: "shelf",
            items: extracted.artists.slice(0, 12),
            more: { filter: "artists" }
        });
    }
    if (extracted.shows.length > 0) {
        sections.push({
            title: "Live Concerts",
            layout: "list",
            items: extracted.shows.slice(0, 20),
            more: { filter: "shows" }
        });
    }

    if (!sections.length) {
        var fallbackArtists = searchArtistsLocalFallback(query);
        if (fallbackArtists.length) {
            sections.push({
                title: "Bands",
                layout: "list",
                items: fallbackArtists.slice(0, 20)
            });
        }
    }

    if (sections.length) {
        return Response.success({
            filters: filters,
            sections: sections,
            next: null
        });
    }

    return Response.success({
        filters: filters,
        items: [],
        next: null
    });
}
