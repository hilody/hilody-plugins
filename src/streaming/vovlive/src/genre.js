load("common.js");

function execute(input) {
    input = input || {};
    var ch = trimText(input.input || "");
    if (ch) {
        var cursor = trimText(input.next || "");
        var res = fetchChannelAlbums(ch, cursor);
        if (!res.ok) {
            return Response.error(res.error || "Không tải được chuyên mục VOV Live", { kind: res.kind || ERROR_KIND.SERVER });
        }
        return Response.success({
            items: res.items,
            next: res.next
        });
    }

    var out = [];
    for (var i = 0; i < VOV_GENRES.length; i++) {
        out.push({
            title: VOV_GENRES[i].title,
            group: VOV_GENRES[i].group,
            input: VOV_GENRES[i].input,
            script: "genre.js"
        });
    }
    return Response.success(out);
}
