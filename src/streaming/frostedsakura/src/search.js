load("common.js");

function execute(input) {
    input = input || {};
    var query = trimText(input.query || "");
    if (!query) return Response.success({ sections: [], items: [], next: null });

    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;
    var perPage = 50;

    var res = fsApi("search", { parent: "/", keywords: query, scope: 1, page: page, per_page: perPage });
    if (!res.ok) return Response.error(res.error, { kind: res.kind });

    var content = Array.isArray(res.data.content) ? res.data.content : [];
    var items = [];
    for (var i = 0; i < content.length; i++) {
        var entry = content[i];
        if (!entry || !entry.name) continue;
        var parent = String(entry.parent || "").replace(/^\/zshare/, "");
        var fullPath = (parent === "/" ? "" : parent) + "/" + entry.name;
        var card = folderToAlbumCard(fullPath, entry);
        if (card) items.push(card);
    }

    var total = Number(res.data.total || 0);
    if (!items.length) return Response.success({ sections: [], items: [], next: null });
    return Response.success({
        sections: [{ title: "Archives", layout: "list", items: items }],
        next: page * perPage < total ? String(page + 1) : null
    });
}
