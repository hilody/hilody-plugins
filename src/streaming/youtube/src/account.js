// Pages of the signed-in account, shared by tab.js and playlist.js.

// The mobile site: its pages are a few hundred KB, while the history page of the
// desktop site passes the 4 MiB a plugin may receive.
var MOBILE_BASE = "https://m.youtube.com";
var MOBILE_USER_AGENT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function signInFailure() {
    return {
        failure: Response.error("Sign in to YouTube under Open in app on the plugin page, then turn on the signed-in account", { kind: ERROR_KIND.AUTH })
    };
}

// A page of the signed-in account. Nothing of it is cached or logged.
// `token` asks for a later page, which YouTube also answers to a plain GET.
function signedInPage(path, token) {
    var more = "";
    if (token) {
        var value = encodeURIComponent(token.replace(/%3D/gi, "="));
        more = (path.indexOf("?") === -1 ? "?" : "&") + "ctoken=" + value + "&continuation=" + value;
    }
    var res;
    try {
        res = fetch(MOBILE_BASE + path + more, {
            headers: { "X-Hilody-Session": "1", "User-Agent": MOBILE_USER_AGENT, "Accept-Language": YT_PREFERRED_HL }
        });
    } catch (e) {
        if (e && e.name === "NotConsentedError") return signInFailure();
        throw e;
    }
    // Signed out, YouTube answers with the way to the sign-in page.
    if ((res.status >= 300 && res.status < 400) || res.status === 401 || res.status === 403) return signInFailure();
    if (res.status !== 200) {
        return { failure: Response.error("YouTube HTTP " + res.status, { kind: ERROR_KIND.NETWORK }) };
    }
    var html = res.text();
    if (/"LOGGED_IN":\s*false/.test(html)) return signInFailure();
    if (!INITIAL_DATA.test(html)) {
        return { failure: Response.error("YouTube changed this page", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    return { html: html };
}

var INITIAL_DATA = /ytInitialData['"]?\]?\s*=\s*(['"{])/;

// Calls visit(name, read) for each renderer of the page whose name matches, in page
// order, until it returns false; read() parses that renderer. The data is never
// parsed whole: a long history would pass the 32 MiB a script may use.
// [afterId]: starts behind the row that holds this id.
function eachRenderer(html, names, afterId, visit) {
    var data = INITIAL_DATA.exec(html);
    var quoted = data[1] !== "{";
    var key = new RegExp("(?:\\\\x22|\\\\?\")(" + names + ")(?:\\\\x22|\\\\?\"):\\s*(\\\\x7b|\\{)", "g");
    key.lastIndex = Math.max(data.index, afterId ? html.indexOf(afterId, data.index) : 0);
    var found;
    while ((found = key.exec(html))) {
        var at = key.lastIndex - found[2].length;
        if (visit(found[1], function() { return readObject(html, at, quoted); }) === false) return;
    }
}

function readObject(html, at, quoted) {
    for (var size = 8192; size <= 1048576; size *= 2) {
        var part = html.slice(at, at + size);
        var raw = extractBalancedJson(quoted ? decodeJsStringLiteral("'" + part + "'") : part, 0);
        if (raw) return safeJsonParse(raw);
        if (at + size >= html.length) break;
    }
    return null;
}

// The mobile site's video row, in the words of the desktop one.
function parseMobileVideo(row) {
    return row && parseCardFromVideoRenderer({
        videoId: row.videoId,
        title: row.headline,
        shortBylineText: row.shortBylineText,
        lengthText: row.lengthText,
        thumbnail: row.thumbnail,
        shortViewCountText: row.shortViewCountText
    });
}

// The app takes 200 cards a page. `next` is "<id of the last card shown>:<token of that page>".
var MAX_OWN_CARDS = 200;

// Walks one page of the account: visit(name, read) returns a card, null for
// anything else, or false to leave the rest to the next page. Answers { failure } or { next }; `add` gets each new card.
function walkOwnPage(path, next, names, visit, add) {
    var cursor = /^([\w-]*):([\w%=-]*)$/.exec(next || "");
    var last = cursor ? cursor[1] : "";
    var token = cursor ? cursor[2] : "";
    var wrap = signedInPage(path, token);
    if (wrap.failure) return wrap;
    var seen = {};
    var count = 0;
    var after = null;
    var full = false;
    eachRenderer(wrap.html, names + "|continuationItemRenderer|continuationItemViewModel", last, function(name, read) {
        // Full: only the title of the last day, which follows its videos, is still needed.
        if (full && name !== "itemSectionHeaderRenderer") return name !== "itemSectionRenderer";
        if (/^continuationItem/.test(name)) {
            var holder = {};
            holder[name] = read();
            var following = extractContinuationToken(holder);
            if (following && following !== token) after = ":" + following;
            return true;
        }
        var card = visit(name, read);
        if (card === false || (card && !seen[card.id] && count >= MAX_OWN_CARDS)) {
            after = last + ":" + token;
            full = true;
            return card !== false;
        }
        if (!card || seen[card.id]) return true;
        seen[card.id] = true;
        count++;
        last = card.id;
        add(card);
        return true;
    });
    return { next: after };
}

var VIDEO_PARSERS = {
    videoWithContextRenderer: parseMobileVideo,
    videoRenderer: parseCardFromVideoRenderer,
    playlistVideoRenderer: parseCardFromVideoRenderer,
    compactVideoRenderer: parseCardFromVideoRenderer,
    lockupViewModel: parseCardFromLockup
};
