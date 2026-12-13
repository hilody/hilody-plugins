load("common.js");

function execute(input) {
    input = input || {};
    var id = extractWorkId(input.url || "");
    if (!id) {
        return Response.error("ASMR.one work ID (RJ...) not found in URL", { kind: ERROR_KIND.UNAVAILABLE });
    }
    var res = apiGet("/api/work/" + encodeURIComponent(id) + "?v=2");
    if (!res.ok) return Response.error(res.error, { kind: res.kind });
    var card = parseWorkCard(res.json);
    if (!card) return Response.error("Invalid work metadata", { kind: ERROR_KIND.INVALID_RESPONSE });
    return Response.success(card);
}
