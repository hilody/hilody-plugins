load("common.js");

var GENRES = [
    { title: "Pop", group: "Genres", color: "#3b82f6", input: "Pop top hits", script: "genre.js" },
    { title: "K-Pop", group: "Genres", color: "#ec4899", input: "K-Pop hits", script: "genre.js" },
    { title: "J-Pop", group: "Genres", color: "#e11d48", input: "J-Pop top hits", script: "genre.js" },
    { title: "EDM", group: "Genres", color: "#f59e0b", input: "EDM festival hits", script: "genre.js" },
    { title: "Hip-Hop & Rap", group: "Genres", color: "#ef4444", input: "Hip Hop Rap top hits", script: "genre.js" },
    { title: "R&B & Soul", group: "Genres", color: "#6366f1", input: "R&B Soul music hits", script: "genre.js" },
    { title: "Rock", group: "Genres", color: "#84cc16", input: "Rock hits", script: "genre.js" },
    { title: "Lofi Chill", group: "Moods", color: "#8b5cf6", input: "Lofi chill beats", script: "genre.js" },
    { title: "Acoustic", group: "Moods", color: "#10b981", input: "Acoustic relaxing music", script: "genre.js" },
    { title: "Focus", group: "Moods", color: "#06b6d4", input: "Focus study instrumental music", script: "genre.js" },
    { title: "Sleep", group: "Moods", color: "#1e293b", input: "Relaxing sleep music", script: "genre.js" },
    { title: "Workout", group: "Moods", color: "#f97316", input: "Workout gym motivation music", script: "genre.js" }
];

function execute(input) {
    input = input || {};

    // If called with {input: "..."} to view a specific genre
    var genreQuery = trimText(input.input || input.query || "");
    if (genreQuery) {
        var searchUrl = YT_BASE + "/results?search_query=" + encodeURIComponent(genreQuery) + "&hl=" + YT_PREFERRED_HL + "&gl=" + getYoutubeGl();
        var searchRsp = fetch(searchUrl, { headers: buildPreferredHeaders() });
        var searchHtml = searchRsp.text();
        var initialData = extractInitialDataFromHtml(searchHtml);
        var parsed = initialData ? parseCardsFromInitialData(initialData) : { items: [], next: null };

        return Response.success({
            sections: [
                {
                    title: genreQuery,
                    layout: "list",
                    items: parsed.items
                }
            ],
            next: parsed.next
        });
    }

    // Default: Return genre list
    return Response.success(GENRES);
}
