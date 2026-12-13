load("common.js");

function execute(input) {
    input = input || {};
    var url = trimText(input.url || "");
    var m = url.match(/\/id(\d+)/i);
    if (!m || !m[1]) {
        return Response.error("Apple Podcasts ID not found in URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var res = fetchItunesJson(ITUNES_BASE + "/lookup?id=" + encodeURIComponent(m[1]) + "&entity=podcast");
    if (!res.ok) return Response.error(res.error, { kind: res.kind });
    var results = Array.isArray(res.json.results) ? res.json.results : [];
    if (results.length === 0) {
        return Response.error("Podcast not found", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var card = parsePodcastShowResult(results[0]);
    if (!card) {
        return Response.error("Invalid podcast metadata", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    return Response.success(card);
}
