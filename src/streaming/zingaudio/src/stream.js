load("common.js");

function execute(input) {
    input = input || {};
    var raw = trimText(input.id || "");
    var parts = raw.split("#");
    var slug = extractBookSlug(parts[0]);
    var part = parseInt(parts[1] || "1", 10);
    if (!slug || !isFinite(part) || part < 1) {
        return Response.error("Invalid Zing Audio track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var pageUrl = listenPageUrl(slug) + "&_=" + Date.now();
    var pageRes = zaRequest(pageUrl);
    if (!pageRes.ok) {
        return Response.error("Zing Audio HTTP " + pageRes.status, { kind: ERROR_KIND.SERVER });
    }

    var cfg = parseAudioPageConfig(pageRes.text());
    if (!cfg || !cfg.url || !cfg.nonce || !cfg.postId) {
        return Response.error("Không tìm thấy cấu hình tập audio", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (!cfg.isVip && (cfg.server === "vip" || (cfg.freeParts > 0 && part > cfg.freeParts))) {
        return Response.error("Tập này yêu cầu tài khoản VIP trên Zing Audio", { kind: ERROR_KIND.AUTH_REQUIRED });
    }

    var body = "action=zingaudio_audio_url"
        + "&nonce=" + encodeURIComponent(cfg.nonce)
        + "&post_id=" + encodeURIComponent(cfg.postId)
        + "&part=" + encodeURIComponent(String(part))
        + "&server=" + encodeURIComponent(cfg.server || "")
        + "&provider=" + encodeURIComponent(cfg.provider || "");

    var res = fetch(cfg.url, {
        method: "POST",
        headers: {
            "User-Agent": ZA_UA,
            "Referer": pageUrl,
            "Origin": ZA_BASE,
            "X-Requested-With": "XMLHttpRequest",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
        },
        body: body,
        timeout: 15000
    });
    if (!res.ok) {
        return Response.error("Zing Audio stream HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var json = safeJsonParse(res.text());
    var audioUrl = json && json.success && json.data && json.data.url ? String(json.data.url) : "";
    if (!/^https?:\/\//i.test(audioUrl)) {
        return Response.error((json && json.data && json.data.message) || "Không lấy được link audio", { kind: ERROR_KIND.UNAVAILABLE });
    }

    return Response.success({
        url: audioUrl,
        mimeType: "audio/mpeg",
        bitrate: 128,
        headers: {
            "User-Agent": ZA_UA,
            "Referer": ZA_BASE + "/"
        }
    });
}
