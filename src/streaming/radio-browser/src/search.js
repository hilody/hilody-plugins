load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    var next = input.next ? trimText(input.next) : null;
    var rawFilter = typeof input.filter === "string" ? trimText(input.filter) : "";
    var filter = rawFilter;
    var tagFilter = "";
    if (filter.indexOf("tag:") === 0) {
        tagFilter = trimText(filter.slice(4));
        filter = "bytag";
    } else if (filter === "tag") {
        filter = "tags";
    } else if (filter === "country") {
        filter = "countries";
    } else if (filter === "station") {
        filter = "stations";
    } else if (filter === "all") {
        filter = "";
    }

    // Cache check
    var cacheKey = "s:" + (rawFilter || "all") + ":q:" + query + (next ? (":n:" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Direct HTTP live stream link pasted. The app refuses a URL as a card id,
    // so the card is keyed by a stable hash of the URL and keeps it as webUrl
    // (stream.js takes the same key and rebuilds the URL from it).
    if (/^https?:\/\//i.test(query) && !next) {
        var directId = directStreamId(query);
        var card = {
            kind: "track",
            id: directId,
            title: "Live Radio Station",
            artist: "Live Audio Stream",
            artists: [{ id: "", title: "Live Audio Stream" }],
            artworkUrl: "",
            webUrl: query
        };
        var directRes = {
            filters: [],
            sections: [{ title: "Results", layout: "list", items: [card] }],
            items: [card],
            next: null
        };
        cacheSet(cacheKey, directRes, 120000);
        return Response.success(directRes);
    }

    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var limit = 20;

    var filters = [
        { title: "Stations", input: "stations" },
        { title: "Genres", input: "tags" },
        { title: "Countries", input: "countries" }
    ];

    var path = "";
    if (filter === "bytag" && tagFilter) {
        path = "/json/stations/bytag/" + encodeURIComponent(tagFilter) + "?limit=" + limit + "&offset=" + offset + "&order=votes&reverse=true";
    } else if (filter === "tags") {
        path = "/json/tags/" + encodeURIComponent(query || "") + "?limit=" + limit + "&offset=" + offset + "&order=stationcount&reverse=true";
    } else if (filter === "countries") {
        path = "/json/countries?order=stationcount&reverse=true&hidebroken=true";
    } else if (query) {
        path = "/json/stations/search?name=" + encodeURIComponent(query)
            + "&limit=" + limit
            + "&offset=" + offset
            + "&order=votes&reverse=true";
    } else {
        var country = "";
        try {
            if (typeof localConfig !== "undefined" && localConfig.getItem) {
                country = trimText(localConfig.getItem("country") || "");
            }
        } catch (e) {}

        if (country) {
            path = "/json/stations/bycountry/" + encodeURIComponent(country)
                + "?limit=" + limit
                + "&offset=" + offset
                + "&order=votes&reverse=true";
        } else {
            path = "/json/stations/topvote?limit=" + limit + "&offset=" + offset;
        }
    }

    var apiRes = fetchApi(path);
    if (!apiRes.ok || !Array.isArray(apiRes.data)) {
        return Response.error("Failed to connect to Radio Browser", { kind: ERROR_KIND.NETWORK });
    }

    var rawList = apiRes.data;
    var items = [];
    var seen = {};

    if (filter === "tags") {
        for (var i = 0; i < rawList.length; i++) {
            var tagCard = parseTagCard(rawList[i]);
            if (tagCard && !seen[tagCard.id]) {
                seen[tagCard.id] = true;
                items.push(tagCard);
            }
        }
    } else if (filter === "countries") {
        var qLower = query.toLowerCase();
        var matchedCountries = [];
        for (var j = 0; j < rawList.length; j++) {
            var cCard = parseCountryCard(rawList[j]);
            if (!cCard || seen[cCard.id]) continue;
            if (qLower && cCard.title.toLowerCase().indexOf(qLower) === -1) continue;
            seen[cCard.id] = true;
            matchedCountries.push(cCard);
        }
        items = matchedCountries.slice(offset, offset + limit);
        rawList = matchedCountries.slice(offset, offset + limit + 1);
    } else {
        for (var k = 0; k < rawList.length; k++) {
            var sCard = parseRadioCard(rawList[k]);
            if (sCard && !seen[sCard.id]) {
                seen[sCard.id] = true;
                items.push(sCard);
            }
        }
    }

    var nextToken = (filter === "countries" ? rawList.length > limit : rawList.length >= limit) ? String(offset + limit) : null;
    var result;
    if (filter === "stations" || filter === "bytag") {
        result = {
            filters: filters,
            items: items,
            next: nextToken
        };
    } else if (filter === "tags" || filter === "countries") {
        var title = filter === "tags" ? "Genres" : "Countries";
        result = {
            filters: filters,
            sections: items.length > 0 ? [{ title: title, layout: "list", items: items }] : [],
            items: items,
            next: nextToken
        };
    } else {
        var sections = [];
        if (items.length > 0) {
            sections.push({
                title: "Stations",
                layout: "list",
                items: items,
                more: { filter: "stations" }
            });
        }
        result = {
            filters: filters,
            sections: sections,
            items: items,
            next: nextToken
        };
    }

    cacheSet(cacheKey, result, 60000);
    return Response.success(result);
}
