load("common.js");

function parseArtistSlug(rawId) {
    var s = trimText(rawId);
    if (!s) return "";
    if (s.indexOf("artist:") === 0) return trimText(s.slice("artist:".length));
    return s;
}

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var slug = parseArtistSlug(rawId);
    if (!slug) {
        return Response.error("Missing Relisten artist ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var artistWrap = relistenGetJson("/artists/" + encodeURIComponent(slug));
    if (artistWrap.failure) return artistWrap.failure;
    var artistObj = artistWrap.data || {};
    var name = cleanText(artistObj.name) || slugToDisplayName(slug);
    var archiveId = getArchiveCollectionId(artistObj);
    var artworkUrl = buildArchiveArtwork(archiveId);
    setCachedArtistMeta(slug, name, archiveId);

    // Fetch top shows and touring years
    var topWrap = relistenGetJson("/artists/" + encodeURIComponent(slug) + "/shows/top");
    var topShows = (!topWrap.failure && Array.isArray(topWrap.data)) ? topWrap.data : [];

    var yearsWrap = relistenGetJson("/artists/" + encodeURIComponent(slug) + "/years");
    var years = (!yearsWrap.failure && Array.isArray(yearsWrap.data)) ? yearsWrap.data : [];

    var validYears = [];
    for (var y = 0; y < years.length; y++) {
        var yr = years[y];
        if (yr && yr.year && (Number(yr.show_count) || 0) > 0) {
            validYears.push(yr);
        }
    }
    validYears.sort(function(a, b) {
        return String(a.year).localeCompare(String(b.year));
    });

    var firstYear = validYears.length ? String(validYears[0].year) : "";
    var latestYear = validYears.length ? String(validYears[validYears.length - 1].year) : "";

    var recentShows = [];
    if (latestYear) {
        var latestWrap = relistenGetJson("/artists/" + encodeURIComponent(slug) + "/years/" + encodeURIComponent(latestYear));
        if (!latestWrap.failure && latestWrap.data && Array.isArray(latestWrap.data.shows)) {
            recentShows = latestWrap.data.shows.slice();
            recentShows.sort(function(a, b) {
                return String(b && b.display_date || "").localeCompare(String(a && a.display_date || ""));
            });
        }
    }

    var topCards = [];
    var topSeen = {};
    for (var i = 0; i < topShows.length; i++) {
        var tc = buildShowCard(topShows[i], slug, name, artworkUrl);
        if (tc && !topSeen[tc.id]) {
            topSeen[tc.id] = true;
            topCards.push(tc);
        }
    }

    var recentCards = [];
    var recSeen = {};
    for (var j = 0; j < recentShows.length; j++) {
        var rc = buildShowCard(recentShows[j], slug, name, artworkUrl);
        if (rc && !recSeen[rc.id]) {
            recSeen[rc.id] = true;
            recentCards.push(rc);
        }
    }

    var sections = [];
    if (topCards.length > 0) {
        var topSec = {
            title: "Top Rated Concerts",
            layout: "list",
            items: topCards.slice(0, 10)
        };
        if (topCards.length > 10) {
            topSec.more = { script: "tab", input: "artist_top:" + slug };
        }
        sections.push(topSec);
    }

    if (recentCards.length > 0) {
        var recSec = {
            title: "Recent Concerts (" + latestYear + ")",
            layout: "list",
            items: recentCards.slice(0, 10)
        };
        if (recentCards.length > 10) {
            recSec.more = { script: "tab", input: "artist_year:" + slug + ":" + latestYear };
        }
        sections.push(recSec);
    }

    if (!sections.length) {
        return Response.error("No concerts available for " + name, { kind: ERROR_KIND.UNAVAILABLE });
    }

    var subParts = [];
    var showCount = Number(artistObj.show_count) || 0;
    var sourceCount = Number(artistObj.source_count) || 0;
    if (showCount > 0) subParts.push(formatNumber(showCount) + (showCount === 1 ? " show" : " shows"));
    if (firstYear && latestYear) {
        subParts.push(firstYear === latestYear ? firstYear : (firstYear + "–" + latestYear));
    }

    var descParts = [];
    if (showCount > 0) {
        descParts.push(
            name + " live concert archive with " + formatNumber(showCount) + " shows" +
            (sourceCount > 0 ? (" and " + formatNumber(sourceCount) + " recordings") : "") +
            (validYears.length > 1 ? (" spanning " + firstYear + "–" + latestYear) : "") + "."
        );
    }

    var info = {
        title: name,
        webUrl: buildArtistWebUrl(slug)
    };
    var sub = buildSafeSubtitle(subParts, name, "");
    if (sub) info.subtitle = sub;
    if (artworkUrl) info.artworkUrl = artworkUrl;
    if (descParts.length) info.description = cleanDescription(descParts.join("\n"));

    return Response.success({
        info: info,
        sections: sections
    });
}
