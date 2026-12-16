load("common.js");

function execute(input) {
    input = input || {};
    var fileId = parseNumericId(input.id || "", "f");
    if (!fileId) {
        return Response.error("Mã tập phát thanh VOV Live không hợp lệ", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var res = vovGet(VOV_BASE + "/a-f" + fileId + ".html");
    if (res.status === 404) {
        return Response.error("Không tìm thấy tập âm thanh trên VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (res.status === 429) {
        return Response.error("VOV Live giới hạn tần suất (HTTP 429)", { kind: ERROR_KIND.RATE_LIMITED });
    }
    if (!res.ok) {
        return Response.error("VOV Live HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var parsed = parseFileHeaderHtml(res.text(), fileId);
    var audioUrl = parsed.audioUrl;
    if (!audioUrl) {
        return Response.error("Không tìm thấy đường dẫn tệp âm thanh trên VOV Live", { kind: ERROR_KIND.UNAVAILABLE });
    }
    if (/\.m3u8(?:$|\?)/i.test(audioUrl) || /stream\.vovlive\.vn|audio-lss\.vov\.vn/i.test(audioUrl)) {
        return Response.error("VOV Live không hỗ trợ phát luồng radio trực tiếp (HLS/live)", { kind: ERROR_KIND.UNSUPPORTED });
    }
    if (!isAllowedVovHost(audioUrl)) {
        return Response.error("Nguồn phát âm thanh nằm ngoài tên miền VOV Live", { kind: ERROR_KIND.UNSUPPORTED });
    }

    return Response.success({
        url: audioUrl,
        mimeType: detectMimeType(audioUrl),
        bitrate: 128,
        headers: {
            "User-Agent": VOV_UA,
            "Referer": VOV_BASE + "/"
        }
    });
}
