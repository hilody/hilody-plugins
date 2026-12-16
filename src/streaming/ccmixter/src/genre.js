load("common.js");

var PAGE_SIZE = 25;

var GENRE_LIST = [
    { input: "electronic", title: "Electronic", group: "Genres" },
    { input: "hip_hop", title: "Hip-Hop", group: "Genres" },
    { input: "rock", title: "Rock", group: "Genres" },
    { input: "jazz", title: "Jazz", group: "Genres" },
    { input: "pop", title: "Pop", group: "Genres" },
    { input: "acoustic", title: "Acoustic", group: "Genres" },
    { input: "folk", title: "Folk", group: "Genres" },
    { input: "blues", title: "Blues", group: "Genres" },
    { input: "funk", title: "Funk", group: "Genres" },
    { input: "soul", title: "Soul", group: "Genres" },
    { input: "classical", title: "Classical", group: "Genres" },
    { input: "reggae", title: "Reggae", group: "Genres" },
    { input: "house", title: "House", group: "Genres" },
    { input: "trip_hop", title: "Trip-Hop", group: "Genres" },
    { input: "ambient", title: "Ambient", group: "Moods & Themes" },
    { input: "chill", title: "Chill", group: "Moods & Themes" },
    { input: "downtempo", title: "Downtempo", group: "Moods & Themes" },
    { input: "experimental", title: "Experimental", group: "Moods & Themes" },
    { input: "music_for_film", title: "Film & Soundtrack", group: "Moods & Themes" },
    { input: "remix", title: "Remixes", group: "Formats" },
    { input: "instrumental", title: "Instrumentals", group: "Formats" },
    { input: "acapella", title: "Acapellas", group: "Formats" },
    { input: "editorial_pick", title: "Editor's Picks", group: "Formats" }
];

function execute(input) {
    input = input || {};
    var genreTag = trimText((typeof input === "string") ? input : (input.input || input.id || ""));

    if (!genreTag) {
        var list = [];
        for (var i = 0; i < GENRE_LIST.length; i++) {
            list.push({
                title: GENRE_LIST[i].title,
                input: GENRE_LIST[i].input,
                group: GENRE_LIST[i].group
            });
        }
        return Response.success(list);
    }

    if (!/^[a-z0-9_+-]{1,64}$/i.test(genreTag)) {
        return Response.error("Invalid ccMixter genre tag", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var rawNext = input.next ? trimText(input.next) : null;
    var offset = rawNext ? (parseInt(rawNext, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var res = fetchPagedTracks({
        tags: genreTag,
        sort: "rank",
        ord: "desc"
    }, offset, PAGE_SIZE, rawNext, null);
    if (res.failure) return res.failure;

    return Response.success({
        items: res.items,
        next: res.next
    });
}
