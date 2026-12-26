load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) return Response.success({ sections: [], items: [], next: null });

    var res = fetch(MT_BASE + "/podcast", {
        headers: { "User-Agent": MT_UA, "Referer": MT_BASE + "/" },
        timeout: 15000
    });
    if (!res.ok) {
        return Response.error("Machu Team HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }
    var items = parsePodcastCards(res.text(), query);
    return Response.success({
        sections: items.length > 0 ? [{ title: "Podcasts", layout: "list", items: items }] : [],
        items: [],
        next: null
    });
}
