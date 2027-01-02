load("common.js");

function execute(input) {
    startRequests();
    input = input || {};
    var url = trimText(input.url || "");
    if (!url) {
        return Response.error("Missing URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // The API knows only the bare host, not the www and mobile ones.
    var pageUrl = url.replace(/^(https?:\/\/)(?:www|m)\.(soundcloud\.com\/)/i, "$1$2").replace(/\/+(?=[?#]|$)/, "");
    var resolveUrl = SC_API_BASE + "/resolve?url=" + encodeURIComponent(pageUrl);
    var rsp = fetchWithAuth(resolveUrl);

    if (rsp.status === 404) {
        return Response.error("SoundCloud content not found for this URL", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (!rsp.ok) {
        return Response.error("Failed to resolve SoundCloud URL (HTTP " + rsp.status + ")", { kind: rsp.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.NETWORK });
    }

    var json = safeJsonParse(rsp.text());
    if (!json) {
        return Response.error("Invalid SoundCloud URL resolve response", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    var item = null;
    if (json.kind === "track") {
        item = parseTrackCard(json);
    } else if (json.kind === "playlist") {
        item = parsePlaylistCard(json);
    } else if (json.kind === "user") {
        item = parseUserCard(json);
    }

    if (!item) {
        return Response.error("Unsupported SoundCloud link type (" + json.kind + ")", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    return Response.success(item);
}
