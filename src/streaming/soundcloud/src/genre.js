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
    startRequests();
    input = input || {};
    var genre = trimText(input.input || input.query || "");

    if (genre) {
        var searchUrl = SC_API_BASE + "/search/tracks?q=" + encodeURIComponent(genre) + "&limit=20";
        var rsp = fetchWithAuth(searchUrl);
        var got = scList(rsp);
        if (got.failure) return got.failure;
        var items = [];
        for (var i = 0; i < got.list.length; i++) {
            var c = parseTrackCard(got.list[i]);
            if (c) items.push(c);
        }
        return Response.success({
            items: items,
            next: null
        });
    }

    return Response.success(GENRES);
}
