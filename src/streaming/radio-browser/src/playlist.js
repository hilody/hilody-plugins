load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText(input.id || input.query || "topvote");
    var next = input.next ? trimText(input.next) : null;
    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var limit = 25;

    var cacheKey = "pl:" + id + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var country = /^country:/.test(id) ? id.slice(8) : "";
    var path = "";
    var title = "Radio Stations";

    if (id === "topvote") {
        path = "/json/stations/topvote?limit=" + limit + "&offset=" + offset;
        title = "Top Voted Stations";
    } else if (id === "topclick") {
        path = "/json/stations/topclick?limit=" + limit + "&offset=" + offset;
        title = "Most Played Stations";
    } else if (country) {
        path = "/json/stations/bycountry/" + encodeURIComponent(country)
            + "?limit=" + limit + "&offset=" + offset + "&order=votes&reverse=true";
        title = "Stations in " + country;
    } else {
        path = "/json/stations/bytag/" + encodeURIComponent(id)
            + "?limit=" + limit
            + "&offset=" + offset
            + "&order=votes&reverse=true";
        title = "Radio Stations: " + id;
    }

    var stRes = fetchApi(path);
    if ((!stRes.ok || !Array.isArray(stRes.data) || stRes.data.length === 0) && !country && id !== "topvote" && id !== "topclick") {
        path = "/json/stations/bycountry/" + encodeURIComponent(id)
            + "?limit=" + limit
            + "&offset=" + offset
            + "&order=votes&reverse=true";
        stRes = fetchApi(path);
        title = "Stations in " + id;
    }

    var rawStations = (stRes.ok && Array.isArray(stRes.data)) ? stRes.data : [];
    var tracks = [];
    for (var i = 0; i < rawStations.length; i++) {
        var card = parseRadioCard(rawStations[i]);
        if (card) tracks.push(card);
    }

    var info = {
        kind: "playlist",
        id: id,
        title: title,
        artist: "Radio Browser",
        artworkUrl: tracks[0] ? tracks[0].artworkUrl : "",
        webUrl: "https://www.radio-browser.info"
    };

    var nextToken = (rawStations.length >= limit) ? String(offset + limit) : null;
    var result = {
        info: info,
        tracks: tracks,
        sections: [
            {
                title: "Stations",
                layout: "list",
                items: tracks
            }
        ],
        next: nextToken
    };

    cacheSet(cacheKey, result, 120000);
    return Response.success(result);
}
