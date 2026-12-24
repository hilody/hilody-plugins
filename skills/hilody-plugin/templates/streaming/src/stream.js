load("common.js");

/**
 * Resolve a playable audio stream URL for a track ID.
 *
 * Input:  { id: string, fresh?: boolean }
 * Output: Response.success({ url, mimeType, bitrate?, expiresAtMs?, headers? })
 */
function execute(input) {
    input = input || {};
    var id = String(input.id || "");
    if (!id) {
        return Response.error("Missing track ID", { kind: "unavailable" });
    }

    var quality = localConfig.getItem("quality") || "320";
    var res = fetch(API_BASE + "/v1/tracks/" + encodeURIComponent(id) + "/stream", {
        queries: { bitrate: quality },
        timeout: 15000
    });

    if (res.status === 404 || res.status === 410) {
        return Response.error("Track unavailable", { kind: "unavailable" });
    }
    if (!res.ok) {
        return Response.error("Stream resolution failed (" + res.status + ")", { kind: "server" });
    }

    var json = safeJsonParse(res.text());
    if (!json || !json.url) {
        return Response.error("Missing stream URL", { kind: "invalidResponse" });
    }

    return Response.success({
        url: String(json.url),
        mimeType: String(json.mimeType || "audio/mpeg"),
        bitrate: parseInt(quality, 10) || 128,
        expiresAtMs: json.expiresAtMs ? Number(json.expiresAtMs) : undefined
    });
}
