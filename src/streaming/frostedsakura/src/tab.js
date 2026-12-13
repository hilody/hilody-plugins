load("common.js");

function execute(input) {
    input = input || {};
    var path = trimText(input.input || "/Archive");
    var page = input.next ? parseInt(input.next, 10) : 1;
    if (!isFinite(page) || page < 1) page = 1;
    var perPage = 50;

    var res = fsApi("list", { path: path, page: page, per_page: perPage, refresh: false });
    if (!res.ok) return Response.error(res.error, { kind: res.kind });

    var content = Array.isArray(res.data.content) ? res.data.content : [];
    var items = [];
    for (var i = 0; i < content.length; i++) {
        var entry = content[i];
        if (!entry || !entry.is_dir) continue;
        var card = folderToAlbumCard(path.replace(/\/$/, "") + "/" + entry.name, entry);
        if (card) items.push(card);
    }

    var total = Number(res.data.total || 0);
    return Response.success({
        items: items,
        next: page * perPage < total ? String(page + 1) : null
    });
}
