load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) {
        return Response.success([]);
    }

    var res = jioGet("autocomplete.get", { query: query });
    if (res.failure || !res.data || typeof res.data !== "object") {
        return Response.success([]);
    }

    var data = res.data;
    var groups = ["topquery", "songs", "artists", "albums", "playlists"];
    var suggestions = [];
    var seen = {};

    for (var g = 0; g < groups.length && suggestions.length < 10; g++) {
        var bucket = data[groups[g]];
        var list = (bucket && Array.isArray(bucket.data)) ? bucket.data : [];
        for (var i = 0; i < list.length && suggestions.length < 10; i++) {
            var item = list[i];
            if (!item || typeof item !== "object") continue;
            var title = cleanText(item.title || item.name || "");
            if (!title || title.length > 200) continue;
            var key = title.toLowerCase();
            if (seen[key]) continue;
            seen[key] = true;
            suggestions.push(title);
        }
    }

    return Response.success(suggestions);
}
