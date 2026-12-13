load("common.js");

function execute(input) {
    input = input || {};
    var path = String(input.id || "");
    if (!path || path.indexOf("/") !== 0) {
        return Response.error("Invalid Frostedsakura file path", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var res = fsApi("get", { path: path });
    if (!res.ok || !res.data.raw_url) {
        return Response.error(res.error || "Missing raw_url from OpenList", { kind: res.kind || ERROR_KIND.UNAVAILABLE });
    }

    return Response.success({
        url: String(res.data.raw_url),
        mimeType: mimeFromFileName(res.data.name || path),
        bitrate: 192
    });
}
