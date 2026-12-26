load("common.js");

// The band number and name from its own page.
function bandOfHost(host) {
    var got = bandcampGet("https://" + host.toLowerCase() + "/music");
    if (got.failure) return got;
    var attr = got.res.text().match(/data-band="([^"]+)"/);
    var band = attr ? safeJsonParse(decodeHtml(attr[1])) : null;
    if (!band || !band.id || !band.name) {
        return { failure: Response.error("Invalid Bandcamp artist page", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    return { id: String(band.id), name: band.name };
}

function bandOfNumber(id) {
    var res = fetch("https://bandcamp.com/api/mobile/24/band_details", {
        method: "POST",
        headers: { "User-Agent": USER_AGENT, "Content-Type": "application/json" },
        body: JSON.stringify({ band_id: Number(id) }),
        timeout: 15000
    });
    if (!res.ok) {
        return { failure: Response.error("Bandcamp HTTP " + res.status, { kind: ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(res.text());
    if (!json || !json.name) {
        return { failure: Response.error("Bandcamp artist not found", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    return { id: String(id), name: json.name };
}

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var artistName = trimText(rawId);

    if (!artistName) {
        return Response.error("Missing Bandcamp artist info", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "artist2:" + artistName;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // A card ID is the artist's host or band number; anything else is a name.
    var bandId = "";
    var query = artistName;
    var hostMatch = artistName.match(/^(?:https?:\/\/)?([a-z0-9-]+\.bandcamp\.com)/i);
    if (hostMatch || /^\d+$/.test(artistName)) {
        var band = hostMatch ? bandOfHost(hostMatch[1]) : bandOfNumber(artistName);
        if (band.failure) return band.failure;
        bandId = band.id;
        query = band.name;
    }

    var fetchWrap = bandcampGet("https://bandcamp.com/api/fuzzysearch/2/app_autocomplete?q=" + encodeURIComponent(query));
    if (fetchWrap.failure) return fetchWrap.failure;

    var json = null;
    try {
        json = fetchWrap.res.json();
    } catch (e) {
        return Response.error("Invalid artist response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var rawResults = (json && Array.isArray(json.results)) ? json.results : [];
    var tracks = [];
    var albums = [];
    var others = [];
    var displayTitle = query;
    var artworkUrl = "";

    for (var i = 0; i < rawResults.length; i++) {
        var it = rawResults[i];
        if (bandId && String(it.type === "b" ? it.id : it.band_id) !== bandId) continue;
        if (it.type === "b" && !artworkUrl && it.img) {
            artworkUrl = upgradeBandcampArtworkUrl(it.img, "artist");
            displayTitle = it.name;
        }
        var card = parseBandcampSearchItem(it);
        if (!card) continue;
        if (card.kind === "track") tracks.push(card);
        else if (card.kind === "album") albums.push(card);
        else if (!bandId) others.push(card);
    }

    var sections = [];
    if (albums.length) sections.push({ title: "Albums", layout: "shelf", items: albums });
    if (others.length) sections.push({ title: "Artists", layout: "shelf", items: others });

    // The app lists only tracks under `items`: the rest goes in sections.
    var result = {
        kind: "artist",
        id: /^https?:\/\//i.test(rawId) ? encodeBandcampId(rawId) : rawId,
        title: displayTitle,
        artworkUrl: artworkUrl,
        items: tracks,
        sections: sections
    };

    cacheSet(cacheKey, result, 300000);
    return Response.success(result);
}
