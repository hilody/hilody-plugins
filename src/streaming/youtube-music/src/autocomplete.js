load("common.js");
load("ytm.js");

function execute(input) {
    var query = trimText((input && input.query) || "");
    if (!query) return Response.success([]);

    var wrap;
    try {
        wrap = ytmRequest({ input: query }, "music/get_search_suggestions");
    } catch (e) {
        return Response.error("Failed to load suggestions", { kind: ERROR_KIND.NETWORK });
    }
    if (wrap.failure) return wrap.failure;
    var rows = collectRenderers(wrap.json, "searchSuggestionRenderer");
    var suggestions = [];
    for (var i = 0; i < rows.length && suggestions.length < 10; i++) {
        var text = trimText(getTextValue(rows[i].suggestion));
        if (text && text.length <= 200) suggestions.push(text);
    }
    return Response.success(suggestions);
}
