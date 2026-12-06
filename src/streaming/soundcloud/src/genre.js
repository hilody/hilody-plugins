load("common.js");

var GENRES = [
    { title: "Electronic", group: "Genres", input: "electronic", script: "genre.js" },
    { title: "Dance & EDM", group: "Genres", input: "edm", script: "genre.js" },
    { title: "Hip-Hop & Rap", group: "Genres", input: "hiphop", script: "genre.js" },
    { title: "Pop", group: "Genres", input: "pop", script: "genre.js" },
    { title: "R&B & Soul", group: "Genres", input: "r&b", script: "genre.js" },
    { title: "Rock", group: "Genres", input: "rock", script: "genre.js" },
    { title: "Deep House", group: "Moods", input: "deep house", script: "genre.js" },
    { title: "Lo-fi Chill", group: "Moods", input: "lofi", script: "genre.js" },
    { title: "Ambient", group: "Moods", input: "ambient", script: "genre.js" },
    { title: "Piano", group: "Moods", input: "piano solo", script: "genre.js" }
];

function execute(input) {
    input = input || {};
    var genre = trimText(input.input || input.query || "");

    if (genre) {
        var searchUrl = SC_API_BASE + "/search/tracks?q=" + encodeURIComponent(genre) + "&limit=20";
        var rsp = fetchWithAuth(searchUrl);
        var json = rsp.ok ? safeJsonParse(rsp.text()) : null;
        var items = [];
        if (json && Array.isArray(json.collection)) {
            for (var i = 0; i < json.collection.length; i++) {
                var c = parseTrackCard(json.collection[i]);
                if (c) items.push(c);
            }
        }
        return Response.success({
            sections: [
                {
                    title: genre,
                    layout: "list",
                    items: items
                }
            ],
            next: null
        });
    }

    return Response.success(GENRES);
}
