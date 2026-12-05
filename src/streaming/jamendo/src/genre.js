load("common.js");

var GENRE_LIST = [
    { id: "pop", group: "Genres", color: "#ec4899", title: "Pop & R&B" },
    { id: "rock", group: "Genres", color: "#84cc16", title: "Rock & Alternative" },
    { id: "electronic", group: "Genres", color: "#3b82f6", title: "Electronic & Dance" },
    { id: "hiphop", group: "Genres", color: "#ef4444", title: "Hip-Hop & Rap" },
    { id: "jazz", group: "Genres", color: "#f59e0b", title: "Jazz & Blues" },
    { id: "classical", group: "Genres", color: "#8b5cf6", title: "Classical" },
    { id: "chillout", group: "Moods", color: "#10b981", title: "Chillout & Lofi" },
    { id: "ambient", group: "Moods", color: "#6366f1", title: "Ambient & Space" },
    { id: "soundtrack", group: "Genres", color: "#06b6d4", title: "Soundtrack" },
    { id: "metal", group: "Genres", color: "#1e293b", title: "Metal & Hardcore" }
];

function execute(input) {
    input = input || {};
    var genreId = trimText((typeof input === "string") ? input : (input.input || input.id || input.genre || ""));

    if (!genreId) {
        var catalog = [];
        for (var i = 0; i < GENRE_LIST.length; i++) {
            catalog.push({
                title: GENRE_LIST[i].title,
                group: GENRE_LIST[i].group,
                color: GENRE_LIST[i].color,
                input: GENRE_LIST[i].id,
                script: "genre.js"
            });
        }
        return Response.success(catalog);
    }

    var selectedTitle = genreId;
    for (var j = 0; j < GENRE_LIST.length; j++) {
        if (GENRE_LIST[j].id === genreId) {
            selectedTitle = GENRE_LIST[j].title;
            break;
        }
    }

    var next = input.next || "";
    var offset = next ? (parseInt(next, 10) || 0) : 0;
    var cacheKey = "genre:" + genreId + ":" + offset;
    var cached = cacheGet(cacheKey);
    if (cached) {
        return Response.success(cached);
    }

    var fetchWrap = jamendoGet("tracks/", {
        fuzzytags: genreId,
        limit: 20,
        offset: offset,
        order: "popularity_total",
        audioformat: getAudioQuality()
    });
    if (fetchWrap.failure) return fetchWrap.failure;

    var rawTracks = (fetchWrap.json && Array.isArray(fetchWrap.json.results)) ? fetchWrap.json.results : [];
    var items = [];
    var seen = {};

    for (var k = 0; k < rawTracks.length; k++) {
        var c = parseJamendoTrack(rawTracks[k]);
        if (c && !seen[c.id]) {
            seen[c.id] = true;
            items.push(c);
        }
    }

    var result = {
        id: genreId,
        title: selectedTitle,
        items: items,
        next: (rawTracks.length >= 20 && items.length > 0) ? String(offset + 20) : null
    };

    cacheSet(cacheKey, result, 300000);
    return Response.success(result);
}
