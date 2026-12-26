load("common.js");

var GENRES = [
    { title: "Pop", group: "Genres", input: "Pop top hits", script: "genre.js" },
    { title: "K-Pop", group: "Genres", input: "K-Pop hits", script: "genre.js" },
    { title: "J-Pop", group: "Genres", input: "J-Pop top hits", script: "genre.js" },
    { title: "EDM", group: "Genres", input: "EDM festival hits", script: "genre.js" },
    { title: "Hip-Hop & Rap", group: "Genres", input: "Hip Hop Rap top hits", script: "genre.js" },
    { title: "R&B & Soul", group: "Genres", input: "R&B Soul music hits", script: "genre.js" },
    { title: "Rock", group: "Genres", input: "Rock hits", script: "genre.js" },
    { title: "Lofi Chill", group: "Moods", input: "Lofi chill beats", script: "genre.js" },
    { title: "Acoustic", group: "Moods", input: "Acoustic relaxing music", script: "genre.js" },
    { title: "Focus", group: "Moods", input: "Focus study instrumental music", script: "genre.js" },
    { title: "Sleep", group: "Moods", input: "Relaxing sleep music", script: "genre.js" },
    { title: "Workout", group: "Moods", input: "Workout gym motivation music", script: "genre.js" }
];

function execute(input) {
    input = input || {};

    // If called with {input: "..."} to view a specific genre
    var genreQuery = trimText(input.input || input.query || "");
    if (genreQuery) {
        var searchUrl = YT_BASE + "/results?search_query=" + encodeURIComponent(genreQuery) + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
        var searchRsp = fetch(searchUrl, { headers: buildPreferredHeaders() });
        if (!searchRsp.ok) {
            return Response.error("Failed to load YouTube genre (" + searchRsp.status + ")", { kind: ERROR_KIND.NETWORK });
        }
        var initialData = extractInitialDataFromHtml(searchRsp.text());
        if (!initialData) {
            return Response.error("Invalid YouTube genre response", { kind: ERROR_KIND.INVALID_RESPONSE });
        }
        var parsed = parseCardsFromInitialData(initialData);

        return Response.success({
            items: parsed.items,
            next: parsed.next
        });
    }

    // Default: Return genre list
    return Response.success(GENRES);
}
