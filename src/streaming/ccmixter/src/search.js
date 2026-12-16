load("common.js");

var PAGE_SIZE = 25;

var SEARCH_FILTERS = [
    { title: "Remixes", input: "remix" },
    { title: "Instrumentals", input: "instrumental" },
    { title: "Acapellas", input: "acapella" },
    { title: "Samples", input: "sample" }
];

var VALID_FILTERS = {
    "remix": true,
    "instrumental": true,
    "acapella": true,
    "sample": true
};

function execute(input) {
    input = input || {};
    var query = trimText((typeof input === "string") ? input : (input.query || ""));
    if (!query) {
        return Response.error("Please enter a search query", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var filter = typeof input.filter === "string" ? trimText(input.filter).toLowerCase() : "";
    if (!VALID_FILTERS[filter]) {
        filter = "";
    }

    var rawNext = input.next ? trimText(input.next) : null;
    var offset = rawNext ? (parseInt(rawNext, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var params = {
        search: query,
        sort: "rank",
        ord: "desc"
    };
    if (filter) {
        params.tags = filter;
    }

    var res = fetchPagedTracks(params, offset, PAGE_SIZE, rawNext, null);
    if (res.failure) return res.failure;

    return Response.success({
        filters: SEARCH_FILTERS,
        items: res.items,
        next: res.next
    });
}
