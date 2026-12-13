load("common.js");

function execute(input) {
    input = input || {};
    var handle = extractSongHandle(input.id || "");
    if (!handle) {
        return Response.error("Invalid 5sing track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var parts = handle.split("$");
    var songType = parts[0];
    var songId = parts[1];

    var params = {
        appid: "3146",
        clienttime: String(Math.ceil(Date.now() / 1000)),
        clientver: "610850",
        dfid: "-",
        from: "com.sing.client.player",
        mid: "114514",
        songfields: "ID,SN,SK,SW,SS,ST,SI,CT,M,S,ZQ,WO,ZC,HY,YG,CK,D,RQ,DD,E,R,RC,SG,C,CS,LV,LG,SY,UID,PT,SCSR,SC,KM5",
        songid: songId,
        songtype: songType,
        token: "",
        userfields: "ID,NN,I,YCRQ,FCRQ",
        uuid: "-"
    };

    var keys = Object.keys(params).sort();
    var signText = "";
    for (var i = 0; i < keys.length; i++) {
        signText += keys[i] + "=" + params[keys[i]];
    }
    params.signature = md5(FIVESING_SECRET + signText + FIVESING_SECRET);

    var res = fetch(FIVESING_STREAM_API, {
        headers: { "User-Agent": FIVESING_UA },
        queries: params,
        timeout: 15000
    });
    if (!res.ok) {
        return Response.error("5sing stream API HTTP " + res.status, { kind: ERROR_KIND.SERVER });
    }

    var json = safeJsonParse(res.text());
    if (!json || !json.success || !json.data) {
        return Response.error((json && json.message) || "Failed to resolve 5sing audio URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var song = json.data;
    var quality = "hq";
    try {
        if (typeof localConfig !== "undefined" && localConfig && localConfig.getItem("quality")) {
            quality = String(localConfig.getItem("quality"));
        }
    } catch (e) {}

    var order;
    if (quality === "sq") {
        order = [
            { url: song.squrl || song.squrl_backup, bitrate: 900, mime: "audio/flac" },
            { url: song.hqurl || song.hqurl_backup, bitrate: 320, mime: "audio/mpeg" },
            { url: song.lqurl || song.lqurl_backup, bitrate: 128, mime: "audio/mpeg" }
        ];
    } else if (quality === "lq") {
        order = [
            { url: song.lqurl || song.lqurl_backup, bitrate: 128, mime: "audio/mpeg" },
            { url: song.hqurl || song.hqurl_backup, bitrate: 320, mime: "audio/mpeg" }
        ];
    } else {
        order = [
            { url: song.hqurl || song.hqurl_backup, bitrate: 320, mime: "audio/mpeg" },
            { url: song.squrl || song.squrl_backup, bitrate: 900, mime: "audio/flac" },
            { url: song.lqurl || song.lqurl_backup, bitrate: 128, mime: "audio/mpeg" }
        ];
    }

    var picked = null;
    for (var j = 0; j < order.length; j++) {
        if (order[j].url && /^https?:\/\//i.test(String(order[j].url))) {
            picked = order[j];
            break;
        }
    }

    if (!picked) {
        return Response.error("No audio stream available for this 5sing track", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var finalUrl = String(picked.url);
    var mime = /\.flac(?:[?#]|$)/i.test(finalUrl) ? "audio/flac" : (/\.m4a(?:[?#]|$)/i.test(finalUrl) ? "audio/mp4" : "audio/mpeg");

    return Response.success({
        url: finalUrl,
        mimeType: mime,
        bitrate: picked.bitrate,
        headers: {
            "User-Agent": FIVESING_UA,
            "Referer": FIVESING_BASE + "/"
        }
    });
}
