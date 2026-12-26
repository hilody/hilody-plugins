load("common.js");

var GENRES = [
    { title: "Original Music (原创音乐)", group: "Genres", input: "原创音乐", script: "genre.js" },
    { title: "Covers (翻唱)", group: "Genres", input: "翻唱", script: "genre.js" },
    { title: "VOCALOID", group: "Genres", input: "VOCALOID", script: "genre.js" },
    { title: "Anime Music (动漫音乐)", group: "Genres", input: "动漫音乐", script: "genre.js" },
    { title: "Live Performance (演奏)", group: "Genres", input: "音乐现场", script: "genre.js" },
    { title: "Electronic (电音)", group: "Genres", input: "电音", script: "genre.js" },
    { title: "BGM & Soundtracks", group: "Moods", input: "影视BGM", script: "genre.js" },
    { title: "Lofi / Relax", group: "Moods", input: "治愈音乐", script: "genre.js" }
];

function execute(input) {
    input = input || {};
    var genre = trimText(input.input || input.query || "");

    if (genre) {
        var searchUrl = BILI_API_BASE + "/x/web-interface/search/type?search_type=video&keyword=" + encodeURIComponent(genre) + "&page=1&page_size=20";
        var rsp = fetchBili(searchUrl);
        if (!rsp.ok) {
            return Response.error("Bilibili HTTP " + rsp.status, { kind: ERROR_KIND.NETWORK });
        }
        var json = safeJsonParse(rsp.text());
        if (!json || json.code !== 0) {
            var err = biliApiError(json, "Invalid Bilibili genre response");
            return Response.error(err.message, { kind: err.kind });
        }
        var items = [];
        if (json && json.data && Array.isArray(json.data.result)) {
            for (var i = 0; i < json.data.result.length; i++) {
                var c = parseTrackCard(json.data.result[i]);
                if (c) items.push(c);
            }
        }
        return Response.success({
            items: items,
            next: null
        });
    }

    return Response.success(GENRES);
}
