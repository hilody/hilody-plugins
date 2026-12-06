load("common.js");

var GENRES = [
    { title: "V-Pop", group: "Thể loại", input: "V-Pop", script: "genre.js" },
    { title: "Nhạc Trẻ", group: "Thể loại", input: "Nhạc Trẻ", script: "genre.js" },
    { title: "Rap Việt", group: "Thể loại", input: "Rap Việt", script: "genre.js" },
    { title: "Bolero", group: "Thể loại", input: "Bolero", script: "genre.js" },
    { title: "US-UK", group: "Thể loại", input: "US-UK", script: "genre.js" },
    { title: "K-Pop", group: "Thể loại", input: "K-Pop", script: "genre.js" },
    { title: "EDM", group: "Thể loại", input: "EDM", script: "genre.js" },
    { title: "Acoustic", group: "Tâm trạng", input: "Acoustic", script: "genre.js" },
    { title: "Lofi Chill", group: "Tâm trạng", input: "Lofi", script: "genre.js" },
    { title: "Cà Phê Sáng", group: "Tâm trạng", input: "Cà phê sáng", script: "genre.js" }
];

function execute(input) {
    input = input || {};
    var genre = trimText(input.input || input.query || "");

    if (genre) {
        var res = zingGet("/search/multi", { q: genre });
        var songs = [];
        if (!res.failure && res.data && Array.isArray(res.data.songs)) {
            for (var i = 0; i < res.data.songs.length; i++) {
                var c = parseTrackCard(res.data.songs[i]);
                if (c) songs.push(c);
            }
        }
        return Response.success({
            sections: [
                {
                    title: genre,
                    layout: "list",
                    items: songs
                }
            ],
            next: null
        });
    }

    return Response.success(GENRES);
}
