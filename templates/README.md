<p align="right">
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

# Hilody Plugin Templates

Starter templates and reference guide for building plugins for [Hilody](https://github.com/hilody/hilody).

## 1. Plugin Package Layout

Each plugin lives in `src/<type>/<slug>/` (matching `metadata.type`) and is packaged into `dist/<slug>/plugin.zip`:

```text
plugin.zip
├── plugin.json    # (Required) Manifest: metadata, scripts/seekbar/chat, config
├── icon.png       # (Optional) ≤ 256×256 px, ≤ 64 KB
└── src/           # JavaScript scripts (or assets/ for seekbar plugins — no JS allowed)
```

Helper files (such as `common.js`) live inside `src/` and are imported with `load("common.js")`.

## 2. Plugin Types (`metadata.type`)

| Type | Required Scripts / Blocks | Purpose | Template |
| :--- | :--- | :--- | :--- |
| `lyrics` | `script.search`, `script.lyrics` | Search and fetch synced (LRC) or plain-text lyrics | [`lyrics/`](./lyrics/) |
| `streaming` | `script.search`, `script.stream` *(optional: `home`, `tab`, `genre`, `album`, `playlist`, `artist`, `related`, `autocomplete`, `resolve`, `lyrics`)* | Audio streaming sources, discovery feeds, and URL resolution | [`streaming/`](./streaming/) |
| `translate` | `script.translate`, `translate` block | Line-by-line lyrics translation via translation APIs | [`translate/`](./translate/) |
| `ai-translate` | `script.translate`, `translate` block, `config.{model,style,customInstruction}` | LLM-powered lyrics translation with in-app AI tuning and per-song instructions | [`ai-translate/`](./ai-translate/) |
| `ai-chat` | `script.chat`, `chat` block, `config.model` | Streaming AI assistant with tool calling (one model round per run) | [`ai-chat/`](./ai-chat/) |
| `seekbar` | `seekbar` block *(declarative JSON + `assets/` PNG/WebP/Lottie only; no JS)* | Custom seekbar tracks, sprite/Lottie thumbs, and particle emitters (72 dp band) | [`seekbar/`](./seekbar/) |

### Key Notes by Type

- **`ai-translate`**: Must declare `model` (single `select`, optionally `"custom": true`), `style` (single `select`), and `customInstruction` (`input` with `format: "text"`). At runtime, Hilody merges general and per-song custom instructions into `customInstruction`.
- **`ai-chat`**: Runs in streaming mode with `emit({ t: "text", d })` and `fetch(url, { stream: true })`. `localStorage` is not persisted across runs. Errors must return only `ai:<code>` (never leak API keys or raw provider text).
- **`streaming`**: Track cards must include `artist` (never duplicate it in `subtitle`). `stream.js` returns `{ url, mimeType, bitrate?, expiresAtMs?, headers? }`.
- **`seekbar`**: Purely declarative — any `src/*.js` file is rejected. Draw image assets at 3× dp size and validate with `python3 -I tools/check_seekbar.py`.

## 3. QuickJS Host Globals

Scripts run inside an isolated QuickJS sandbox with the following globals:

| Global API | Description |
| :--- | :--- |
| `fetch(url, options?)` | HTTP requests restricted to domains declared in `metadata.hosts`.<br>Options: `method`, `headers`, `queries`, `body`, `timeout` (ms), and `stream: true` (`ai-chat` only).<br>Response: `status`, `ok`, `text()`, `json()`, `header(name)` (streaming mode: `readLine()`, `read()`, `text()`, `close()`). |
| `Response.success(data)` | Return a successful result to Hilody. |
| `Response.error(msg, opts?)` | Return a structured error.<br>`opts.kind`: `"server"`, `"network"`, `"rateLimited"`, `"quota"`, `"auth"`, `"invalidResponse"`, `"unavailable"`, `"unsupported"`.<br>`opts.retryAfterSec`: Optional backoff seconds for `"rateLimited"`. |
| `emit(value)` | *(`ai-chat` streaming runs only)* Send a streaming event (e.g. `{ t: "text", d: "..." }`) immediately to the app. |
| `localConfig.getItem(key)` | Read user-configured values from `plugin.json` `config` with native types (`string`, `number`, `boolean`, `Array`, `Object`, or `null`). |
| `localStorage` | Persistent key-value storage between runs (64 KiB UTF-8 quota; disabled for `ai-chat` and `autocomplete`). Methods: `getItem`, `setItem`, `removeItem`, `clear`. |
| `Html.parse(htmlText)` | Parse HTML and query with CSS selectors (`select`, `selectFirst`, `text`, `attr`, `html`). |
| `load("file.js")` | Load another script from `src/` into the global scope (`load("crypto.js")` loads bundled CryptoJS 4.2.0). |
| `sleep(ms)` | Pause execution for `ms` milliseconds (counts toward script timeout). |
| `console.log(...)` | Write diagnostic logs. Never log API keys, cookies, or full lyrics. |

## 4. Config Schema Reference (`plugin.json`)

The `config` object supports up to 20 fields. Every field requires `title` (1–80 chars) and `mode`, and accepts optional `subtitle` (≤ 300 chars), `required` (boolean), and `default`.

Hilody supports **5 config modes**:

| Mode | Format | Extra Properties | `default` Type | `localConfig.getItem(key)` |
| :--- | :--- | :--- | :--- | :--- |
| `input` | `text` *(default)* | `placeholder`, `minLength`, `maxLength` | `string` | `string \| null` |
| `input` | `multiline` | `rows` (1–10, default 3), `minLength`, `maxLength` | `string` | `string \| null` |
| `input` | `number` | `min`, `max`, `step` (float) | finite number | `number \| null` |
| `input` | `integer` | `min`, `max`, `step` (integer) | integer | `number \| null` |
| `input` | `url` | `placeholder` | `https://...` string | `string \| null` |
| `select` | `single` *(default)* | `options: [{ value, title, subtitle? }]`, `custom` (boolean) | `string` | `string \| null` |
| `select` | `multiple` | `options`, `minItems`, `maxItems` | `string[]` | `string[] \| null` |
| `toggle` | *(none)* | *(none)* | `boolean` | `boolean \| null` |
| `list` | `text` / `number` / `integer` / `url` | `placeholder`, `minItems`, `maxItems` (≤ 50) | `Array` | `Array \| null` |
| `map` | `text` *(or omitted)* | `maxItems` (≤ 50) | `Object` | `Object \| null` |

> **Notes**:
> - Store API keys/tokens with `mode: "input", format: "text"` (single key) or `mode: "list", format: "text"` (rotatable key list). Do not use `format: "secret"` or `mode: "textarea"`.
> - Setting `"custom": true` on a single-choice `select` field allows users to add their own values (such as custom AI model IDs).

## 5. Full API Specification

For detailed runtime limits, streaming/browse card schemas, and chat error codes, see [`docs/plugin-host-api.md`](https://github.com/hilody/hilody/blob/main/docs/plugin-host-api.md) in the main Hilody repository.
