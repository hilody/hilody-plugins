/**
 * AI Translate script template.
 *
 * Input:  { lines: string[], to: string, song?: { title?, artist?, album? } }
 * Output: Response.success([{ text: string, detected?: string }, ...])
 *         Must return exactly one item per input line, in the same order.
 */

var API_URL = "https://api.example.com/v1/chat/completions";

function getKeys() {
    var raw = localConfig.getItem("apiKeys");
    if (!Array.isArray(raw)) return [];
    var keys = [];
    for (var i = 0; i < raw.length; i++) {
        var k = typeof raw[i] === "string" ? raw[i].trim() : "";
        if (k) keys.push(k);
    }
    return keys;
}

function buildPrompt(input, style, customInstruction) {
    var parts = [
        "Translate each lyric line into " + input.to + ".",
        "Style: " + style + ".",
        "Return a JSON object: {\"lines\": [{\"i\": 0, \"t\": \"translated line\", \"l\": \"detected_lang_code\"}]}.",
        "Preserve the exact line count and index order."
    ];
    if (customInstruction) {
        parts.push("Additional instructions:\n" + customInstruction);
    }
    return parts.join("\n");
}

function execute(input) {
    var lines = (input && Array.isArray(input.lines)) ? input.lines : [];
    if (lines.length === 0) return Response.success([]);

    var keys = getKeys();
    if (keys.length === 0) {
        return Response.error("Missing API key", { kind: "auth" });
    }

    var model = localConfig.getItem("model") || "model-fast";
    var style = localConfig.getItem("style") || "natural";
    var customInstruction = localConfig.getItem("customInstruction") || "";
    var useSongContext = localConfig.getItem("useSongContext") !== false;

    var payloadLines = [];
    for (var i = 0; i < lines.length; i++) {
        payloadLines.push({ i: i, t: String(lines[i] || "") });
    }

    var userPayload = { lines: payloadLines };
    if (useSongContext && input.song) {
        userPayload.song = {
            title: input.song.title || "",
            artist: input.song.artist || ""
        };
    }

    var body = JSON.stringify({
        model: model,
        response_format: { type: "json_object" },
        messages: [
            { role: "system", content: buildPrompt(input, style, customInstruction) },
            { role: "user", content: JSON.stringify(userPayload) }
        ]
    });

    var lastErr = null;
    for (var k = 0; k < keys.length; k++) {
        var res = fetch(API_URL, {
            method: "POST",
            headers: {
                "Authorization": "Bearer " + keys[k],
                "Content-Type": "application/json"
            },
            body: body,
            timeout: 80000
        });

        if (res.status === 401 || res.status === 403) {
            lastErr = { msg: "Invalid API key", kind: "auth" };
            continue;
        }
        if (res.status === 402) {
            lastErr = { msg: "Quota exceeded", kind: "quota" };
            continue;
        }
        if (res.status === 429) {
            lastErr = { msg: "Rate limited", kind: "rateLimited" };
            continue;
        }
        if (!res.ok) {
            return Response.error("Provider error (" + res.status + ")", { kind: "server" });
        }

        var data;
        try {
            data = res.json();
        } catch (e) {
            return Response.error("Invalid JSON response", { kind: "invalidResponse" });
        }

        var content = data && data.choices && data.choices[0] && data.choices[0].message
            ? data.choices[0].message.content
            : "";

        var parsed;
        try {
            parsed = JSON.parse(content);
        } catch (e) {
            return Response.error("Model did not return valid JSON", { kind: "invalidResponse" });
        }

        var outLines = parsed && Array.isArray(parsed.lines) ? parsed.lines : null;
        if (!outLines || outLines.length !== lines.length) {
            return Response.error("Translated line count mismatch", { kind: "invalidResponse" });
        }

        var results = [];
        for (var j = 0; j < outLines.length; j++) {
            var item = outLines[j] || {};
            var entry = { text: typeof item.t === "string" ? item.t : String(lines[j] || "") };
            if (typeof item.l === "string" && item.l) entry.detected = item.l;
            results.push(entry);
        }
        return Response.success(results);
    }

    return Response.error(
        lastErr ? lastErr.msg : "All API keys failed",
        { kind: lastErr ? lastErr.kind : "auth" }
    );
}
