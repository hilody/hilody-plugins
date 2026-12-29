load("common.js");

// The extra requests get 3 s after the songs, and end by second 12: the app stops the whole search, songs and all, at 20 s.
var EXTRA_MS = 3000;
var EXTRA_UNTIL_MS = 12000;

var KINDS = {
    playlists: { title: "Playlist & Album", type: "playlist", parse: parsePlaylistCard },
    artists: { title: "Nghệ sĩ", type: "artist", parse: parseArtistCard }
};

function kindCards(raw, filter) {
    var items = [];
    var seen = {};
    var list = Array.isArray(raw) ? raw : [];
    for (var i = 0; i < list.length; i++) {
        var card = KINDS[filter].parse(list[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            items.push(card);
        }
    }
    return items;
}

// One page of playlists or artists: { items, next }, or { failure }.
function searchKind(filter, query, page) {
    var res = zingGet("/search", { q: query, type: KINDS[filter].type, page: page, count: 20 });
    if (res.failure) return res;
    var raw = (res.data && Array.isArray(res.data.items)) ? res.data.items : [];
    return { items: kindCards(raw, filter), next: raw.length >= 20 ? String(page + 1) : null };
}

// The unfiltered page's playlists and artists, both from one request. It holds too few
// songs, without pages, to replace the song search. Best effort: the songs stand without it.
function extraSections(query, deadline) {
    var sections = [];
    var left = deadline - Date.now();
    if (left < 1000) return sections;
    try {
        var res = zingGet("/search/multi", { q: query }, left);
        if (res.failure) return sections;
        [["playlists", "list"], ["artists", "shelf"]].forEach(function (pair) {
            var filter = pair[0];
            var items = kindCards(res.data[filter], filter).slice(0, 10);
            if (items.length) sections.push({ title: KINDS[filter].title, layout: pair[1], items: items, more: { filter: filter } });
        });
    } catch (e) {}
    return sections;
}

function execute(input) {
    input = input || {};
    var extraDeadline = Date.now() + EXTRA_UNTIL_MS;
    var query = trimText(input.query || "");
    var filter = trimText(input.filter || "");
    var next = input.next ? trimText(input.next) : null;

    if (!query && !next) {
        return Response.success({ filters: [], sections: [], items: [], next: null });
    }

    var filters = [
        { title: "Bài hát", input: "songs", kind: "track" },
        { title: "Playlist & Album", input: "playlists", kind: "playlist" },
        { title: "Nghệ sĩ", input: "artists", kind: "artist" }
    ];

    // The unfiltered page has its own prefix: its sections changed shape.
    var cacheKey = (filter || next ? "s2:q:" : "s3:q:") + query + ":f:" + filter + (next ? (":n:" + next) : "");
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    // Direct link resolve
    var encodeId = extractEncodeId(query);
    if (encodeId && /https?:\/\//i.test(query) && !next) {
        var infoRes = zingGet("/song/get/info", { id: encodeId });
        if (!infoRes.failure && infoRes.data && infoRes.data.encodeId) {
            var item = parseTrackCard(infoRes.data);
            if (item) {
                var directPage = {
                    filters: filters,
                    sections: [
                        { title: "Bài hát", layout: "list", items: [item] }
                    ],
                    items: [item],
                    next: null
                };
                cacheSet(cacheKey, directPage, 120000);
                return Response.success(directPage);
            }
        }
    }

    var page = next ? (parseInt(next, 10) || 1) : 1;

    // Filter-specific searches
    if (filter === "playlists" || filter === "artists") {
        var found = searchKind(filter, query, page);
        if (found.failure) return found.failure;
        var kindPage = {
            filters: filters,
            sections: found.items.length ? [{ title: KINDS[filter].title, layout: "list", items: found.items }] : [],
            items: found.items,
            next: found.next
        };
        cacheSet(cacheKey, kindPage, 60000);
        return Response.success(kindPage);
    }

    // Default: song search via /search (supports pagination with page number)
    var searchRes = zingGet("/search", { q: query, type: "song", page: page, count: 20 });
    if (searchRes.failure) {
        return searchRes.failure;
    }

    var rawItems = (searchRes.data && Array.isArray(searchRes.data.items)) ? searchRes.data.items : [];
    var items = [];
    var seen = {};

    for (var i = 0; i < rawItems.length; i++) {
        var c = parseTrackCard(rawItems[i]);
        if (c && !seen[c.id]) {
            seen[c.id] = true;
            items.push(c);
        }
    }

    var nextToken = (rawItems.length >= 20) ? String(page + 1) : null;

    var result;
    if (filter === "songs" || next) {
        result = {
            filters: filters,
            items: items,
            next: nextToken
        };
    } else {
        var sections = [];
        if (items.length > 0) {
            sections.push({
                title: "Kết quả hàng đầu",
                layout: "top",
                items: [items[0]]
            });
            if (items.length > 1) {
                sections.push({ title: "Bài hát", layout: "list", items: items.slice(1), more: { filter: "songs" } });
            } else {
                sections[0].more = { filter: "songs" };
            }
        }
        if (!filter) sections = sections.concat(extraSections(query, Math.min(extraDeadline, Date.now() + EXTRA_MS)));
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
