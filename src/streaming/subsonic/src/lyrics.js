load("common.js");

function execute(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        return Response.error("Input must be an object { id }", { kind: ERROR_KIND.INVALID_RESPONSE });
    }
    var rawId = trimText(input.id || "");
    var songId = extractSongId(rawId) || rawId;
    if (!songId) {
        return Response.error("Missing Subsonic song ID", { kind: ERROR_KIND.INVALID_RESPONSE });
    }

    // 1. Try OpenSubsonic getLyricsBySongId extension
    var got = subsonicGet("getLyricsBySongId.view", { id: songId });
    if (got.failure) {
        var kind = got.failure.opts && got.failure.opts.kind;
        if (kind === ERROR_KIND.NETWORK || kind === ERROR_KIND.AUTH || kind === ERROR_KIND.INVALID_RESPONSE) {
            return got.failure;
        }
        // UNSUPPORTED / UNAVAILABLE: server may not implement OpenSubsonic songLyrics extension; fall back below.
    } else if (got.data) {
        var structured = got.data.lyricsList && Array.isArray(got.data.lyricsList.structuredLyrics)
            ? got.data.lyricsList.structuredLyrics
            : [];
        var formatted = formatStructuredLyrics(structured);
        if (formatted) {
            return Response.success(formatted);
        }
        // Server supports OpenSubsonic getLyricsBySongId and returned no lyrics.
        return Response.success(null);
    }

    // 2. Fallback to legacy Subsonic getLyrics?artist&title (plain text)
    var songGot = subsonicGet("getSong.view", { id: songId });
    if (songGot.failure) {
        var songKind = songGot.failure.opts && songGot.failure.opts.kind;
        if (songKind === ERROR_KIND.NETWORK || songKind === ERROR_KIND.AUTH || songKind === ERROR_KIND.INVALID_RESPONSE) {
            return songGot.failure;
        }
        return Response.success(null);
    }

    var song = songGot.data && songGot.data.song;
    var artist = trimText(song && (song.artist || song.albumArtist || ""));
    var title = trimText(song && song.title || "");
    if (!artist && !title) {
        return Response.success(null);
    }

    var legacyGot = subsonicGet("getLyrics.view", { artist: artist, title: title });
    if (legacyGot.failure) {
        var legacyKind = legacyGot.failure.opts && legacyGot.failure.opts.kind;
        if (legacyKind === ERROR_KIND.NETWORK || legacyKind === ERROR_KIND.AUTH || legacyKind === ERROR_KIND.INVALID_RESPONSE) {
            return legacyGot.failure;
        }
        return Response.success(null);
    }

    var lyricsObj = legacyGot.data && legacyGot.data.lyrics;
    var rawText = typeof lyricsObj === "string"
        ? lyricsObj
        : (lyricsObj && typeof lyricsObj.value === "string" ? lyricsObj.value : "");
    var cleanPlain = cleanText(rawText);
    if (cleanPlain) {
        return Response.success({ data: cleanPlain, type: "txt" });
    }

    return Response.success(null);
}

function cleanText(raw) {
    return String(raw || "")
        .replace(/^\uFEFF/, "")
        .replace(/\r\n?/g, "\n")
        .trim();
}

function formatLrcTimestamp(ms) {
    var total = Math.max(0, Math.floor(ms));
    var cs = Math.floor(total / 10) % 100;
    var s = Math.floor(total / 1000) % 60;
    var m = Math.floor(total / 60000);
    function two(n) { return (n < 10 ? "0" : "") + n; }
    return "[" + two(m) + ":" + two(s) + "." + two(cs) + "]";
}

function formatStructuredLyrics(list) {
    if (!Array.isArray(list) || list.length === 0) return null;

    // Prefer synced structured lyrics
    for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        if (!entry || !entry.synced || !Array.isArray(entry.line) || entry.line.length === 0) continue;
        var offset = typeof entry.offset === "number" && isFinite(entry.offset) ? entry.offset : 0;
        var lrcLines = [];
        var hasContent = false;
        for (var j = 0; j < entry.line.length; j++) {
            var ln = entry.line[j];
            if (!ln || typeof ln.start !== "number" || !isFinite(ln.start) || ln.start < 0) continue;
            var val = String(ln.value || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, " ").trim();
            if (val) hasContent = true;
            lrcLines.push(formatLrcTimestamp(ln.start - offset) + val);
        }
        if (hasContent && lrcLines.length > 0) {
            return { data: lrcLines.join("\n"), type: "lrc" };
        }
    }

    // Fallback to unsynced structured lyrics
    for (var k = 0; k < list.length; k++) {
        var plainEntry = list[k];
        if (!plainEntry || !Array.isArray(plainEntry.line) || plainEntry.line.length === 0) continue;
        var textLines = [];
        for (var m = 0; m < plainEntry.line.length; m++) {
            var pln = plainEntry.line[m];
            if (!pln || typeof pln.value !== "string") continue;
            textLines.push(pln.value.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"));
        }
        var joined = textLines.join("\n").trim();
        if (joined) {
            return { data: joined, type: "txt" };
        }
    }

    return null;
}
