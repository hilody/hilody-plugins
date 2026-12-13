load("common.js");

function execute(input) {
    input = input || {};
    var keyword = trimText(input.input || "");
    var res = fetch(MT_BASE + "/podcast", {
        headers: { "User-Agent": MT_UA, "Referer": MT_BASE + "/" },
        timeout: 15000
    });
    if (!res.ok) {
        return Response.error("Machu Team HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }
    var items = parsePodcastCards(res.text(), keyword);
    return Response.success({ items: items, next: null });
}
