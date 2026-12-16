load("common.js");

function execute(input) {
    input = input || {};
    var ch = trimText(input.input || "ch:3");
    var cursor = trimText(input.next || "");

    var res = fetchChannelAlbums(ch, cursor);
    if (!res.ok) {
        return Response.error(res.error || "Không tải được danh sách VOV Live", { kind: res.kind || ERROR_KIND.SERVER });
    }

    return Response.success({
        items: res.items,
        next: res.next
    });
}
