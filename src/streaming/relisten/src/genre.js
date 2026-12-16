load("common.js");

var PAGE_SIZE = 25;

var GENRE_CATALOG = [
    // Iconic Jam Bands
    { title: "Grateful Dead", group: "Legendary Jam Bands", input: "artist:grateful-dead" },
    { title: "Phish", group: "Legendary Jam Bands", input: "artist:phish" },
    { title: "Widespread Panic", group: "Legendary Jam Bands", input: "artist:wsp" },
    { title: "String Cheese Incident", group: "Legendary Jam Bands", input: "artist:sci" },
    { title: "Umphrey's McGee", group: "Legendary Jam Bands", input: "artist:umphreys" },
    { title: "moe.", group: "Legendary Jam Bands", input: "artist:moe" },
    { title: "Disco Biscuits", group: "Legendary Jam Bands", input: "artist:disco-biscuits" },

    // Modern Live Favorites
    { title: "King Gizzard & the Lizard Wizard", group: "Modern Live Favorites", input: "artist:kgatlw" },
    { title: "Billy Strings", group: "Modern Live Favorites", input: "artist:billy-strings" },
    { title: "Goose", group: "Modern Live Favorites", input: "artist:goose" },
    { title: "Joe Russo's Almost Dead", group: "Modern Live Favorites", input: "artist:jrad" },
    { title: "Dead and Company", group: "Modern Live Favorites", input: "artist:dead-and-co" },
    { title: "Ween", group: "Modern Live Favorites", input: "artist:ween" },

    // Bluegrass & Roots
    { title: "Yonder Mountain String Band", group: "Bluegrass & Roots", input: "artist:yonder" },
    { title: "Railroad Earth", group: "Bluegrass & Roots", input: "artist:railroad-earth" },
    { title: "Infamous Stringdusters", group: "Bluegrass & Roots", input: "artist:stringdusters" },
    { title: "Keller Williams", group: "Bluegrass & Roots", input: "artist:keller-williams" },

    // Iconic Live Years
    { title: "Grateful Dead · 1977", group: "Iconic Live Years", input: "year:grateful-dead:1977" },
    { title: "Grateful Dead · 1972", group: "Iconic Live Years", input: "year:grateful-dead:1972" },
    { title: "Phish · 1997", group: "Iconic Live Years", input: "year:phish:1997" },
    { title: "Phish · 1994", group: "Iconic Live Years", input: "year:phish:1994" },
    { title: "King Gizzard · 2024", group: "Iconic Live Years", input: "year:kgatlw:2024" },
    { title: "Billy Strings · 2024", group: "Iconic Live Years", input: "year:billy-strings:2024" },
    { title: "Goose · 2024", group: "Iconic Live Years", input: "year:goose:2024" }
];

function execute(input) {
    input = input || {};
    var token = trimText((typeof input === "string") ? input : (input.input || input.id || ""));

    // Shape A genre home list (no network calls required)
    if (!token) {
        var list = [];
        for (var i = 0; i < GENRE_CATALOG.length; i++) {
            list.push({
                title: GENRE_CATALOG[i].title,
                group: GENRE_CATALOG[i].group,
                input: GENRE_CATALOG[i].input,
                script: "genre.js"
            });
        }
        return Response.success(list);
    }

    var page = input.next ? (parseInt(input.next, 10) || 1) : 1;

    if (token.indexOf("artist:") === 0) {
        var slug = trimText(token.slice("artist:".length));
        if (!slug) return Response.error("Invalid artist genre token", { kind: ERROR_KIND.UNAVAILABLE });

        var meta = fetchArtistMeta(slug);
        var wrap = relistenGetJson("/artists/" + encodeURIComponent(slug) + "/shows/top");
        if (wrap.failure) return wrap.failure;

        var shows = Array.isArray(wrap.data) ? wrap.data : [];
        var cards = [];
        var seen = {};
        for (var j = 0; j < shows.length; j++) {
            var card = buildShowCard(shows[j], slug, meta.name, meta.artworkUrl);
            if (card && !seen[card.id]) {
                seen[card.id] = true;
                cards.push(card);
            }
        }
        return Response.success(paginateItems(cards, page, PAGE_SIZE));
    }

    if (token.indexOf("year:") === 0) {
        var parts = token.slice("year:".length).split(":");
        var ySlug = trimText(parts[0] || "");
        var year = trimText(parts[1] || "");
        if (!ySlug || !year) return Response.error("Invalid year genre token", { kind: ERROR_KIND.UNAVAILABLE });

        var yMeta = fetchArtistMeta(ySlug);
        var yWrap = relistenGetJson("/artists/" + encodeURIComponent(ySlug) + "/years/" + encodeURIComponent(year));
        if (yWrap.failure) return yWrap.failure;

        var yShows = (yWrap.data && Array.isArray(yWrap.data.shows)) ? yWrap.data.shows : [];
        // Sort by highest rating, then soundboard, then source count
        yShows.sort(function(a, b) {
            var ra = Number(a && a.avg_rating) || 0;
            var rb = Number(b && b.avg_rating) || 0;
            if (ra !== rb) return rb - ra;
            var sa = (a && a.has_soundboard_source) ? 1 : 0;
            var sb = (b && b.has_soundboard_source) ? 1 : 0;
            if (sa !== sb) return sb - sa;
            return (Number(b && b.source_count) || 0) - (Number(a && a.source_count) || 0);
        });

        var yCards = [];
        var ySeen = {};
        for (var k = 0; k < yShows.length; k++) {
            var yCard = buildShowCard(yShows[k], ySlug, yMeta.name, yMeta.artworkUrl);
            if (yCard && !ySeen[yCard.id]) {
                ySeen[yCard.id] = true;
                yCards.push(yCard);
            }
        }
        return Response.success(paginateItems(yCards, page, PAGE_SIZE));
    }

    return Response.error("Unknown Relisten category: " + token, { kind: ERROR_KIND.UNAVAILABLE });
}
