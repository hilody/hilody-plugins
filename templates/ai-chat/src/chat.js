/**
 * AI Chat script template (runs in streaming mode with `emit` and `fetch(..., { stream: true })`).
 *
 * One run = one model round. Hilody owns the tool loop and calls `chat.js` again with tool results.
 * See Hilody's `docs/plugin-host-api.md` § Chat scripts for the full contract.
 *
 * Errors must return only `ai:<code>` (never leak API keys or raw provider text):
 *   ai:key | ai:quota | ai:rate_limit | ai:model_not_found | ai:context_length |
 *   ai:too_large | ai:bad_request | ai:config | ai:server | ai:empty
 */

var API_URL = "https://api.example.com/v1/chat/completions";

function getKeys() {
    var raw = localConfig.getItem("apiKeys");
    if (!Array.isArray(raw)) return [];
    var keys = [];
    for (var i = 0; i < raw.length && keys.length < 20; i++) {
        var k = typeof raw[i] === "string" ? raw[i].trim() : "";
        if (k) keys.push(k);
    }
    return keys;
}

function fenceData(boundary, source, text) {
    var safeSource = String(source || "").replace(/[^A-Za-z0-9._-]/g, "");
    var closeTag = "</data-" + boundary + ">";
    var safeText = String(text || "").split(closeTag).join("< /data-" + boundary + ">");
    return "<data-" + boundary + " source=\"" + safeSource + "\">" + safeText + closeTag;
}

function buildMessages(input) {
    var out = [];
    if (input.system) {
        out.push({ role: "system", content: String(input.system) });
    }
    var msgs = Array.isArray(input.messages) ? input.messages : [];
    for (var i = 0; i < msgs.length; i++) {
        var m = msgs[i];
        var parts = Array.isArray(m.parts) ? m.parts : [];
        if (m.role === "user") {
            var chunks = [];
            for (var j = 0; j < parts.length; j++) {
                var p = parts[j];
                if (p.type === "text" && p.text) chunks.push(p.text);
                else if (p.type === "data") chunks.push(fenceData(input.boundary, p.source, p.text));
            }
            if (chunks.length > 0) out.push({ role: "user", content: chunks.join("\n") });
        } else if (m.role === "assistant") {
            var text = "";
            var calls = [];
            for (var j = 0; j < parts.length; j++) {
                var p = parts[j];
                if (p.type === "text" && p.text) text += p.text;
                else if (p.type === "tool_call") {
                    calls.push({
                        id: p.providerId || p.id,
                        type: "function",
                        function: { name: p.name, arguments: JSON.stringify(p.args || {}) }
                    });
                }
            }
            var msg = { role: "assistant", content: text || null };
            if (calls.length > 0) msg.tool_calls = calls;
            out.push(msg);
        } else if (m.role === "tool") {
            for (var j = 0; j < parts.length; j++) {
                var p = parts[j];
                if (p.type !== "tool_result") continue;
                var resultText = "";
                if (Array.isArray(p.content)) {
                    for (var c = 0; c < p.content.length; c++) {
                        if (p.content[c].type === "text") resultText += p.content[c].text || "";
                    }
                }
                if (p.isError) resultText = "Error: " + resultText;
                out.push({
                    role: "tool",
                    tool_call_id: p.providerId || p.id,
                    content: resultText
                });
            }
        }
    }
    return out;
}

function execute(input) {
    input = input || {};
    var keys = getKeys();
    if (keys.length === 0) {
        return Response.error("ai:key", { kind: "auth" });
    }

    var model = input.model || localConfig.getItem("model") || "model-fast";
    var maxTokens = (input.options && input.options.maxOutputTokens) || localConfig.getItem("maxOutputTokens") || 4096;

    var payload = {
        model: model,
        stream: true,
        max_tokens: maxTokens,
        messages: buildMessages(input)
    };

    if (Array.isArray(input.tools) && input.tools.length > 0 && input.toolChoice !== "none") {
        payload.tools = input.tools.map(function (t) {
            return {
                type: "function",
                function: { name: t.name, description: t.description || "", parameters: t.parameters || { type: "object", properties: {} } }
            };
        });
        payload.tool_choice = "auto";
    }

    var body = JSON.stringify(payload);
    var lastErr = { code: "ai:key", kind: "auth" };

    for (var k = 0; k < keys.length; k++) {
        var res;
        try {
            res = fetch(API_URL, {
                method: "POST",
                stream: true,
                headers: {
                    "Authorization": "Bearer " + keys[k],
                    "Content-Type": "application/json"
                },
                body: body
            });
        } catch (e) {
            return Response.error("ai:server", { kind: "network" });
        }

        if (res.status === 401) { res.close(); lastErr = { code: "ai:key", kind: "auth" }; continue; }
        if (res.status === 402) { res.close(); lastErr = { code: "ai:quota", kind: "quota" }; continue; }
        if (res.status === 429) { res.close(); lastErr = { code: "ai:rate_limit", kind: "rateLimited" }; continue; }
        if (res.status === 404) { res.close(); return Response.error("ai:model_not_found", { kind: "invalidResponse" }); }
        if (!res.ok) { res.close(); return Response.error("ai:server", { kind: "server" }); }

        var fullText = "";
        var finish = "stop";
        try {
            var line;
            while ((line = res.readLine()) !== null) {
                if (line.indexOf("data: ") !== 0) continue;
                var raw = line.slice(6).trim();
                if (raw === "[DONE]") break;
                var chunk = JSON.parse(raw);
                var choice = chunk && chunk.choices && chunk.choices[0];
                if (!choice) continue;
                var delta = choice.delta && choice.delta.content;
                if (delta) {
                    fullText += delta;
                    emit({ t: "text", d: delta });
                }
                if (choice.finish_reason === "length") finish = "length";
                else if (choice.finish_reason === "content_filter") finish = "blocked";
            }
        } catch (e) {
            res.close();
            return Response.error("ai:server", { kind: "server" });
        }
        res.close();

        if (!fullText) {
            return Response.error("ai:empty", { kind: "invalidResponse" });
        }
        return Response.success({ finish: finish, text: fullText });
    }

    return Response.error(lastErr.code, { kind: lastErr.kind });
}
