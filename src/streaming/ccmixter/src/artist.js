load("common.js");

var PAGE_SIZE = 25;

function parseArtistUsername(rawId) {
    var s = trimText(rawId);
    if (!s) return "";
    if (s.indexOf("user:") === 0) {
        s = s.slice(5);
    }
    if (!/^[A-Za-z0-9_.-]{1,180}$/.test(s)) return "";
    return s;
}

function execute(input) {
    input = input || {};
    var rawId = (typeof input === "string") ? input : (input.id || "");
    var userName = parseArtistUsername(rawId);
    if (!userName) {
        return Response.error("Invalid ccMixter artist ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var rawNext = input.next ? trimText(input.next) : null;
    var offset = rawNext ? (parseInt(rawNext, 10) || 0) : 0;
    if (offset < 0) offset = 0;

    var tracksRes = fetchPagedTracks({
        u: userName,
        sort: "date",
        ord: "desc"
    }, offset, PAGE_SIZE, rawNext, null);
    if (tracksRes.failure) return tracksRes.failure;

    if (rawNext) {
        return Response.success({
            tracks: tracksRes.items,
            next: tracksRes.next
        });
    }

    var profileWrap = ccmixterQuery({
        dataview: "user_basic",
        u: userName
    });

    var profile = (!profileWrap.failure && profileWrap.data.length > 0) ? profileWrap.data[0] : null;
    if (!profile && tracksRes.items.length === 0) {
        return Response.error("Artist not found on ccMixter", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var canonicalUser = (profile && profile.user_name) ? trimText(profile.user_name) : userName;
    var title = cleanArtistName(profile && profile.user_real_name, canonicalUser);
    if (!title && tracksRes.items.length > 0) {
        title = tracksRes.items[0].artist;
    }
    if (!title) {
        title = canonicalUser;
    }

    var info = {
        title: title,
        webUrl: sanitizeHttpsUrl(
            (profile && profile.artist_page_url) || ("https://ccmixter.org/people/" + encodeURIComponent(canonicalUser)),
            true
        )
    };

    var avatarUrl = sanitizeAvatarUrl(profile && profile.user_avatar_url);
    if (!avatarUrl && tracksRes.items.length > 0 && tracksRes.items[0].artworkUrl) {
        avatarUrl = tracksRes.items[0].artworkUrl;
    }
    if (avatarUrl) {
        info.artworkUrl = avatarUrl;
    }

    if (profile && profile.user_registered) {
        var yrMatch = String(profile.user_registered).match(/\b(20\d{2}|19\d{2})\b/);
        if (yrMatch) {
            info.subtitle = "Member since " + yrMatch[1];
        }
    }

    return Response.success({
        info: info,
        tracks: tracksRes.items,
        next: tracksRes.next
    });
}
