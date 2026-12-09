# hilody-plugins

Lyrics source, streaming, lyrics translate, and seekbar skin plugins for [Hilody](https://github.com/hilody/hilody).

Each plugin lives in `src/<type>/<slug>/`, where `<type>` is its `metadata.type` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`, `seekbar`); `build.py` fails when they differ. The built output stays flat: `dist/<slug>/`.

```
src/<type>/<slug>/
├── plugin.json      metadata / script / config
├── icon.png         optional, ≤ 256×256, ≤ 64 KB
└── src/
    ├── search.js    execute(query) → Response.success([{ id, title, artist, album?, durationMs?, lyrics? }])
    └── lyrics.js    execute(id)    → Response.success({ data, type?, instrumental? }) | Response.success(null)
```

A translate plugin (`metadata.type: "translate"`) has one script instead:

```
src/translate/<slug>/
├── plugin.json      metadata / script.translate / translate{languages,maxLines,maxChars,timeoutSec} / config
└── src/
    └── translate.js execute({ lines, to, song? }) → Response.success([{ text, detected? }]), one per line
```

The plugin API is described in Hilody's `docs/lyrics-plugin-api.md`.

### AI translate plugins

An AI translate plugin (`metadata.type: "ai-translate"`) shares the exact same runtime layout, script contract (`script.translate` pointing to `translate.js`), and `translate` block (`languages`, `maxLines`, `maxChars`, `timeoutSec`) as a standard translate plugin. The input passed to `translate.js` is unchanged. Hilody identifies this kind to display an "AI" badge and provide an in-app AI tuning row.

**Required config fields:**
An `ai-translate` plugin **must** define the following three fields under `config` (failing to declare them or using an invalid mode causes Hilody to refuse installation):
- `model`: `mode: "select"`, single-select (not `format: "multiple"`), with at least 1 option — unless `"custom": true` is specified.
- `style`: `mode: "select"`, single-select, with at least 1 option.
- `customInstruction`: `mode: "input"`, text format (`format: "text"` or default; not `multiline`, `secret`, or `url`).

**Custom models (`"custom": true`):**
- The `"custom": true` attribute is valid on any **single-choice `select`** field of any plugin type (lyrics, translate, ai-translate, streaming…). It is rejected on `input` fields and on `select` fields with `format: "multiple"`.
- When `custom: true` is set, `options` may be empty (`options: []` or omitted). Mark the field `"required": true` when the plugin cannot run without a value (as the `model` field of an AI plugin): the app then asks the user to pick or add one.
- Users can add (and remove) their own values in the app's plugin settings. Hilody stores the user's list and supplies the selected value as a single string to the plugin script via `localConfig.getItem('<field>')` (e.g. `localConfig.getItem('model')`).

**Option title & subtitle convention:**
- Options for select fields use `{ "value": "...", "title": "...", "subtitle": "..." }` (up to 50 options; `value` 1–200 characters, unique).
- `title` is a concise display label (e.g., `"Gemini 3.5 Flash-Lite"`).
- `subtitle` provides context or reasons to choose it (e.g., `"Default, fastest and cheapest"`). Descriptions should not be embedded inside `title`.
- Existing option `value` identifiers must not be changed so existing user configurations remain valid.

**General and per-song custom instructions:**
- `customInstruction` defines the general instruction configured in the plugin settings.
- In addition, Hilody provides per-song custom instructions in the song translation sheet. At runtime, Hilody merges both into `config.customInstruction = general + "\n" + perSong` (omitting empty parts). The plugin script reads `customInstruction` as usual, but note that the combined string may exceed the manifest field's `maxLength`.

Chi tiết tài liệu hướng dẫn phát triển và quy chuẩn viết plugin xem tại:
👉 **[Tài liệu hướng dẫn phát triển Plugin (templates/README.md)](./templates/README.md)**

### Seekbar plugins

A seekbar plugin (`metadata.type: "seekbar"`) gives the seek bar a custom look and animation. The app shows it under **Settings › Appearance › Seek bar › From plugins**. It contains **only a declaration and image assets: no code runs** (a zip with any `src/*.js` is refused).

```
src/seekbar/<slug>/
├── plugin.json      metadata / seekbar
└── assets/          PNG / WebP images (sprite strips, particles), Lottie .json (see Lottie below)
```

Install is strict: the first problem is reported with its key path (for example `seekbar.track.amplitude`). `tools/check_seekbar.py` mirrors the same rules.

**Metadata:** `apiVersion` must be `1` (required); `type` `"seekbar"`; `name` 1-80, `description` up to 500, `author` 1-80 (the app treats it as optional; this repo requires it); `license` required, text 1-64; `hosts` absent or `[]`; no `script`, no `config`.

**`seekbar` keys:** `track` (required), `colors`, `baseline`, `glow`, `thumb`, `emitter`. Any other key is an error.

| Field | Values | Default |
|---|---|---|
| `track.kind` | `bars` `dots` `line` `mirror` `squig` `flat` | required |
| wave kinds (`bars` `dots` `line` `mirror`) | `density` `loose` / `mid` / `dense`; `color` `solid` / `grad` / `height`; `rest` `dim` / `outline` / `hide` | mid, solid, dim |
| `squig` | `amplitude` `low` / `mid` / `high`; `wavelength` `short` / `mid` / `long`; `motion` `drift` / `music` / `still`; `thumb` `bar` / `dot` / `none` | mid, mid, drift, bar |
| `flat` | `thickness` `thin` / `mid` / `thick`; `stroke` `solid` / `dots` / `dashes`; `thumb` `bar` / `dot` / `none`; `color` `solid` / `grad` | mid, solid, bar, solid |
| other kind's key | error (e.g. `amplitude` on `bars`) | - |
| `colors.primary` / `.secondary` | role (`primary` `secondary` `tertiary` `onSurface` `onSurfaceVariant`) or `#rrggbb` (`#` + exactly 6 hex digits) | theme |
| `baseline` | number 0.2-0.9 | 0.5 |
| `glow` | number 0-16 (blur of colour A) | 0 |
| `thumb.image` | `assets/<name>.png` or `.webp`, name `[A-Za-z0-9_.-]` 1-64 chars | - |
| `thumb.frames` / `fps` | integer 1-64 / 1-30; image width must be divisible by `frames` | 1 / 12 |
| `thumb.size` | `[w, h]` dp, w 4-64, h 4-72 (the band height); required | - |
| `thumb.anchor` | `[x, y]` 0-1, box offset at (head, baseline) | `[0.5, 0.5]` |
| `thumb.tint` | colour | none (keep pixels) |
| `thumb.paused` | frame index 0..frames-1 (paused and reduce-motion frame) | 0 |
| `emitter.image` / `tint` / `size` | as the thumb, single frame | - |
| `emitter.rate` | 0 < rate <= 20 per second; required | - |
| `emitter.life` | `[min, max]` seconds, 0 < min <= max <= 3; required | - |
| `emitter.velocity` | `{x: [min, max], y: [min, max]}` px/s, min <= max, abs(v) <= 200, negative y = up; required | - |
| `emitter.spin` | `[min, max]` degrees/s, abs(v) <= 720 | `[0, 0]` |
| `emitter.fade` | true / false (alpha 1 - age/life) | false |

**Limits:** zip <= 1 MiB and unpacked <= 1 MiB; each image <= 512 KiB, each side <= 2048 px, PNG or WebP only, not animated (APNG / animated WebP are refused); only the `assets/*` files that `plugin.json` names are stored (an unreferenced file is an error); a Lottie file <= 256 KiB.

**Assets are drawn at 3x.** `size` is in dp; draw the image at 3 times that (a `[16, 16]` particle is a 48x48 image) so it stays sharp on dense screens. A sprite is a horizontal strip: width = frame width x `frames`, and each frame is stretched into `size`. `tools/gen_seekbar_assets.py` redraws the samples this way.

**Band, baseline and sizes.** The seek bar band is 72 dp high, set by Hilody. `baseline` and `size` are relative to the band: `baseline` moves the whole track and its overlay (thumb, particles) by `translateY = (baseline - 0.5) x band height`, and a `size` height may be up to the band height. `bars`, `dots`, and `mirror` draw in a 42 dp wave area centred in the band; whatever a plugin draws is clipped at the band's edge, never clamped, so keep `baseline` low enough that the track and its thumb stay inside. `line` stands on its own baseline near the bottom and rises tall, so keep `baseline` at the default `0.5` for `line`.

**Colour roles.** A plugin has its own colours only when `colors` has at least one `#rrggbb`. With own colours (the default choice, "From plugin"), `primary` = `colors.primary`, `secondary` / `tertiary` = `colors.secondary` (else `colors.primary`), and `#hex` is fixed. A plugin without `colors`, or with role-only `colors`, follows the page's colour setting (including its fill), and `track.color` applies only with own colours. When the user picks "My colours", everything follows the page. `onSurface` / `onSurfaceVariant` always come from the app theme. Image thumbs and untinted images stay as drawn.

**Catalog `features`.** `tools/build.py` writes `"features": ["seekbar.lottie"]` into the `plugins.json` entry of every seekbar plugin with `thumb.lottie`, so an app without Lottie support shows it as "needs a newer Hilody" instead of failing the install. Seekbar entries keep `hosts: []`.

#### Lottie

`thumb.lottie` (`assets/<name>.json`, with `size`, `anchor`, `recolor`, `paused`) needs a Hilody release with Lottie support. The checker (`tools/lottie_rules.py`) applies the same rules as the app and refuses anything else. The first broken rule wins; its reason is named in the message.

- **File:** UTF-8 JSON object, at most 256 KiB, nested at most 32 deep, at most 20 000 values. An object must not repeat a key (the app would read it differently from other parsers).
- **Canvas and time:** `fr` 1..60; `ip` < `op` with at most 300 frames; `w` and `h` 1..1024; `ddd` 0 or absent.
- **Numbers:** every number finite and at most 1e5 in size. Gradient stop count `g.p` is an integer 1..16; a star has at most 64 points (`pt`, including keyframe `s` and `e`).
- **Layers:** 1..20, each a null (`ty` 3) or shape (`ty` 4) layer with a unique integer `ind`. `parent` names an existing layer and never loops back. No mattes (`tt`, `td`), no effects (`ef`), no images, precomps, text or fonts (`assets`, `fonts`, `chars` stay empty).
- **Shapes:** only `gr sh rc el sr fl st gf gs tr tm`. No repeaters (`rp`), merges (`mm`) or dashed strokes (`d` on `st` / `gs`).
- **Never allowed:** expressions (`x` as text), slots (`slots`, `sid`).
- **Keys:** root, layer, transform, shape, property and keyframe objects may only use the standard Lottie keys; an unknown key is refused.
- **Easing:** each keyframe handle `i` / `o` has `x` in 0..1 and `y` in -1..2; at most 64 different curves in the file.
- **`recolor`:** at most 8 entries; each key is the `nm` of a group (`gr`) in the file, 1..64 characters, the value a colour role or `#rrggbb`.
- **`paused`:** `"freeze"` or a frame index from 0 to `op - ip - 1`.

Test files for these rules are in `tools/fixtures/seekbar/lottie/` (copied from the app, see its README); `--selftest` runs them.

Check and build: `python3 -I tools/check_seekbar.py` (add `--selftest` to run the built-in hostile cases), then `python3 tools/build.py`.

### AI chat plugins

An AI chat plugin (`metadata.type: "ai-chat"`) lets the app's assistant talk to a model. One run is **one model round**: the app owns the tool loop, runs the tools, and calls the plugin again with their results. `script.chat` points to `chat.js`; `execute(input)` streams text with `emit({ t: 'text', d })` and returns `Response.success({ finish, text, toolCalls?, usage?, provider? })`. The contract (input, emits, result, limits, error codes `ai:<code>`) is in the app repo (`hilody`): `docs/plugin-host-api.md` § Chat scripts.

```
src/ai-chat/<slug>/
├── plugin.json      metadata / script.chat / chat{models|custom,keyField,idleTimeoutSec} / config
└── src/chat.js      execute(input) → Response.success({ finish, text, toolCalls?, usage?, provider? })
```

Rules all AI chat plugins follow:

- Keys: the user's `apiKeys` list (≤ 20). A key goes only in a header (`authorization` / `x-goog-api-key` / `x-api-key`), never in a URL, a body, a log or an error. Errors are `Response.error('ai:<code>', { kind })` with the code only, never provider text.
- No provider-side tools (web search, code execution, URL context) are ever sent. A model whose name implies one is refused before any request with `ai:model_not_found`.
- User data inside a message is fenced as `<data-BOUNDARY source="…">…</data-BOUNDARY>`; a closing tag carrying the real boundary inside the data is neutralised. An invalid `source` is `ai:bad_request`.
- Images are dropped (no vision). Request body ≤ 1 MiB minus 1 KiB of UTF-8, else `ai:too_large` (no key rotation).
- Host refusals of `fetch` (`BlockedHostError`, `NotConsentedError`) are `ai:config`; `InvalidRequestError` is `ai:too_large`; any other thrown error is `ai:server`. Nothing is rethrown raw.
- Rotation: a refused key, an exhausted quota or a rate limit moves to the next key; any other failure stops. When every key failed, the most useful failure is reported: `rate_limit` (the longest `retryAfterSec`) > `quota` > `key`. At most 10 sends per run.
- Text is emitted coalesced (≤ 1 emit per 50 ms unless ≥ 256 characters, ≤ 1024 characters per emit, never inside a surrogate pair); lone surrogates from the provider become U+FFFD. At most 8 tool calls per round.
- A stream that ends with no finish reason (and, for OpenAI-compatible, no `[DONE]`) was cut: `ai:server`, the app keeps the text it already got. A missing `[DONE]` after a finish reason is fine.
- Provider data (`provider`, the "blob") is kept by the app with the assistant message and returned in later requests. It is ≤ 256 KiB, holds only what the provider sent (nothing invented) and is ignored when its shape is unknown.

#### OpenAI-compatible (`openai-compatible-chat`)

Config: `preset`, `apiKeys`, `baseUrl` (only for *Tùy chỉnh*), `model` (single select, custom values allowed, no default list), `temperature` (0–2), `maxOutputTokens` (256–65536), `thinking` (`default` / `off`, DeepSeek only). `chat.custom` is `{ tools: true, vision: false, context: 32768 }`.

| Preset | Base URL | Host |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `api.openai.com` |
| DeepSeek | `https://api.deepseek.com` | `api.deepseek.com` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openrouter.ai` |
| Groq | `https://api.groq.com/openai/v1` | `api.groq.com` |
| Gemini (OpenAI) | `https://generativelanguage.googleapis.com/v1beta/openai` | `generativelanguage.googleapis.com` |
| Tùy chỉnh | the `baseUrl` exactly as typed (a trailing `/chat/completions` is cut) | the user's own address (`format: url`) |

A preset ignores `baseUrl`. The request goes to `<base>/chat/completions`, streamed, with `stream_options.include_usage`.

Custom URL rules (checked before any request, else `ai:config`): `https` only, parseable, no user info, no IP literal (v4 or v6), no `localhost` or local name (single label, `.local`, `.lan`, `.home.arpa`, `.internal`, `.localdomain`, `.localhost`; other names are judged by the app after the lookup), no query or fragment, port 1–65535. A public name with a port is allowed. Custom servers use the first key only.

Refused models (case-insensitive, `ai:model_not_found`): `(^|[/:])sonar`, `:online$`, `compound`, `-search-preview`, `-search-api`, `deep-research`.

Status table (OpenAI-style error bodies; docs: [OpenAI](https://developers.openai.com/api/docs/guides/error-codes), [DeepSeek](https://api-docs.deepseek.com/quick_start/error_codes), [OpenRouter](https://openrouter.ai/docs/api-reference/errors), [Groq](https://console.groq.com/docs/errors), [Gemini OpenAI compatibility](https://aistudio.google.com/docs/openai)):

| HTTP | Code | Next key? |
|---|---|---|
| 401 | `key` | yes (presets) |
| 403 | `key` | no |
| 402 | `quota` | yes |
| 429 with a quota code (`insufficient_quota`, `credit_balance_exhausted`, `billing_hard_limit_reached`, `organization_usage_limit_exceeded`) | `quota` | yes |
| 429 otherwise | `rate_limit` (`Retry-After` seconds when numeric) | yes |
| 404 | `model_not_found` | no |
| 413 | `too_large` | no |
| 400 / 422, message about the API key | `key` | no |
| 400 / 422, `context_length_exceeded` or a context message | `context_length` | no |
| 400 / 422 otherwise, other 4xx | `bad_request` | no |
| 5xx, 408 | `server` | no |
| 3xx | `config` | no |
| error object inside the stream | `server` | no |

Finish table: `stop` (also a `[DONE]` with text and no `finish_reason`) → `stop`; tool calls present → `tool_calls`; `length` or text over 500 000 characters → `length` (calls dropped); `content_filter`, or a `refusal` with no calls → `blocked`; `error` / `insufficient_system_resource` → `ai:server`; no text and no calls → `ai:empty`; a stream cut inside a tool call → `ai:server`. A tool call whose arguments do not parse is returned with the raw text (never `{}`).

Tool results with `isError: true` reach the model as `Error: <text>`.

Provider data (`{ v: 1, p: <preset>, … }`, echoed only to the preset that made it):

- DeepSeek `rc`: `reasoning_content`, sent back with every earlier assistant message (DeepSeek answers 400 to a tool conversation without it) unless `thinking` is `off`; see the [thinking mode guide](https://api-docs.deepseek.com/guides/thinking_mode). Over the blob budget it is truncated (the start is kept), never dropped.
- Gemini (OpenAI) `ec`: `extra_content` of each tool call (thought signatures), by call index.
- OpenRouter `rd`: `reasoning_details` of the message (not for `anthropic/` models).
- When the blob is too large `rd` and `ec` are dropped, then `rc` is truncated.

Parameters by preset: OpenAI reasoning models (`o*`, `gpt-5*`, `gpt-6*` and later) get `max_completion_tokens` and no `temperature`; DeepSeek with thinking on gets no `temperature`; DeepSeek with `thinking: off` sends `thinking: { type: "disabled" }`.

#### Gemini (`gemini-chat`)

Config: `apiKeys`, `model` (single select, custom values allowed, default `gemini-3.5-flash-lite`), `temperature` (0–2), `maxOutputTokens` (1–65536), `thinking` (`auto` / `low` / `high`). One request per round to `https://generativelanguage.googleapis.com/v1beta/models/<model>:streamGenerateContent?alt=sse` (host `generativelanguage.googleapis.com`), key in `x-goog-api-key`. Docs: [streamGenerateContent](https://aistudio.google.com/api-reference/generate-content/stream-generate-content.md), [function calling](https://aistudio.google.com/docs/function-calling.md), [thinking](https://aistudio.google.com/docs/thinking).

Models in the manifest (list: [models](https://aistudio.google.com/docs/models.md); each has a page `https://aistudio.google.com/docs/models/<id>.md`): `gemini-3.5-flash-lite` (default), `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-argon`, `gemini-4-carbon`, `gemini-3.1-pro-preview`, `gemini-2.5-flash-lite` (`context: 1048576`), `gemma-4-31b-it`, `gemma-4-26b-a4b-it` (`context: 262144`; [Gemma on the Gemini API](https://gemma.ai/deployment/gemini-api/): function calling and system instructions). All have `tools: true`, `vision: false`; other ids can be added by the user. Retired ids are sent as their replacement: `gemini-3.7-flash` → `gemini-3.8-flash`, `gemini-3.5-flash` → `gemini-3.6-flash`, `gemini-flash-lite-latest` / `gemini-2.0-flash` / `gemini-2.0-flash-lite` → `gemini-3.5-flash-lite`.

Refused models (`ai:model_not_found`): names matching `search|grounding|deep-research|computer-use|code-exec|url-context`.

Thinking: `auto` leaves the model's default; `low` / `high` map to `thinkingLevel` for Gemini 3+ (Gemma: `minimal` / `high`), and to a token budget for Gemini 2.5 (`low` = 0, or 128 for Pro; `high` = the default). Thought parts never reach the text, the emits or the blob.

Gemma 4 answers HTTP 500/503 to a good share of requests that pass when sent again: a Gemma model retries on the same key up to twice (Gemini models do not), within the run's 10 sends.

Status table (docs as above; an `error` event inside the stream is classified the same way, and rotates only before any text or call was streamed):

| HTTP | Code | Next key? |
|---|---|---|
| 429, body or details mention `PerDay` / "per day" | `quota` | yes |
| 429 otherwise | `rate_limit` (`Retry-After` header, else `RetryInfo.retryDelay`) | yes |
| 401, 403 | `key` | yes |
| 400, `API_KEY_INVALID` / "API key not valid" / "API key expired" | `key` | yes |
| 400, token count or context message | `context_length` | no |
| 400 otherwise, other 4xx | `bad_request` | no |
| 404 | `model_not_found` | no |
| 413 | `too_large` | no |
| 5xx | `server` | no |

Finish table: `blockReason` on the prompt, or `SAFETY`, `PROHIBITED_CONTENT`, `BLOCKLIST`, `SPII`, `RECITATION` → `blocked` (text kept); `MALFORMED_FUNCTION_CALL`, `TOO_MANY_TOOL_CALLS`, `MALFORMED_RESPONSE`, `MISSING_THOUGHT_SIGNATURE` → `ai:bad_request`; `MAX_TOKENS` → `length`; `functionCall` parts → `tool_calls`; otherwise `stop` (`UNEXPECTED_TOOL_CALL` with text is a `stop`); no text and no calls → `ai:empty`; no finish reason at all → `ai:server`.

Provider data (`{ v: 2, text?: "<sig>", calls: [[callOrdinal, "<sig>"], …] }`): the real [thought signatures](https://aistudio.google.com/docs/thought-signatures.md) of the message, stored by kind and order (not by part position): `text` goes on the merged text part, `callOrdinal` is the index among the message's tool calls. On the next request the text parts are merged into one and each signature is put back on its part, whatever order the app keeps the parts in. When Gemini 3+ (or a custom id) gave no signature for the first call of a turn, `skip_thought_signature_validator` is sent on that call only; Gemini 2.x and Gemma never get it. Unknown or older blob shapes are ignored.

#### ChatGPT (`chatgpt-chat`)

Config: `apiKeys`, `model` (single select, custom values allowed, default `gpt-6-luna`), `reasoningEffort` (`auto` / `low` / `medium` / `high`), `maxOutputTokens` (256–128000). No `temperature` setting (all listed models are reasoning models).

Endpoint: OpenAI **Responses API** (`POST https://api.openai.com/v1/responses`, host `api.openai.com`), `stream: true`, `store: false`, `include: ["reasoning.encrypted_content"]`, never `previous_response_id`. Function tools always send `strict: false` so optional parameters remain optional. Responses API is used for the whole plugin because OpenAI docs specify that `gpt-6-luna` only supports Chat Completions function calling with `reasoning_effort: "none"`, and `gpt-6.1-sol` / `gpt-6.1-terra` require the Responses API for tool calling. Docs: [models](https://developers.openai.com/api/docs/models), [deprecations](https://developers.openai.com/api/docs/deprecations), [migrate to Responses](https://developers.openai.com/api/docs/guides/migrate-to-responses), [reasoning](https://developers.openai.com/api/docs/guides/reasoning), [streaming responses](https://developers.openai.com/api/docs/guides/streaming-responses), [error codes](https://developers.openai.com/api/docs/guides/error-codes).

Models in the manifest (all `tools: true`, `vision: false`; retired/scheduled-shutdown `gpt-5`, `gpt-5-mini`, `gpt-5-nano`, `gpt-4.1*`, `gpt-4o*` excluded): `gpt-6-luna` (default), `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6.2-astra`, `gpt-6-astra`, `gpt-5.5`, `gpt-5.4` (`context: 1050000`), `gpt-5.4-mini`, `gpt-5.2` (`context: 400000`).

Refused models (`ai:model_not_found`): names matching `(^|[/:])sonar`, `:online$`, `compound`, `-search-preview`, `-search-api`, `deep-research`, `computer-use`, `web[-_]?search`.

Status table: HTTP 401 (`key`, rotates), 403 (`key`, no rotate), 402 (`quota`, rotates), 429 quota codes (`quota`, rotates) / other 429 (`rate_limit` + `Retry-After`, rotates), 404 (`model_not_found`), 413 (`too_large`), 400/422 API key (`key`) / context length (`context_length`) / other (`bad_request`), 5xx & 408 (`server`), 3xx (`config`). In-stream `error` / `response.failed` events rotate only before any output was streamed.

Finish table: `response.completed` with calls → `tool_calls`, else text → `stop`, else `ai:empty`; `response.incomplete` with `max_output_tokens` (or text overflow) → `length` (calls dropped); `content_filter` or `response.refusal.delta` with no calls → `blocked`; missing terminal event → `ai:server`.

Provider data (`{ v: 1, seq: [...] }`): keeps `reasoning` items (`type`, `id`, `summary`, `encrypted_content`), per-message text slice offsets (`s`, `e`) with optional `phase`, and `function_call` ordinals to replay items in exact original order. Separate message items insert `\n\n` in both streamed and final text (excluded from slice offsets). A blob is emitted only when finish is `stop` or `tool_calls`, no call was dropped or renamed, and the last entry is a message or call; the same checks plus offset coverage run on replay (all or nothing, dropped on mismatch or over 256 KiB). Reasoning events, tool argument deltas, and SSE comments emit a 5 s status heartbeat (`thinking` before text, `generating` after text).

#### Claude (`claude-chat`)

Config: `apiKeys`, `model` (single select, custom values allowed, default `claude-opus-5-5`), `effort` (`auto` / `low` / `medium` / `high`), `maxOutputTokens` (256–64000, default 64000). No `temperature` setting (on `anthropic-version: 2026-10-21`, `temperature`, `top_p`, and `top_k` return 400 on every model).

Endpoint: Anthropic Messages API (`POST https://api.anthropic.com/v1/messages`, host `api.anthropic.com`), `stream: true`, headers `x-api-key`, `anthropic-version: 2026-10-21`, and `anthropic-beta: thinking-binding-controls-2026-08-01` for thinking models. Docs: [Messages API](https://docs.anthropic.com/en/api/messages).

Models in the manifest (all `tools: true`, `vision: false`, `context: 1000000` except `claude-haiku-4-5` at `200000`): `claude-opus-5-5` (default), `claude-fable-5-2`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-1`, `claude-fable-5`, `claude-opus-5`, `claude-opus-4-8`, `claude-opus-4-7`, `claude-opus-4-6`, `claude-sonnet-5`, `claude-sonnet-4-6`, `claude-haiku-4-5`.

Thinking: all models except `claude-haiku-4-5` and older families (`claude-3*`, `*-4-5`, `*-4-1`, `*-4-0`) send `thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } }`, the beta header, and optional `output_config: { effort }`. Excluded models send none of these and replay no thinking blocks. Thinking events, `ping`s, tool argument deltas, and SSE comments emit a status heartbeat at most once per 5 s (`thinking` before text, `generating` after text).

Tools send `eager_input_streaming: true` and `cache_control: { type: "ephemeral" }` on the last tool, with `tool_choice` `{ type: "auto" }` or `{ type: "none" }`. Messages alternate roles starting with `user` and never ending with `assistant`; tool results of a round are placed first in one `user` message; whitespace-only text is treated as empty and omitted.

Status table: 401/403 (`key`, rotates), 402 or 400 credit balance too low (`quota`, rotates), 429 (`rate_limit` + `Retry-After`, rotates), 404 (`model_not_found`), 413 (`too_large`), 400 prompt too long (`context_length`), other 400 (`bad_request`), 5xx and 529 (`server`). In-stream `error` events rotate only before anything was streamed.

Finish table: `end_turn` / `stop_sequence` → `stop`; `tool_use` → `tool_calls`; `max_tokens` → `length` (calls dropped); `model_context_window_exceeded` → `length` with text, else `ai:context_length`; `refusal` → `blocked` (calls dropped); no text and no calls → `ai:empty`; stream ending without `message_stop` and without `stop_reason` → `ai:server`.

Provider data (`{ v: 1, seq: [...] }`): keeps `thinking` (text + non-empty signature) and `redacted_thinking` (non-empty data) blocks unchanged with per-block text slice offsets (`s`, `e`) and `tool_use` ordinals. Text blocks separated by a non-text block insert `\n\n` in both streamed and final text (excluded from slice offsets; adjacent text blocks stay joined). A blob is emitted only when finish is `stop` or `tool_calls`, no call was dropped or renamed, every thinking/redacted block has non-empty signature/data, and the last entry is text or a call; the same checks plus offset coverage run on replay (all or nothing, dropped on mismatch or over 256 KiB).

#### DeepSeek (`deepseek-chat`)

Config: `apiKeys`, `model` (single select, custom values allowed, default `deepseek-flash`), `thinking` (`default` / `off`), `temperature` (0–2, only when `thinking: off`), `maxOutputTokens` (256–65536).

Endpoint: `POST https://api.deepseek.com/chat/completions` (host `api.deepseek.com`), sharing byte-identical `openai_core.js` with `openai-compatible-chat`. Docs: [models & pricing](https://api-docs.deepseek.com/quick_start/pricing/), [thinking mode](https://api-docs.deepseek.com/guides/thinking_mode/), [error codes](https://api-docs.deepseek.com/quick_start/error_codes/).

Models in the manifest (real API ids only, `tools: true`, `vision: false`, `context: 1000000`): `deepseek-flash` (default), `deepseek-v4-pro`.

Status & finish tables: same as OpenAI-compatible (401/402/429 rotate). Provider data (`{ v: 1, p: "deepseek", rc }`): echoes `reasoning_content` on later turns when thinking is on; truncated surrogate-safely to the 256 KiB blob budget.

#### Grok (`grok-chat`)

Config: `apiKeys`, `model` (single select, custom values allowed, default `grok-4.20-0309-non-reasoning`), `reasoningEffort` (`auto` / `low` / `medium` / `high`, sent only for `grok-4.3`, `grok-4.5`, `grok-4.6`, `grok-4.7`), `temperature` (0–2, omitted for Grok 4.5+), `maxOutputTokens` (256–65536).

Endpoint: `POST https://api.x.ai/v1/chat/completions` (host `api.x.ai`), sharing byte-identical `openai_core.js` with `openai-compatible-chat`. Docs: [models](https://docs.grok.com/developers/models), [reasoning](https://docs.grok.com/developers/model-capabilities/text/reasoning), [function calling](https://docs.grok.com/developers/tools/function-calling), [debugging errors](https://docs.grok.com/developers/debugging).

Models in the manifest (`tools: true`, `vision: false`): `grok-4.20-0309-non-reasoning` (default), `grok-4.20-0309-reasoning`, `grok-4.3` (`context: 1000000`), `grok-4.5`, `grok-4.6`, `grok-4.7` (`context: 500000`).

Status & finish tables: same as OpenAI-compatible, plus HTTP 400 with an API key error message classifies as `key` and rotates to the next key. No provider blob is needed on Chat Completions.

#### Checks and live runs

Offline (no network, no keys; the harness in `tools/chat_harness.js` follows the QuickJS runtime and the host's fetch rules, and fails a run that leaks a key or breaks the contract):

```bash
node tools/chat_harness.js --self-test
node tools/check_openai_compatible_chat.js
node tools/check_gemini_chat.js
node tools/check_chatgpt_chat.js
node tools/check_claude_chat.js
node tools/check_deepseek_chat.js
node tools/check_grok_chat.js
node tools/check_chat_core_copies.js
```

Live (spends quota; a three-turn conversation with a fake `search_library` tool against the real provider). Keys come from environment variables only (a value may hold several keys separated by a comma or newline), never from arguments or files; the output holds only statuses, codes, finish reasons, tool names and sizes:

```bash
GEMINI_API_KEY=... node tools/run_chat_live.js --plugin src/ai-chat/gemini-chat --model gemini-3.5-flash-lite --key-env GEMINI_API_KEY --auth-header x-goog-api-key
OPENAI_API_KEY=... node tools/run_chat_live.js --plugin src/ai-chat/chatgpt-chat --model gpt-6-luna --key-env OPENAI_API_KEY
ANTHROPIC_API_KEY=... node tools/run_chat_live.js --plugin src/ai-chat/claude-chat --model claude-opus-5-5 --key-env ANTHROPIC_API_KEY --auth-header x-api-key
DEEPSEEK_API_KEY=... node tools/run_chat_live.js --plugin src/ai-chat/deepseek-chat --model deepseek-flash --key-env DEEPSEEK_API_KEY
XAI_API_KEY=... node tools/run_chat_live.js --plugin src/ai-chat/grok-chat --model grok-4.20-0309-non-reasoning --key-env XAI_API_KEY
DEEPSEEK_API_KEY=... node tools/run_chat_live.js --plugin src/ai-chat/openai-compatible-chat --preset deepseek --model deepseek-chat --key-env DEEPSEEK_API_KEY
node tools/run_chat_live.js --help
```

### Config Schema Reference

Mục `config` trong `plugin.json` hỗ trợ tối đa 20 trường. Hilody hỗ trợ chính xác **5 mode** cấu hình (theo `lib/core/lyrics/plugins/package/plugin_config_parser.dart`):

| Mode | Format | Các thuộc tính bổ sung | Kiểu `default` | Giá trị khi đọc `localConfig.getItem(key)` |
| :--- | :--- | :--- | :--- | :--- |
| `input` | `text` *(mặc định)* | `placeholder`, `minLength`, `maxLength` | `string` | `string` hoặc `null` |
| `input` | `multiline` | `rows` (1–10, mặc định 3), `minLength`, `maxLength` | `string` | `string` hoặc `null` |
| `input` | `number` | `min`, `max`, `step` (số thực) | finite number | `number` hoặc `null` |
| `input` | `integer` | `min`, `max`, `step` (số nguyên) | integer | `number` hoặc `null` |
| `input` | `url` | `placeholder` | string URL (`https://...`) | `string` hoặc `null` |
| `select` | `single` *(mặc định)* | `options: [{ value, title, subtitle? }]` | `string` (thuộc options) | `string` hoặc `null` |
| `select` | `multiple` | `options`, `minItems`, `maxItems` | `string[]` | `string[]` hoặc `null` |
| `toggle` | *(không có)* | *(không có)* | `boolean` (`true`/`false`) | `boolean` hoặc `null` |
| `list` | `text` / `number` / `integer` / `url` | `placeholder`, `minItems`, `maxItems` (≤ 50) | `Array` tương ứng | `Array` hoặc `null` |
| `map` | `text` *(hoặc để trống)* | `maxItems` (≤ 50) | Object key-value | `Object` hoặc `null` |

> **Lưu ý**: Tuyệt đối không dùng các mode ngoài 5 mode trên (ví dụ không dùng `textarea`, hãy dùng `mode: "input"` với `format: "multiline"`).

## Plugins

### NetEase Cloud Music (`netease`)

Finds lyrics at NetEase Cloud Music (`music.163.com`) through its **unofficial** web API.

- Search by title and primary artist (or the text typed in the manual search), up to 20 results.
- Returns synced LRC lyrics when NetEase has them, plain text otherwise.
- Marks instrumental songs (`pureMusic` / `nolyric`) so the app shows "instrumental" instead of "no lyrics". NetEase's "no lyrics yet" placeholder counts as no lyrics.
- Removes NetEase's credit lines (作词, 作曲, 编曲 …) at the start and end of the lyrics; a credit-looking line in the middle stays. Lyrics saved before this update keep their credits until you clear this plugin's saved lyrics (Sources → plugin → Data).
- No translation: `tlyric` and `klyric` are ignored.
- No cookie, key or login; only the host `music.163.com` is used.

### ZingMP3 (`zingmp3`)

Finds synced LRC lyrics at ZingMP3 (`zingmp3.vn`, files from `static-zmp3.zmdcdn.me`) through the **unofficial** web API of the site.

- Search by title and primary artist (then by title alone), or the text typed in the manual search; songs without lyrics are not listed.
- Requests are signed like the web client does. The API key, secret key and client version are plugin settings with the web client's public values as defaults; if the plugin reports `signature refused`, ZingMP3 changed them and you can paste new ones.
- A session cookie from the home page is kept in the plugin's storage and renewed by itself.
- Removes credit lines (`Bài hát:`, `Ca sĩ:` …) at the start and end of the lyrics.
- Using the unofficial API may go against ZingMP3's terms of service; that risk is yours.

### NhacCuaTui (`nhaccuatui`)

Finds synced (LRC) lyrics at NhacCuaTui (`nhaccuatui.com`, files from `lyric.nct.vn`) through the **unofficial** web API of the site.

- Search by title and primary artist (then by title alone), or the text typed in the manual search.
- Decrypts synced LRC lyrics from NCT's encrypted timed lyric files using RC4 stream cipher.
- Falls back to plain text lyrics if no synced lyric is available.
- Removes credit lines (`Bài hát:`, `Ca sĩ:`, `Lời bài hát:` …) at the start and end of the lyrics.
- No cookie, key or login required; only the hosts `graph.nhaccuatui.com` and `lyric.nct.vn` are used.

### Musixmatch (`musixmatch`)

Finds synced (LRC) lyrics at Musixmatch through its mobile API (`apic-appmobile.musixmatch.com`).

- Search by title and primary artist (or manual search text).
- Returns synced LRC lyrics when available, plain text otherwise.
- Identifies and marks instrumental tracks (`instrumental: true`).
- Removes promotional watermarks, disclaimers, and metadata credit headers/footers.
- Automatic user token generation and caching, with fallback default token and optional custom `userToken` setting in plugin preferences.
- Only the host `apic-appmobile.musixmatch.com` is used.

### QQ Music (`qqmusic`)

Finds synced (LRC) lyrics at QQ Music (`qq.com`, API hosts `c.y.qq.com`, `i.y.qq.com`, `u.y.qq.com`) through its unofficial web API.

- Search by title and primary artist (or manual search text).
- Returns synced LRC lyrics when available, plain text otherwise.
- Identifies and marks instrumental tracks (`此歌曲为没有填词的纯音乐，请您欣赏`).
- Decodes HTML entities and removes credit lines (`作词`, `作曲`, `编曲`, `Written by`, `Composed by` …) at the start and end of the lyrics.
- No cookie, key or login required; only the hosts `c.y.qq.com`, `i.y.qq.com`, and `u.y.qq.com` are used.

### PetitLyrics (`petitlyrics`)

Finds synced (LRC) lyrics at PetitLyrics (プチリリ, `on.petitlyrics.com`) through its mobile API.

- Search by title and primary artist (or manual search text).
- Decodes word-synced (WSY) and line-synced (LSY) formats into standard synced LRC.
- Falls back to plain text lyrics when synced lyrics are not available.
- Decodes HTML entities and handles Japanese multi-byte UTF-8 encoding.
- No cookie, key or login required; only the hosts `on.petitlyrics.com` and `petitlyrics.com` are used.

### Kugou Music (`kugou`)

Finds synced (LRC) lyrics at Kugou Music (酷狗音乐, `lyrics.kugou.com`) through its desktop lyric API.

- Search by title and primary artist (with `Artist - Title` indexing), or manual search text.
- Optional track duration matching to rank closest lyric matches.
- Returns synced LRC lyrics decoded from Base64 UTF-8.
- Identifies and marks instrumental tracks (`纯音乐，请欣赏`).
- Decodes HTML entities and removes credit lines (`作词`, `作曲`, `编曲`, `Written by`, `Composed by` …) at the start and end of the lyrics.
- No cookie, key or login required; only the host `lyrics.kugou.com` is used.

### Spotify (`spotify`)

Finds synced (LRC) lyrics at Spotify (`open.spotify.com`, `spclient.wg.spotify.com`) through its Web Player internal API.

- Search by title and primary artist (or manual search text) via the Spotify Web API.
- Converts `LINE_SYNCED` time codes into standard synced LRC lyrics, with fallback to plain text.
- Generates dynamic TOTP tokens against Spotify's server-time challenge using bundled and auto-updating cipher dictionaries.
- Requires your user session cookie (`sp_dc`) configured in the plugin settings (stored as plain text in Hilody's plugin settings on the device).
- Hosts used: `open.spotify.com`, `api.spotify.com`, `spclient.wg.spotify.com`, and `raw.githubusercontent.com`.

### J-Lyric (`jlyric`)

Finds lyrics at J-Lyric.net (`j-lyric.net`) for Japanese music (J-Pop, Anisong, Vocaloid, Enka, Idol).

- Search by title and primary artist, or manual search text.
- Fallback multi-step search strategies to handle artist/title permutations.
- Returns clean plain text lyrics with furigana/ruby reading tags cleaned up.
- Licensed officially by JASRAC and NexTone.
- No cookie, key or login required; only the host `j-lyric.net` is used.

### Color Coded Lyrics (`colorcodedlyrics`)

Finds multi-version K-Pop and Asian pop lyrics at Color Coded Lyrics (`colorcodedlyrics.com`).

- Search by title and primary artist, or manual search text. Includes fallback strategies for short titles and slug aliases (e.g. `twice-tt`).
- Automatically parses and separates multi-column structures (Hangul / Original language, Latin Romanization, English translation) and member line attributions across modern Gutenberg columns and classic tables.
- Filter out non-song index/discography posts to keep results relevant.
- Configurable `preferredSection` setting in plugin preferences: choose between "All sections" (default), "Romanization only", "Original language only", or "English translation only".
- No cookie, key or login required; only the host `colorcodedlyrics.com` is used.

### LRCLIB (`lrclib`)

Finds synced (LRC) and plain text lyrics from LRCLIB (`lrclib.net`), the largest open community-driven lyrics database.

- Direct access via LRCLIB's official public REST API (`lrclib.net/api`).
- Returns high-quality synchronized LRC lyrics when available, plain text otherwise.
- Identifies and marks instrumental tracks (`instrumental: true`).
- Supports search by song tags (title, artist, album, duration) and manual search queries.
- Completely free with no API key, cookie, or login required; only the host `lrclib.net` is used.

### Megalobiz (`megalobiz`)

Finds synchronized (LRC) lyrics from Megalobiz (`megalobiz.com`) through its official public developer API (`api.megalobiz.com`).

- Search by title, artist, duration matching, or free text query.
- Returns synchronized LRC timestamps. Automatically cleans Megalobiz metadata headers.
- Works out of the box with free anonymous access; optionally accepts a custom API key from https://megalobiz.com/developers for higher rate limits.
- Only the host `api.megalobiz.com` is used.

### Vocaloid Lyrics Wiki (`vocaloidlyrics`)

Finds multi-version Vocaloid, CeVIO, Utaite, and Synthesizer V lyrics from Vocaloid Lyrics Wiki (`vocaloidlyrics.miraheze.org`).

- Search by song title, producer/artist, or free text query via the MediaWiki search API.
- Extracts original Japanese lyrics, Romaji transliteration, and English translation from wiki tables.
- Configurable `preferredSection` setting: "All sections (Japanese, Romaji, English)" (default), "Romaji only", "Original Japanese only", or "English translation only".
- Completely free with no API key or login required; only the host `vocaloidlyrics.miraheze.org` is used.

### Anime Song Lyrics (`animesonglyrics`)

Finds Japanese anime songs, opening, and ending themes from Anime Song Lyrics (`animesonglyrics.com`).

- Search by song title and artist.
- Extracts side-by-side lyrics: Romaji, Kanji / Japanese, and English translation.
- Configurable `preferredSection` setting: "All sections (Romaji, Kanji, English)" (default), "Romaji only", "Kanji only", or "English only".
- Only the host `www.animesonglyrics.com` is used.

### Kuwo Music (`kuwo`)

Finds synchronized (LRC) lyrics from Kuwo Music (酷我音乐, `kuwo.cn` / `search.kuwo.cn`).

- Search by song title, artist, or query text using Kuwo's search API.
- Fetches synchronized LRC lyrics via Kuwo's lyric service, decoding numeric character references and formatting timestamps (`[mm:ss.xx]`).
- Detects instrumental tracks (`此歌曲为没有填词的纯音乐，请您欣赏`).
- Cleans intro/outro credit tags (`作词`, `作曲`, `编曲`, etc.).
- Only the hosts `search.kuwo.cn` and `kuwo.cn` are used.

### Hợp Âm Chuẩn (`hopamchuan`)

Finds Vietnamese lyrics and guitar chords from Hợp Âm Chuẩn (`hopamchuan.com`).

- Search by song title and singer/composer name.
- Extracts song lyrics with inline guitar chords (`[Am]`, `[F]`, `[C]`, `[G]`).
- Configurable `showChords` setting: toggle inline chord display on (default) or off (pure lyrics without chord annotations).
- Only the host `hopamchuan.com` is used.

### Unison (`unison`)

Finds synced (LRC) and plain text lyrics from Unison (`unison.betterlyrics.org`), a community-submitted lyrics database.

- Search by song title, artist, album, and duration (or manual `Title - Artist` queries).
- Parses community-submitted TTML, LRC (stripping inline word tags), and plain text lyrics into line-synced LRC or plain text; background-vocal spans (`ttm:role="x-bg"`) are excluded from the main lines.
- Completely free with no API key, cookie, or login required; only the host `unison.betterlyrics.org` is used.

### BiniLyrics (`binilyrics`)

Finds synced (LRC) and plain text lyrics via the public LyricsPlus API (`lyricsplus.binimum.org`).

- Search by song title and artist (or free-text manual query) via `/v1/songlist/search`, with a direct `/v2/lyrics/get` fallback when the songlist returns no hits.
- Converts word-synced and line-synced LyricsPlus payloads into line-synced LRC (or plain text for static lyrics), excluding background-vocal spans.
- Completely free with no API key, cookie, or login required; only the host `lyricsplus.binimum.org` is used.

### Gemini Translate (`gemini-translate`)

Translates lyrics line by line with the Google Gemini API (`generativelanguage.googleapis.com`), keeping the singer's voice and the line count.

- Needs Hilody with translate plugin support (PR #100) and your own API key from https://aistudio.google.com/app/apikey. The key is stored as plain text in Hilody's plugin settings on the device, never in logs. Several keys can be listed; the next is used when one is refused or out of quota.
- **What is sent to Google:** the lines to translate; with *Send the song as context* on (default), also the title, artist and the full lyrics of the song. Check Google's terms and data policy for the API tier of your key.
- Gemini detects the source language of each line; lines already in the target language are hidden by the app.
- Model list: `gemini-3.5-flash-lite` (default), `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-argon`, `gemini-4-carbon`, Gemini 3 previews, `gemini-3.1-flash-lite`, Gemini 2.5 (older accounts; from 2026-12-01 Google routes 2.5 Flash to 3.5 Flash-Lite and 2.5 Pro to 3.8 Flash), `gemma-4-31b-it`, `gemma-4-26b-a4b-it`.
- Options: model, style (natural, close, poetic, singable), thinking, temperature, safety filter, retry of skipped lines, your own instruction and a full system prompt.
- Thinking: Gemini 4 refuses *Minimal* and runs it as *Low*; Gemma 4 only thinks at *High* (any other level turns thinking off). Gemma gets the JSON shape in the prompt instead of a response schema.
- Errors: all keys refused is *key*, a daily quota is *quota*, a per-minute limit is *rate limited*. Gemma 4 retries an HTTP 500/503 up to twice on the same key. A run uses at most 10 sends, retries included.

### ChatGPT Translate (`chatgpt-translate`)

Translates lyrics line by line with the OpenAI ChatGPT API (`api.openai.com`), keeping the singer's voice and the lines in sync.

- Needs Hilody with translate plugin support and your own OpenAI API key from https://platform.openai.com/api-keys. Multiple keys can be specified; the next key is used when one is refused or out of quota.
- **What is sent to OpenAI:** the lines to translate; with *Send the song as context* on (default), also the title, artist and full lyrics of the song as context.
- Model list: `gpt-6-luna` (default), `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-astra`, `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`, `gpt-5` / `gpt-5-mini` (shut down 2026-12-11), `gpt-4.1` / `gpt-4o` and their minis (shut down 2027-01-14).
- Options: model, reasoning effort (`auto`, `none`, `low`, `medium`, `high`), style (natural, literal, poetic, singable), temperature, max output tokens, retry of skipped lines, custom instruction, full system prompt.
- Errors: 401/403 is *key*, 429 quota is *quota*, 429 rate limit is *rate limited*. A run uses at most 10 sends.

### Claude Translate (`claude-translate`)

Translates lyrics line by line with the Anthropic Claude API (`api.anthropic.com`), keeping the singer's voice and the lines in sync.

- Needs Hilody with translate plugin support and your own Anthropic API key from https://console.anthropic.com. Multiple keys can be specified; rotates upon failure.
- **What is sent to Anthropic:** the lines to translate; with *Send the song as context* on (default), also the title, artist and lyrics context.
- Model list: `claude-opus-5-5` (default), `claude-fable-5-2`, `claude-sonnet-5-5`, `claude-haiku-5-5`, then older ones (`claude-fable-5-1`, `claude-opus-5`, `claude-sonnet-5`, `claude-haiku-4-5`, `claude-3-7-sonnet-latest`, etc.). A model already picked in the settings keeps working.
- Options: model, style (natural, literal, poetic, singable), temperature (on models that accept temperature), max output tokens, retry of skipped lines, custom instruction, full system prompt.
- Errors: 401/403 is *key*, 429 is *rate limited*, 529 is overloaded server.

### DeepSeek Translate (`deepseek-translate`)

Translates lyrics line by line with the DeepSeek API (`api.deepseek.com`), keeping the singer's voice and the lines in sync.

- Needs Hilody with translate plugin support and your own DeepSeek API key from https://platform.deepseek.com. Multiple keys can be specified; rotates upon failure.
- **What is sent to DeepSeek:** the lines to translate; with *Send the song as context* on (default), also the title, artist and lyrics context.
- Model list: `deepseek-flash` (default), `deepseek-flash-thinking`, `deepseek-v4-pro`, `deepseek-v4-pro-thinking`, `deepseek-chat`, `deepseek-reasoner`.
- Options: model, style (natural, literal, poetic, singable), temperature, max output tokens, retry of skipped lines, custom instruction, full system prompt.
- Errors: 401/403 is *key*, 402 is *quota* (Insufficient Balance), 429 is *rate limited*.

### Grok Translate (`grok-translate`)

Translates lyrics line by line with the xAI Grok API (`api.x.ai`), keeping the singer's voice and the lines in sync.

- Needs Hilody with translate plugin support and your own xAI API key from https://console.x.ai. Multiple keys can be specified; rotates upon failure.
- **What is sent to xAI:** the lines to translate; with *Send the song as context* on (default), also the title, artist and lyrics context.
- Model list: `grok-4.20-0309-non-reasoning` (default), `grok-4.20-0309-reasoning`, `grok-4.3`, `grok-4.5`, `grok-4.7`, `grok-2-latest`, `grok-beta`.
- Options: model, reasoning effort, style (natural, literal, poetic, singable), temperature, max output tokens, retry of skipped lines, custom instruction, full system prompt.
- Errors: 401/403 is *key*, 429 is *rate limited* or *quota*.

### OpenAI-compatible Translate (`openai-compatible-translate`)

Translates lyrics line by line with any OpenAI-compatible API (DeepSeek, OpenRouter, Groq, Together AI, SiliconFlow, Mistral, etc.), keeping the singer's voice and the lines in sync.

- Connects to any service implementing the OpenAI chat completions format. Default base URL is `https://api.deepseek.com/v1`, default model is `deepseek-chat`.
- Automatically normalizes the base URL, appends `/v1` when missing, and handles Google Gemini's `/openai` layer.
- Options: Base URL, API keys, model name (free-form text input), style, temperature, max output tokens, retry of skipped lines, custom instruction, system prompt.
- Supported hosts declared in manifest: DeepSeek, OpenAI, OpenRouter, Groq, Together, Mistral, Google Gemini, SiliconFlow, Moonshot, MiniMax, Qwen DashScope, Novita, Fireworks, xAI, Perplexity, Cohere, Cloudflare, DeepInfra.

### DeepL Translate (`deepl-translate`)

Translates lyrics line by line with the DeepL API v2 (`api-free.deepl.com` for keys ending in `:fx`, `api.deepl.com` otherwise).

- Needs Hilody with translate plugin support (PR #100) and your own DeepL API key (the Free plan works). The key is stored as plain text in Hilody's plugin settings on the device.
- **What is sent to DeepL:** the lines to translate; with *Send the song as context* on (default), also a short context text with the title and artist (not translated, not billed). The lyrics themselves are not sent as context.
- Options: formality (`prefer_more` / `prefer_less`, used only where DeepL supports it), English variant (US/GB), Portuguese variant (BR/PT).
- Languages: the 29 languages of Hilody's table that DeepL can produce. Hindi, Persian, Malay, Welsh, Albanian, Armenian, Basque, Burmese, Georgian, Icelandic, Macedonian and Maori are not offered.
- One send per chunk of up to 50 lines. Errors: 403 is *key*, 456 *quota*, 429/529 *rate limited*, 5xx *server*.

### Google Translate (`google-translate`)

Translates lyrics line by line using Google Translate.

- **Works out of the box without an API key** using the free web service (`translate.googleapis.com` or `translate.google.com`).
- Optionally supports official **Google Cloud Translation API v2** keys (`translation.googleapis.com`) with automatic key rotation upon rate-limiting or quota exhaustion.
- Options: Google Translate service domain (`translate.googleapis.com` / `translate.google.com`), optional Cloud Translation API keys, preserve empty and musical symbol lines (`♪`, `(x2)`).
- Languages: supports all 41 languages in Hilody's standard language table.
- Automatic HTML entity decoding and source language detection mapping.

### Immersive Translate (`immersive-translate`)

Translates lyrics line by line using Immersive Translate's AI engines.

- Uses your own `user_token` from the official Immersive Translate extension or account profile (https://immersivetranslate.com/profile/).
- Model list: `babelfast-pro` (BabelFast, fast and optimized), `deepl-pro` (DeepL Pro), `deepseek-pro`, `gemini-pro`, `openai-pro`, `claude-pro`, `qwen-pro`, `grok-pro`, `openai-max` (GPT-5.4), `claude-max` (Claude Sonnet 4.6), `gemini-max`, `kimi-max`, `zhipu-max`.
- Supports SSE streaming response and preserves musical symbol lines (`♪`, `(x2)`).

### Edge Translate (`edge-translate`)

Translates lyrics line by line using Microsoft Edge's translation service (`edge.microsoft.com`).

- **Works out of the box with no API key or token required**.
- Sends text chunks as structured JSON arrays, matching the Edge browser translator.
- Preserves empty and musical symbol lines (`♪`, `(x2)`).

### Baidu Translate (`baidu-translate`)

Translates lyrics line by line using the official Baidu Translation Open API (`fanyi-api.baidu.com`).

- Requires your own Baidu Translation App ID and Secret Key from https://fanyi-api.baidu.com.
- Uses MD5 request signing (`load('crypto.js')`) and maps Baidu language codes (`vie`, `zh`, `cht`, `jp`, `kor`, `fra`, `spa`...).
- Preserves empty and musical symbol lines (`♪`, `(x2)`).

### Naver Papago Translate (`papago-translate`)

Translates lyrics line by line using the official Naver Papago Translation API (`papago.apigw.ntruss.com` or `openapi.naver.com`).

- Renowned for industry-leading translation quality for Korean (K-Pop) and Japanese (J-Pop/Anime).
- Supports both **NAVER Cloud Platform (NCP)** (`X-NCP-APIGW-API-KEY-ID` / `X-NCP-APIGW-API-KEY`) and **Naver Developers** (`X-Naver-Client-Id` / `X-Naver-Client-Secret`).
- Automatic source language detection (`source=auto`) and language code mapping (`ko`, `ja`, `zh-CN`, `zh-TW`, `vi`, `id`, `th`, `en`...).
- Optional honorific speech style (존댓말) toggle for Korean translations (`honorific=true`).
- Automatic fallback to line-by-line translation if a multiline batch returns mismatched line counts.
- Preserves empty and musical symbol lines (`♪`, `(x2)`).

### Qwen Translate (`qwen-translate`)

Translates lyrics line by line using Alibaba Cloud DashScope (Qwen) API (`dashscope-intl.aliyuncs.com` or `dashscope.aliyuncs.com`).

- Renowned for outstanding comprehension of Chinese, Japanese, and multilingual nuance.
- Uses OpenAI-compatible API format with structured JSON outputs.
- Multiple model choices: `qwen-plus` (balanced default), `qwen-turbo` (fast), `qwen-max` (flagship), specialized machine translation models (`qwen-mt-plus`, `qwen-mt-turbo`), open weights `qwen2.5-72b-instruct` / `qwen2.5-32b-instruct` / `qwen2.5-14b-instruct` / `qwen2.5-7b-instruct`, or custom model names.
- Region selection: International (Singapore) or China Mainland (Beijing), plus optional custom endpoint override.
- Automatic key rotation, retry on untranslated lines, and musical symbol line preservation (`♪`, `(x2)`).

### Streaming plugins — Genre contract

When `genre.js` is called with no input, it returns **shape A**, an array of genre entries:

```json
[{ "title": "...", "group": "...", "input": "...", "script": "genre.js" }]
```

- `title` (required, 1–100 chars), `input` (required, non-empty string ≤ 8 KiB, unique), `group` (optional, non-empty string ≤ 100 chars, at most 30 groups), `script` (`"genre.js"` when present).
- Do **not** include a `color` field: the Hilody app picks genre tile colours itself from the genre name (like its local library). `color` is no longer part of the contract, the app ignores it, and `tools/validate_source_output.js` flags any genre entry that still carries `color` as an error.

### Audius (`audius`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Cung cấp khả năng tìm kiếm bài hát, dán link track/album/playlist và giải mã link stream MP3 320 kbps chất lượng cao từ nền tảng Audius thông qua REST API công khai (`api.audius.co`).

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở, phân trang bằng `next` (offset):

| Tab | API | Nội dung | Kiểu | BXH | Phân trang |
|---|---|---|---|---|---|
| Thịnh hành | `/v1/tracks/trending` | Track thịnh hành | danh sách | có | có |
| Underground | `/v1/tracks/trending/underground` | Track thịnh hành trong nhóm ít lượt nghe (underground) — **không phải** track mới nhất | danh sách | không | có |
| Playlist hot | `/v1/playlists/trending` | Playlist thịnh hành | danh sách | không | có |

Audius không có endpoint "track mới nhất" (search của nó chỉ xếp theo độ liên quan), nên tab tên "Mới" cũ được bỏ thay vì gọi tab Underground là "Mới".

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: từ khoá tìm kiếm, link bài hát Audius (`https://audius.co/...`), hoặc link album/playlist (`https://audius.co/.../playlist/...`).
    - `next`: offset phân trang (ví dụ `"20"`, `"40"`).
  - Output: `Response.success({ items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`
    - `artworkUrl`: ưu tiên ảnh vuông độ phân giải cao `480x480` hoặc `1000x1000` từ Audius CDN.

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
    - Khi không có `fresh` (hoặc `false`): đọc cache nếu còn hạn.
    - Khi `fresh: true`: bỏ qua cache, gọi trực tiếp endpoint Audius để lấy link stream mới nhất và ghi đè cache. Nếu resolve thất bại, xóa entry cache cũ.
  - Output: `Response.success({ url, headers, mimeType, bitrate, expiresAtMs })`
    - `url`: link stream MP3 320 kbps trực tiếp từ node Audius Creator hoặc Cloudflare R2 storage.
    - `mimeType`: `audio/mpeg`.
    - `bitrate`: `320000` (320 kbps).
    - `expiresAtMs`: thời hạn URL stream (mặc định 2 tiếng).

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Yêu cầu trả phí hoặc cấp quyền | Bài hát bị khoá bản quyền, NFT/gated, hoặc yêu cầu mua bằng USDC. |
| `unavailable` | Bài hát không khả dụng | ID bài hát không tồn tại, đường link Audius sai, bài hát đã bị gỡ bỏ. |
| `unsupported` | Nội dung không hỗ trợ | Bài hát có cờ `is_streamable: false`. |
| `invalidResponse` | Phản hồi bất thường | Audius API trả về JSON sai cấu trúc. |
| `network` | Lỗi mạng / timeout | Kết nối bị ngắt, máy chủ Audius lỗi HTTP 5xx. |

### SoundCloud (`soundcloud`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Cung cấp khả năng tìm kiếm bài hát, dán link track/playlist và giải mã link stream HLS AAC 160 kbps (hoặc MP3) chất lượng cao từ SoundCloud thông qua API v2 nội bộ (`api-v2.soundcloud.com`). Tự động trích xuất và xoay vòng `client_id` từ web client, tự hồi phục khi token hết hạn.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở, phân trang bằng `next` (offset):

| Tab | API | Nội dung | Kiểu | Phân trang |
|---|---|---|---|---|
| Thịnh hành | `/charts?kind=trending&genre=soundcloud:genres:all-music` | Bảng thịnh hành thật của SoundCloud | danh sách | có |
| Tìm playlist hot | `/search/playlists?q=hot hits` | Playlist nổi bật (tìm theo từ khoá) | danh sách | có |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: từ khoá tìm kiếm, link bài hát SoundCloud (`https://soundcloud.com/...`), hoặc link playlist/set (`https://soundcloud.com/.../sets/...`).
    - `next`: offset phân trang (ví dụ `"20"`, `"40"`).
  - Output: `Response.success({ items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`
    - `artworkUrl`: tự động chuyển đổi sang ảnh vuông sắc nét độ phân giải cao `500x500` (`-t500x500.jpg`).

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
    - Khi không có `fresh` (hoặc `false`): đọc cache nếu còn hạn.
    - Khi `fresh: true`: bỏ qua cache, gọi SoundCloud API để resolve URL phát mới nhất và ghi đè cache. Nếu resolve thất bại, xóa entry cache cũ.
  - Output: `Response.success({ url, headers, mimeType, bitrate, expiresAtMs })`
    - `url`: link stream playlist HLS (`.m3u8`) từ SoundCloud CloudFront CDN.
    - `headers`: headers đính kèm (`Referer: https://soundcloud.com/`).
    - `mimeType`: `application/x-mpegURL` (hoặc `audio/mp4`).
    - `bitrate`: `160000` (160 kbps AAC) hoặc `96000` (tiết kiệm dữ liệu).
    - `expiresAtMs`: thời hạn URL stream được ký từ CDN (`expires=` trên URL, xấp xỉ 2 tiếng).

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Yêu cầu tài khoản SoundCloud Go+ | Bài hát thuộc gói trả phí Go+ (`policy: "SNIP"`), chỉ nghe thử 30 s. |
| `unavailable` | Bài hát không khả dụng | ID bài hát không tồn tại, đường link sai, bài hát đã bị xoá hoặc bị chặn theo vùng/quốc gia (`policy: "BLOCK"`). |
| `unsupported` | Nội dung không hỗ trợ | Bài hát có cờ `streamable: false` hoặc không có transcoding audio. |
| `invalidResponse` | Phản hồi bất thường | SoundCloud API trả về JSON sai cấu trúc. |
| `network` | Lỗi mạng / timeout | Kết nối bị ngắt, máy chủ SoundCloud lỗi HTTP 5xx. |

### YouTube (`youtube`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Cung cấp khả năng tìm kiếm video/playlist âm nhạc và giải mã trực tiếp URL luồng audio (Opus ~160 kbps hoặc AAC ~128 kbps) từ YouTube thông qua client Innertube `VISIONOS`.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở:

| Tab | API | Nội dung | Kiểu | BXH | Phân trang |
|---|---|---|---|---|---|
| Khám phá | Innertube `browse` (kênh YouTube Music Topic) | Trang trộn nhiều mục như trước | section | không | không |
| BXH Việt Nam | `music.youtube.com` Innertube `browse` (`VLPL…` 100 video nhạc hàng đầu VN) | Top 100 bài hát | danh sách | có | không |
| Video nhạc mới | `music.youtube.com` Innertube `browse` (`FEmusic_new_releases`) | Video nhạc mới (API chỉ trả video, không trả album) | danh sách | không | không |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: từ khóa tìm kiếm, link video YouTube (`https://youtu.be/...`, `watch?v=...`), hoặc link danh sách phát (`playlist?list=...`).
    - `next`: token phân trang từ kết quả trước (tùy chọn).
  - Output: `Response.success({ items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`
    - `artworkUrl`: URL ảnh thumbnail không viền đen (ưu tiên ảnh vuông nếu có, hoặc `hq720` / `mqdefault`; không bao giờ trả về `hqdefault.jpg` 4:3). App luôn cắt vuông lấy phần giữa.

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
    - Khi không có `fresh` (hoặc `false`): đọc cache nếu còn hạn.
    - Khi `fresh: true`: bỏ qua cache, luôn gọi Innertube để resolve URL mới, rồi ghi đè cache bằng kết quả mới. Nếu resolve thất bại thì xoá entry cache cũ; không bao giờ trả lại URL cũ đã hết hạn hoặc lỗi.
    - App dùng cờ `fresh: true` khi gặp HTTP 403 (do đổi mạng / IP khác với `ip=` trên URL) hoặc khi đã quá `expiresAtMs`.
  - Output: `Response.success({ url, headers, mimeType, bitrate?, expiresAtMs })`
    - `url`: link stream Googlevideo trực tiếp (chỉ audio).
    - `headers`: headers cần gửi kèm khi proxy kéo byte stream (`User-Agent`, `Referer: https://www.youtube.com/`).
    - `mimeType`: định dạng audio (`audio/webm; codecs="opus"` hoặc `audio/mp4; codecs="mp4a.40.2"`).
    - `bitrate`: tốc độ bit tính bằng bps (ví dụ `160578`).
    - `expiresAtMs`: Unix epoch timestamp tính bằng mili-giây (`expire=` trên URL × 1000). Nếu URL không có `expire=`, mặc định là `Date.now() + 5 * 60 * 1000` (5 phút).

- **`lyrics.js`** *(tuỳ chọn)*:
  - Input: `{ id: string }` (mã video 11 ký tự).
  - Gọi `music.youtube.com/youtubei/v1/next` tìm tab lời bài hát (`MPLY…`), sau đó gọi `browse`; trả `{ data, type: "lrc" | "txt" }` (có timestamp khi phản hồi trả `timedLyricsData` kèm `cueRange`, ngược lại plain text `txt`), hoặc `null` nếu không có tab lời.

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Yêu cầu xác thực / đăng nhập | Video giới hạn độ tuổi người xem (18+), yêu cầu đăng nhập tài khoản. |
| `unavailable` | Video không khả dụng | Video bị xoá, video riêng tư, bị chặn bản quyền theo quốc gia/vùng lãnh thổ, ID video không hợp lệ. |
| `unsupported` | Nội dung chưa được hỗ trợ | Livestream đang phát trực tiếp, video không có luồng audio riêng biệt. |
| `invalidResponse` | Phản hồi từ YouTube bất thường | Cấu trúc trang watch hoặc Innertube player bị thay đổi, parse JSON thất bại. |
| `network` | Lỗi mạng / timeout | Kết nối bị ngắt, hết hạn deadline 15 s hoặc vượt quá 10 lần gửi HTTP. |

#### Cơ chế Cache

- Ưu tiên sử dụng `cacheStorage` nếu runtime cung cấp (`typeof cacheStorage !== "undefined"`), ngược lại fallback sang `localStorage`. Gom chung qua helper trong `common.js`.
- TTL cache cho stream: tối đa 30 phút, với biên an toàn 60 giây trước hạn `expiresAtMs`.
- Bắt lỗi quota (`QuotaExceededError`) khi ghi dữ liệu để script tiếp tục chạy mà không cache nếu bộ nhớ đầy.

### Bilibili (`bilibili`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Cung cấp khả năng tìm kiếm video âm nhạc, giải mã link shortlink `b23.tv`, mã `BV...`/`av...` và bóc tách luồng âm thanh DASH (`.m4a` AAC 64–192 kbps) trực tiếp từ Bilibili. Bắt buộc kèm header `Referer: https://www.bilibili.com/` khi stream.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở, phân trang bằng `next` (số trang):

| Tab | API | Nội dung | Kiểu | BXH | Phân trang |
|---|---|---|---|---|---|
| BXH âm nhạc | `/x/web-interface/ranking/v2?rid=3` | Top 100 nhạc | danh sách | có | không |
| Thịnh hành | `/x/web-interface/popular` | Video thịnh hành | danh sách | không | có |
| Mới đăng | `/x/web-interface/newlist?rid=3` | Video nhạc mới | danh sách | không | có |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: từ khóa tìm kiếm hoặc link video Bilibili (`https://www.bilibili.com/video/BV...`, `b23.tv/...`).
    - `next`: số trang phân trang (ví dụ `"2"`).
  - Output: `Response.success({ items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`
    - `artworkUrl`: ảnh bìa video sắc nét chuẩn `@300w_300h_1c.jpg`.

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
  - Output: `Response.success({ url, headers, mimeType, bitrate, expiresAtMs })`
    - `url`: link CDN phân phối audio DASH `.m4a` trực tiếp.
    - `headers`: bắt buộc `{ "Referer": "https://www.bilibili.com/", "User-Agent": "Hilody/1.0 (+https://github.com/hilody/hilody)" }`.
    - `mimeType`: `audio/mp4`.
    - `bitrate`: bitrate thực tế của luồng audio tốt nhất (lên tới 192000 bps).
    - `expiresAtMs`: thời hạn token CDN (mặc định 2 giờ).

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Yêu cầu tài khoản VIP Đại hội viên | Video giới hạn người xem hoặc chất lượng âm thanh cao cấp độc quyền VIP. |
| `unavailable` | Video không khả dụng | Video bị ẩn, bị xóa do bản quyền hoặc ID không tồn tại (code 62002, -404). |
| `unsupported` | Không có luồng audio | Video không có stream audio riêng rẽ hoặc livestream. |
| `network` | Bị giới hạn tần suất / chặn WAF | Bilibili phản hồi HTTP 412 hoặc rate limit HTTP 429. |
| `invalidResponse` | Phản hồi bất thường | Bilibili API trả về dữ liệu không đúng chuẩn. |

### Radio Browser (`radio-browser`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Kết nối tới danh bạ hơn 30.000 đài phát thanh Internet cộng đồng toàn cầu (`api.radio-browser.info`) với các luồng Icecast / Shoutcast phát liên tục 24/7. Hỗ trợ truyền header `Icy-MetaData: 1` cho phép player trích xuất tiêu đề bài hát thời gian thực.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở, phân trang bằng `next` (offset):

| Tab | API | Nội dung | Phân trang |
|---|---|---|---|
| Bình chọn cao | `/json/stations/search?order=votes` | Đài nhiều bình chọn | có |
| Nghe nhiều | `/json/stations/search?order=clickcount` | Đài được nghe nhiều | có |
| Việt Nam | `/json/stations/search?countrycode=VN` | Đài Việt Nam | có |
| Quốc gia | `/json/countries` | Mỗi quốc gia một card (`artist`), mở bằng `artist.js` (`/json/stations/bycountry/...`) | không |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: tên đài phát thanh, thể loại (jazz, lofi, rock, classical...), quốc gia hoặc dán trực tiếp link stream `.pls`/`.m3u`/HTTP.
    - `next`: offset phân trang (ví dụ `"20"`, `"40"`).
  - Output: `Response.success({ items: [ { id, title, artist, durationMs: 0, artworkUrl, webUrl } ], next })`
    - `durationMs`: luôn bằng `0` đại diện cho luồng vô hạn (live stream).

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
  - Output: `Response.success({ url, headers, mimeType, bitrate, expiresAtMs: 0 })`
    - `headers`: `{ "Icy-MetaData": "1", "User-Agent": "Hilody/1.0 (+https://github.com/hilody/hilody)" }`.
    - `expiresAtMs`: `0` (luồng trực tiếp không có hạn dùng token).

### ZingMP3 (`zingmp3-source`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Cung cấp khả năng tìm kiếm bài hát nhạc Việt (V-Pop) và giải mã đường link trực tiếp CDN MP3 128 kbps từ ZingMP3. Tự động sinh chữ ký bảo mật HMAC-SHA512 + SHA-256 kèm quản lý session cookie `zmp3_rqid`.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở:

| Tab | API | Nội dung | Kiểu | BXH |
|---|---|---|---|---|
| Khám phá | `/page/get/home` | Trang trộn như trước | section | không |
| #zingchart | `/page/get/chart-home` | Bảng xếp hạng thời gian thực | danh sách | có |
| Mới phát hành | `/page/get/newrelease-chart` | Bài mới ra | danh sách | không |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: tên bài hát, ca sĩ hoặc link bài hát ZingMP3 (`https://zingmp3.vn/bai-hat/.../{id}.html`).
    - `next`: số trang (ví dụ `"2"`).
  - Output: `Response.success({ items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
  - Output: `Response.success({ url, headers, mimeType: "audio/mpeg", bitrate: 128000, expiresAtMs })`
    - `url`: link CDN trực tiếp `https://a128-z3.zmdcdn.me/...` kèm token `authen=exp=...`.
    - `expiresAtMs`: trích xuất chính xác từ timestamp `exp=` trong URL ký.

- **`lyrics.js`** *(tuỳ chọn)*:
  - Input: `{ id: string }` (`encodeId`).
  - Gọi `/lyric/get/lyric`: ưu tiên file `.lrc` từ `static-zmp3.zmdcdn.me`, dự phòng `sentences` (ghép timestamp LRC) rồi `lyric` (plain text); lọc credit đầu/cuối. Track card gắn `hasLyrics: true` khi API trả `hasLyric: true`.

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Bài hát VIP độc quyền | Bài hát chỉ dành riêng cho tài khoản ZingMP3 VIP (`128: ""`, `320: "VIP"`). |
| `unavailable` | Bài hát không khả dụng | Bài hát bị gỡ bản quyền hoặc ID encodeId không tồn tại. |
| `invalidResponse` | Sai chữ ký API | ZingMP3 từ chối chữ ký điện tử (`err: -104`). |
| `network` | Giới hạn tần suất | ZingMP3 trả về HTTP 429 hoặc 503. |

### NhacCuaTui (`nhaccuatui-source`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Cung cấp khả năng tìm kiếm, duyệt bảng xếp hạng Top 100, thể loại, nghệ sĩ, playlist và trích xuất đường link stream MP3 128/320 kbps trực tiếp từ NhacCuaTui thông qua API chính thức `graph.nhaccuatui.com`.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở. Mọi tab dùng chung một phản hồi `GET /app/playlist/top-100` (API chỉ có endpoint này), cache một lần dưới `tab:top100` và chia sẻ cho mọi tab, nên mở trang chỉ tốn một request. Tên khu vực đọc từ phản hồi, không hard-code; `Khám phá` hiện mọi khu vực có từ 5 mục trở lên (khu vực "Lo-fi" chỉ có 1 mục nên không có tab riêng, nằm trong `Khám phá`):

| Tab | Khu vực Top 100 |
|---|---|
| Khám phá | mọi khu vực có ≥ 5 mục |
| Việt Nam | `Vietnam` |
| US-UK | `US-UK` |
| Châu Á | `Asia` |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string, filter?: string }`
    - `query`: từ khóa bài hát, nghệ sĩ hoặc dán link bài hát NCT (`https://www.nhaccuatui.com/bai-hat/...`).
    - `filter`: lọc theo `songs` (Bài hát), `playlists` (Danh sách phát), hoặc `artists` (Nghệ sĩ).
  - Output: `Response.success({ filters, sections, items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
  - Output: `Response.success({ url, headers, mimeType: "audio/mpeg", bitrate, expiresAtMs })`
    - `url`: link CDN stream trực tiếp từ `stream.nct.vn` hoặc `a01.nct.vn`.
    - `bitrate`: `320000` (mặc định) hoặc `128000` (theo cấu hình cài đặt plugin).
    - `expiresAtMs`: trích xuất chính xác từ tham số `e=` trong URL ký (thời hạn 7 ngày).

- **`lyrics.js`** *(tuỳ chọn)*:
  - Input: `{ id: string }` (`songKey`).
  - Gọi `/song/lyric/detail`: giải mã RC4 file `.lrc` từ `lyric.nct.vn`, dự phòng `content` (plain text); lọc credit đầu/cuối. Trả `null` nếu không có lời.

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Bài hát VIP | Bài hát độc quyền chỉ dành riêng cho tài khoản NhacCuaTui VIP (`onlyVIP: true`). |
| `unavailable` | Không tồn tại | ID bài hát không tồn tại, đường link sai hoặc bài hát đã bị gỡ bỏ bản quyền. |
| `unsupported` | Không có audio stream | Bài hát không có luồng phát trực tuyến MP3. |
| `network` | Lỗi mạng / Rate limit | Máy chủ NCT trả về HTTP 429 / 503 hoặc quá thời gian chờ mạng. |
| `invalidResponse` | Phản hồi bất thường | NCT API trả về dữ liệu JSON sai cấu trúc. |

### Kuwo Music (`kuwo-source`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Nguồn phát âm thanh Kuwo Music (酷我音乐 - MP3 128/320 kbps) cho Hilody. Hỗ trợ tìm kiếm kho nhạc Hoa (C-Pop), Anime/J-Pop, US-UK đồ sộ, khám phá bảng xếp hạng Kuwo Billboard, danh sách phát, album, trang cá nhân nghệ sĩ và trích xuất đường dẫn CDN trực tiếp thông qua Antiserver gateway.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở bằng `search.kuwo.cn/r.s`, phân trang bằng `next` (số trang `pn`):

Cả bốn tab đều là **tìm theo từ khoá** trên `search.kuwo.cn` (không phải bảng xếp hạng), nên tên tab ghi "Tìm" chứ không ghi "BXH"/"榜":

| Tab | Từ khoá | Nội dung |
|---|---|---|
| Tìm · 热歌 | `热歌` | Nhạc hot |
| Tìm · 抖音 | `抖音` | Nhạc thịnh hành Douyin |
| Tìm · 经典老歌 | `经典` | Nhạc Hoa bất hủ |
| Tìm · 动漫 | `动漫` | Anime / ACG |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: từ khóa bài hát/nghệ sĩ tiếng Trung hoặc quốc tế, hoặc dán link bài hát Kuwo (`https://www.kuwo.cn/play_detail/...`).
    - `next`: trang kết quả tìm kiếm (page number `0`, `1`, `2`...).
  - Output: `Response.success({ sections, items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
  - Output: `Response.success({ url, headers, mimeType: "audio/mpeg", bitrate, expiresAtMs })`
    - `url`: link trực tiếp từ CDN `kw-bj.kuwo.cn` hoặc `*.kwcdn.kuwo.cn`.
    - `bitrate`: `320000` (mặc định) hoặc `128000`.
    - `expiresAtMs`: trích xuất chính xác từ epoch hex token trong URL CDN Kuwo.

- **`lyrics.js`** *(tuỳ chọn)*:
  - Input: `{ id: string }` (`musicId`).
  - Gọi `kuwo.cn/openapi/v1/www/lyric/getlyric`: trả LRC đồng bộ (`type: "lrc"`), `{ instrumental: true }` cho nhạc không lời (`纯音乐`), hoặc `null`; lọc credit đầu/cuối.

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Giới hạn VIP | Bài hát có bản quyền độc quyền yêu cầu VIP của Kuwo. |
| `unavailable` | Không tồn tại | ID bài hát (RID) không tồn tại hoặc đã bị hạ xuống. |
| `unsupported` | Không có audio stream | Không tìm thấy luồng stream MP3 phù hợp. |
| `network` | Lỗi mạng / Rate limit | Máy chủ Antiserver trả về HTTP lỗi hoặc timeout. |
| `invalidResponse` | Phản hồi bất thường | Gateway antiserver trả về phản hồi không hợp lệ. |

### Internet Archive (`archive-source`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Nguồn phát âm thanh Internet Archive (`archive.org`) cho Hilody. Cho phép tìm kiếm và thưởng thức hàng triệu bản thu âm lịch sử, live concert âm thanh phòng thu (Live Music Archive), nhạc cổ điển, đĩa than 78 vòng (The Great 78 Project), podcast và sách nói cộng đồng hoàn toàn mở và miễn phí.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở qua `advancedsearch.php`, phân trang bằng `next` (số trang):

| Tab | Bộ sưu tập | Nội dung |
|---|---|---|
| Live Concert | `etree` | Live Music Archive |
| Đĩa 78 vòng | `georgeblood` | Đĩa than 78 vòng |
| Cổ điển | Mozart / Beethoven / Bach / Chopin | Nhạc cổ điển |
| Sách nói | `audio_bookspoetry` | Sách nói & thơ |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string, filter?: string }`
    - `query`: từ khóa tác phẩm, nhạc sĩ, ban nhạc hoặc liên kết `https://archive.org/details/...`.
    - `filter`: lọc theo `all` (Tất cả), `etree` (Live Concerts), `78rpm` (Đĩa than lịch sử), hoặc `audio_bookspoetry` (Sách nói).
    - `next`: trang kết quả (`"2"`, `"3"`...).
  - Output: `Response.success({ filters, sections, items: [ { id, title, artist, artworkUrl, webUrl } ], next })`

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
    - `id`: identifier bản ghi (ví dụ `gd77-05-08...`) hoặc dạng kép `identifier:filename.mp3`.
  - Output: `Response.success({ url, headers, mimeType, bitrate, expiresAtMs: null })`
    - `url`: link download CDN mở trực tiếp `https://archive.org/download/{identifier}/{filename}` hỗ trợ tua nhanh byte-range và không bao giờ hết hạn (`expiresAtMs: null`).
    - `mimeType`: `audio/mpeg` (MP3) hoặc `audio/flac` (FLAC Lossless).
    - `bitrate`: `192000` (VBR MP3) hoặc `1411000` (FLAC).

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `unavailable` | Bản ghi không tồn tại | Identifier sai hoặc item bị xóa trên Internet Archive. |
| `unsupported` | Không có audio stream | Bản ghi chỉ chứa tài liệu văn bản hoặc định dạng video không tương thích. |
| `network` | Quá tải / Giới hạn tần suất | Internet Archive trả về HTTP 429 hoặc lỗi kết nối CDN. |
| `invalidResponse` | Phản hồi bất thường | Metadata API trả về JSON sai cấu trúc. |

### Jamendo Music (`jamendo`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Nguồn phát âm thanh Jamendo Music (`api.jamendo.com` - MP3 320 kbps / Creative Commons) cho Hilody. Khám phá kho nhạc mở độc lập lớn nhất thế giới với hơn 600.000 bài hát chất lượng cao từ các nghệ sĩ độc lập toàn cầu. Hỗ trợ đầy đủ tìm kiếm theo tên, tag âm nhạc, duyệt album, nghệ sĩ, playlist và nghe nhạc 100% hợp pháp không lo chặn WAF/IP.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở:

| Tab | API | Nội dung | Kiểu | BXH | Phân trang |
|---|---|---|---|---|---|
| Khám phá | `tracks/` (weekly hot, acoustic, chillout) | Trang trộn như trước | section | không | không |
| Thịnh hành | `tracks/?order=popularity_week` | Bài thịnh hành tuần | danh sách | có | có |
| Mới phát hành | `tracks/?order=releasedate_desc` | Bài mới ra | danh sách | không | có |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string, filter?: string }`
    - `query`: tên bài hát, nghệ sĩ hoặc dán link `https://www.jamendo.com/track/...`.
    - `filter`: lọc theo các tag thể loại (`rock`, `pop`, `electronic`, `jazz`, `acoustic`).
    - `next`: offset bài hát (`"20"`, `"40"`...).
  - Output: `Response.success({ filters, sections, items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
  - Output: `Response.success({ url, headers, mimeType: "audio/mpeg", bitrate, expiresAtMs })`
    - `url`: link phát trực tuyến trực tiếp từ kho lưu trữ đám mây `prod-1.storage.jamendo.com`.
    - `bitrate`: `320000` (chuẩn `mp32` chất lượng cao mặc định) hoặc `128000` (`mp31` theo cấu hình).
    - `expiresAtMs`: thời hạn token CDN Jamendo (~6 giờ).

- **`lyrics.js`** *(tuỳ chọn)*:
  - Input: `{ id: string }`.
  - Gọi `tracks/?id=<id>&include=lyrics+musicinfo`: trả `{ data, type: "txt" }` khi có lời, `{ instrumental: true }` khi `musicinfo.vocalinstrumental === "instrumental"`, hoặc `null`.

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `unavailable` | Bài hát không tồn tại | ID bài hát không tồn tại trên hệ thống Jamendo hoặc nghệ sĩ đã gỡ bài. |
| `unsupported` | Không có audio stream | Bài hát không có luồng phát trực tuyến công khai. |
| `network` | Vượt giới hạn tần suất | API Jamendo trả về mã lỗi 429 hoặc cảnh báo giới hạn tần suất. |
| `invalidResponse` | Phản hồi bất thường | API trả về JSON sai cấu trúc. |

### Bandcamp (`bandcamp-source`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Nguồn phát âm thanh Bandcamp (`bandcamp.com` - MP3 128 kbps) cho Hilody. Bóc tách và phát trực tuyến hàng triệu album và track nhạc Indie, Synthwave, Lofi, Game OST và Doujin Music từ các nghệ sĩ độc lập trên toàn thế giới thông qua dữ liệu nhúng `data-tralbum` và CDN `t4.bcbits.com`.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở qua `bandcamp.com/api/fuzzysearch/2/app_autocomplete` (chỉ lấy album và track):

| Tab | Từ khoá |
|---|---|
| Lofi & Chill | `lofi` |
| Synthwave | `synthwave` |
| Game OST | `game soundtrack` |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string, filter?: string }`
    - `query`: từ khóa bài hát, album, nghệ sĩ hoặc dán trực tiếp liên kết `https://*.bandcamp.com/...`.
    - `filter`: lọc theo `all` (Tất cả), `track` (Bài hát), `album` (Album), hoặc `artist` (Nghệ sĩ / Nhãn đĩa).
    - `next`: offset kết quả (`"20"`, `"40"`...).
  - Output: `Response.success({ filters, sections, items: [ { id, title, artist, artworkUrl, webUrl } ], next })`

- **Card id Bandcamp** (dùng ở mọi script trả card, không phải URL): URL trang bỏ scheme, ví dụ `artist.bandcamp.com/album/slug`; track trong album thêm `#<trackId>`. App từ chối id trông như URL (`://`), nên id URL đầy đủ làm mọi card bị bỏ (lỗi cũ ở tab và search). Các script giải mã id về URL đầy đủ để gọi mạng.

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
    - `id`: id card (xem trên), ví dụ `artist.bandcamp.com/track/song-1` hoặc `artist.bandcamp.com/album/slug#123`.
  - Output: `Response.success({ url, headers, mimeType: "audio/mpeg", bitrate, expiresAtMs })`
    - `url`: link trực tiếp từ CDN phát nhạc `https://t4.bcbits.com/stream/...` kèm token xác thực.
    - `headers`: tự động kèm `Referer` trang web nghệ sĩ để bảo đảm quyền phát.
    - `bitrate`: `128000` (MP3 128 kbps).
    - `expiresAtMs`: trích xuất chính xác từ timestamp `ts=` / `token=` trong đường dẫn stream.

- **`lyrics.js`** *(tuỳ chọn)*:
  - Input: `{ id: string }` (id card dạng `artist.bandcamp.com/track/slug` hoặc `artist.bandcamp.com/album/slug#trackId`).
  - Trích xuất lời plain text (`type: "txt"`) từ `data-tralbum` (`current.lyrics`) hoặc JSON-LD (`recordingOf.lyrics.text`), dự phòng tải trang track khi `has_lyrics: true`; trả `null` nếu không có lời. Track card trong `album.js` gắn `hasLyrics: true` khi `has_lyrics: true`.

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `unavailable` | Trang không tồn tại | Link Bandcamp bị sai hoặc trang đã bị xóa. |
| `unsupported` | Bài hát khóa trả phí | Album/Track chưa bật tính năng nghe thử miễn phí (yêu cầu mua sản phẩm để mở khóa). |
| `network` | Lỗi mạng / Quá tải | Máy chủ Bandcamp trả về HTTP lỗi hoặc timeout. |
| `invalidResponse` | Sai cấu trúc | Trang web thay đổi cấu trúc dữ liệu nhúng `data-tralbum`. |

### NicoNico Douga (`niconico-source`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Nguồn phát âm thanh NicoNico Douga (ニコニコ動画 - AAC 192 kbps HLS) cho Hilody. Khám phá kho dữ liệu âm nhạc Vocaloid, Utaite (Cover), Touhou Project và Doujin music đồ sộ thông qua Snapshot Search API v2 và giao thức truyền tải đa phương tiện Dwango Domand Delivery.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở qua Snapshot Search API v2, sắp theo lượt xem, phân trang bằng `next` (offset):

| Tab | Bộ lọc | Nội dung | BXH |
|---|---|---|---|
| VOCALOID | `tags=VOCALOID` | Bảng xếp hạng VOCALOID | có |
| Hát lại | `tags=歌ってみた` | Utaite / cover | có |
| Touhou | `tags=東方` | Touhou & doujin | có |
| Âm nhạc | `categoryTags=音楽` | Nhạc nói chung | có |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string, filter?: string }`
    - `query`: từ khóa bài hát, Producer, nhân vật (初音ミク, Miku, ZUN, DECO*27...) hoặc mã video `sm...`.
    - `filter`: lọc theo `all` (Tất cả), `vocaloid` (VOCALOID), `utaite` (Utaite / 歌ってみた), `touhou` (Touhou / 東方), hoặc `music` (Âm nhạc chung).
    - `next`: offset kết quả (`"20"`, `"40"`...).
  - Output: `Response.success({ filters, sections, items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
    - `id`: mã video (ví dụ `sm22791352`) hoặc đường link watch `https://www.nicovideo.jp/watch/...`.
  - Output: `Response.success({ url, headers, mimeType: "application/x-mpegURL", bitrate, expiresAtMs })`
    - `url`: đường dẫn Master HLS `.m3u8` trực tiếp từ cluster phân phối `https://delivery.domand.nicovideo.jp/...` kèm chữ ký xác thực phiên `session`, `Policy`, `Signature` và `Key-Pair-Id`.
    - `headers`: kèm `Origin: https://www.nicovideo.jp` và `Referer: https://www.nicovideo.jp/watch/...`.
    - `bitrate`: `192000` (AAC 192 kbps mặc định) hoặc `64000` (AAC 64 kbps).
    - `expiresAtMs`: thời hạn phiên phát HLS được trả về từ máy chủ Domand (thời hạn 24 giờ).

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Khóa vùng / VIP | Video chỉ dành riêng cho tài khoản NicoNico Premium hoặc bị giới hạn IP nội địa Nhật Bản. |
| `unavailable` | Video không tồn tại | Video bị tác giả xóa hoặc đã chuyển sang chế độ riêng tư. |
| `unsupported` | Không có audio stream | Video không hỗ trợ cấu hình âm thanh Domand. |
| `network` | Lỗi mạng / Quá tải | Cụm máy chủ Dwango hoặc mạng CDN trả về HTTP lỗi. |
| `invalidResponse` | Phản hồi bất thường | JSON API watch hoặc access-rights/hls sai cấu trúc. |

### Subsonic / Navidrome (`subsonic`)

> **Lưu ý:** Đây là plugin loại `streaming` (nguồn phát âm thanh). Ứng dụng Hilody hiện tại chưa hỗ trợ loại plugin này (đang trong giai đoạn spike / phát triển nền tảng).

Nguồn phát âm thanh chuẩn Subsonic REST API (tương thích Navidrome, Airsonic, Subsonic, Gonic). Hỗ trợ xác thực token salt MD5, tìm kiếm thư viện cá nhân và stream trực tiếp / transcode đa định dạng với byte-range requests cho gapless playback mượt mà. Mặc định kết nối sẵn máy chủ demo `https://demo.navidrome.org`.

#### Trang nguồn (tabs)

`home.js` trả về danh sách tab (không gọi mạng); mỗi tab do `tab.js` tải khi mở bằng `getAlbumList2.view`:

| Tab | `type` | Nội dung |
|---|---|---|
| Mới thêm | `recent` | Album thêm gần đây |
| Nghe nhiều | `frequent` | Album nghe nhiều nhất |
| Yêu thích | `starred` | Album đã đánh dấu |

#### Contract

- **`search.js`**:
  - Input: `{ query: string, next?: string }`
    - `query`: từ khóa bài hát/nghệ sĩ trong thư viện, hoặc link/id bài hát Subsonic.
    - `next`: offset bài hát (ví dụ `"20"`, `"40"`).
  - Output: `Response.success({ items: [ { id, title, artist, durationMs, artworkUrl, webUrl } ], next })`
    - `artworkUrl`: URL ảnh bìa kích thước 300px gọi qua `/rest/getCoverArt.view`.

- **`stream.js`**:
  - Input: `{ id: string, fresh?: boolean }`
  - Output: `Response.success({ url, headers, mimeType, bitrate, expiresAtMs })`
    - `url`: link stream `/rest/stream.view` kèm thông số xác thực token salt.
    - `bitrate`: tự động bám theo `maxBitRate` (kbps) trong cài đặt cấu hình plugin khi cần transcode tiết kiệm dữ liệu.

- **`lyrics.js`** *(tuỳ chọn)*:
  - Input: `{ id: string }`.
  - Gọi OpenSubsonic `getLyricsBySongId.view` (dòng có `synced: true` → LRC, ngược lại plain `txt`), dự phòng `getSong.view` + `getLyrics.view?artist&title` (plain `txt`); máy chủ không có extension hoặc không có lời → `null`.

#### Bảng ánh xạ Error Kind (`Response.error`)

| Error Kind | Ý nghĩa | Ví dụ nguyên nhân |
|---|---|---|
| `auth` | Sai thông tin xác thực | Sai tên đăng nhập hoặc mật khẩu Subsonic (code 40/50/60). |
| `unavailable` | Không tìm thấy bài hát | Bài hát không tồn tại trên server (code 70). |
| `unsupported` | Tham số không hỗ trợ | Phiên bản Subsonic không tương thích (code 10/20). |
| `network` | Lỗi kết nối | Địa chỉ máy chủ sai hoặc không truy cập được mạng nội bộ. |

### Genius: not shipped

There is no Genius plugin on purpose. The Genius Terms of Service (Last Updated January 13, 2026, https://genius.com/static/terms) say: "In connection with your use of the Service you shall not engage in or use any data mining, robots, scraping or similar data gathering or extraction methods" and "you agree not to modify, copy, frame, scrape, ... the Service or the Genius Content". The official Genius API returns no lyrics, so a plugin would have to scrape the lyric pages, which the terms forbid.

## Legal note

The plugins here use unofficial APIs. They are not affiliated with, endorsed by or sponsored by NetEase or any other service. Use them at your own responsibility and check the terms of each service. An unofficial API can change or disappear without notice, so a plugin can break when the service changes.

## Tests

Offline tests with Node (host globals stubbed in `tools/translate_harness.js`):

```bash
node tools/check_gemini_translate.js
node tools/check_deepl_translate.js
node tools/check_google_translate.js
node tools/check_immersive_translate.js
node tools/check_edge_translate.js
node tools/check_baidu_translate.js
node tools/check_papago_translate.js
node tools/check_chatgpt_translate.js
node tools/check_claude_translate.js
node tools/check_deepseek_translate.js
node tools/check_qwen_translate.js
node tools/check_grok_translate.js
node tools/check_openai_compatible_translate.js
node tools/chat_harness.js --self-test
node tools/check_openai_compatible_chat.js
node tools/check_gemini_chat.js
node tools/check_lrclib_lyrics.js
node tools/check_megalobiz_lyrics.js
node tools/check_vocaloidlyrics_lyrics.js
node tools/check_animesonglyrics_lyrics.js
node tools/check_kuwo_lyrics.js
node tools/check_hopamchuan_lyrics.js
node tools/check_youtube_source.js
node tools/check_audius_source.js
node tools/check_soundcloud_source.js
node tools/check_bilibili_source.js
node tools/check_radio_browser_source.js
node tools/check_zingmp3_source.js
node tools/check_subsonic_source.js
python3 -I tools/check_seekbar.py
GEMINI_API_KEY=... node tools/run_gemini_translate_live.js [to] [model] [style]   # live, optional
```

## Build

```bash
python3 tools/build.py
```

Zips every `src/<type>/<slug>/` into `dist/<slug>/plugin.zip` and rewrites `plugins.json`
(the catalog). Catalog paths are relative, so the same catalog works from GitHub and
from a local server.

### Languages

`metadata.languages` (optional) lists the languages a plugin serves, as ISO 639 codes
(639-1 preferred: `"vi"`, `"zh"`, `"ja"`, `"ko"`) or `"*"` for global. `tools/build.py` copies it
into each `plugins.json` entry. Hilody's plugin store uses it for the Language filter; a missing
field means global. For translate plugins it describes the lyrics languages, not the
`translate.languages` target list.

## Use

- **Install one plugin locally**: Hilody → Settings → Lyrics → Lyrics sources → Plugin store → ⋮ → Install from file… → pick `dist/<slug>/plugin.zip`.
- **Repository (remote)**: add `https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins.json`.
- **Repository (local)**: `python3 -m http.server 8765` in this folder, then add `http://localhost:8765/plugins.json`.

When you change a plugin, bump `metadata.version` in its `plugin.json` and rebuild.
