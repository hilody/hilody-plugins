load("common.js");

function execute(input) {
    input = input || {};
    var url = trimText((typeof input === "string") ? input : (input.url || ""));
    if (!url) {
        return Response.error("Missing ccMixter URL", { kind: ERROR_KIND.UNAVAILABLE });
    }

    // Track URL: https://(www.|dig.)?ccmixter.org/files/<user>/<upload_id>
    var trackMatch = url.match(/^https?:\/\/(?:(?:www|dig)\.)?ccmixter\.org\/files\/([A-Za-z0-9_.-]+)\/(\d+)(?:[/?#].*)?$/i);
    if (trackMatch) {
        var uploadId = trackMatch[2];
        var trackWrap = ccmixterQuery({ ids: uploadId });
        if (trackWrap.failure) return trackWrap.failure;
        if (!trackWrap.data.length) {
            return Response.error("Track not found on ccMixter", { kind: ERROR_KIND.UNAVAILABLE });
        }
        var card = parseUploadToCard(trackWrap.data[0]);
        if (!card) {
            return Response.error("This ccMixter upload has no playable MP3 or M4A audio", { kind: ERROR_KIND.UNSUPPORTED });
        }
        return Response.success(card);
    }

    // Artist URL: https://(www.|dig.)?ccmixter.org/people/<username>
    var artistMatch = url.match(/^https?:\/\/(?:(?:www|dig)\.)?ccmixter\.org\/people\/([A-Za-z0-9_.-]+)(?:[/?#].*)?$/i);
    if (artistMatch) {
        var userName = artistMatch[1];
        var userWrap = ccmixterQuery({
            dataview: "user_basic",
            u: userName
        });
        if (userWrap.failure) return userWrap.failure;
        if (!userWrap.data.length) {
            return Response.error("Artist not found on ccMixter", { kind: ERROR_KIND.UNAVAILABLE });
        }
        var u = userWrap.data[0];
        var canonicalUser = trimText(u.user_name || userName);
        var title = cleanArtistName(u.user_real_name, canonicalUser) || canonicalUser;

        var artistCard = {
            kind: "artist",
            id: "user:" + canonicalUser,
            title: title,
            webUrl: sanitizeHttpsUrl(
                u.artist_page_url || ("https://ccmixter.org/people/" + encodeURIComponent(canonicalUser)),
                true
            )
        };
        var avatarUrl = sanitizeAvatarUrl(u.user_avatar_url);
        if (avatarUrl) {
            artistCard.artworkUrl = avatarUrl;
        }
        return Response.success(artistCard);
    }

    return Response.error("Unsupported ccMixter URL", { kind: ERROR_KIND.UNSUPPORTED });
}
