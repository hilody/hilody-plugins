<!-- Copied by tools/sync_host_api.js from docs/plugin-host-api.md of the app. Do not edit. -->

# Plugin host API

Public contract for plugin authors: manifest, QuickJS environment, limits, host
globals, and [script names](#script-names). For declarative seek bar skins (`skin.json`), see
[skins.md](https://github.com/hilody/hilody/blob/dev/docs/skins.md).
See [plugin-runtime.md](https://github.com/hilody/hilody/blob/dev/docs/plugin-runtime.md) for Rust/FFI internals and
[plugins.md](https://github.com/hilody/hilody/blob/dev/docs/plugins.md) for package validation, install, network, and runner.

Every script call runs in a fresh QuickJS engine; globals do not survive
between calls.

## Script contract

Entry and `load()` files run as classic global scripts in one sloppy-mode
scope; there is no module system (`import`, `export`, `import()`, `require`).
All host calls are synchronous; promises can settle synchronously, but promise
reactions (`.then`/`.catch`/`.finally`) never run because nothing drives the
microtask queue.

After evaluating the entry script, the host calls global `execute(input)` once
with the parsed JSON input. `execute` must return a value created by the frozen,
non-writable `Response` global:

| Call | Outcome |
|---|---|
| `Response.success(data)` | Success; `JSON.stringify(data)` (`null` for `undefined`) |
| `Response.error(message, {kind, retryAfterSec})` | Script error; `message` cut at 1000 chars; finite `retryAfterSec >= 0` floored, capped at `2^32 - 1` |

`kind` is one of ten values (other/omitted -> `server`). `restricted` and `live`
are new: an app without them reads them as `server`.

| `kind` | Meaning |
|---|---|
| `rateLimited` | Slow down (pauses install 1-900 s, default 60 s, when enabled for consumer) |
| `invalidResponse` | Upstream answer did not match expected shape |
| `server` | Service failure or unspecified error |
| `auth` | API key, token, or login of the whole source refused; the source is stopped |
| `quota` | Account quota or plan limit exhausted |
| `unavailable` | The item, album or link is gone or does not exist |
| `restricted` | It is there, but needs a paid plan, an age check, another region or a permission of the item; only this item fails |
| `live` | A live broadcast; only this item fails |
| `network` | Script-observed network failure (maps to server in lyrics/translation unless backed by a network fetch failure) |
| `unsupported` | Content the plugin cannot serve |

Unbranded returns (Promise, `undefined`, forged object) fail with
`invalidResponse` (`execute must return Response.success or Response.error`);
missing `execute` gets its own contract message; uncaught exceptions retain
their own messages (all end as `invalidResponse`).

### `load(name)`

`load('util.js')` evaluates another `src/` file in the same global scope once
per call (entry counts as loaded). `name` must match `^[A-Za-z0-9_.-]+\.js$`
and exist in `src/`, else throws a catchable `Error`.

`load('crypto.js')` loads bundled CryptoJS 4.2.0 (`CryptoJS`: AES ECB/CBC
PKCS7, MD5, SHA1/256/512, HMAC, `enc.Base64`/`Hex`/`Utf8`); a package file
named `crypto.js` is ignored. Without a CSPRNG, passphrase-based `AES.encrypt`
throws; pass explicit key and IV bytes.

## Limits

Pinned in `rust/crates/hilody_plugin_runtime/src/limits.rs`:

| Limit | Value | When hit |
|---|---|---|
| JS heap / stack | 32 MiB (`MEMORY_LIMIT_BYTES`) / 1 MiB (`SCRIPT_STACK_BYTES`) | Run ends `Memory` / `Stack` |
| Wall time (normal) | 15 s default (`DEFAULT_WALL_TIME`), max 90 s (`MAX_WALL_TIME`), from worker start | Run ends `Timeout` |
| Output JSON | 2 MiB (`MAX_OUTPUT_BYTES`) | Run ends `OutputTooLarge` |
| Error message / stack | 1000 chars / 16 KiB | Truncated |
| `fetch` body / sends | 1 MiB (`MAX_FETCH_REQUEST_BODY_BYTES`) / 10 sends incl. retries (`MAX_FETCH_SENDS`) | `InvalidRequestError` / `TooManyRequestsError` |
| `fetch` `headers`, `queries` (each) | 256 pairs (`MAX_FETCH_PAIRS`) / 256 KiB keys plus values, UTF-8 before encoding (`MAX_FETCH_PAIRS_BYTES`) | `InvalidRequestError` |
| Shared Rust byte budget | 16 MiB (`RUST_BYTE_BUDGET`): unread `fetch` bodies, parsed `Html`, stream buffers, temp HTML serialisation | Throws `RangeError`; run ends `Memory` |
| `Html.parse` input | 4 MiB UTF-8 (`MAX_HTML_INPUT_BYTES`) | Throws `RangeError` |
| `localStorage` | 64 KiB keys + values UTF-8 (`STORAGE_QUOTA_BYTES`) | Throws `QuotaExceededError` |
| `cacheStorage` | 1 MiB keys + values UTF-8 and 4096 entries per space (`CACHE_QUOTA_BYTES`, `CACHE_MAX_ENTRIES`), 16 MiB for all spaces (`CACHE_TOTAL_BYTES`) | Drops the oldest writes, then the least recently used spaces; only one entry over 1 MiB throws `QuotaExceededError` |
| Console output | 500 chars/line, 50 lines/call | Cut; > 50 calls -> line 50 is `… N lines dropped` |

Timeouts and cancels raise an uncatchable interrupt (`try { while (true) {} } catch (e) {}` stops; ~100 ms cancel latency, 50 ms poll).

## Host API

`Response` is the only non-writable global (`load` and others are ordinary
writable properties). Strings crossing the native boundary must be well-formed
Unicode (no lone UTF-16 surrogates), else `TypeError` (console repairs lone
surrogates; pure-JS `res.header(name)` uses JS strings).

### `fetch(url, options?)`

Synchronous HTTP call. `options`:

- `method`: `'GET'` (default) or `'POST'`, case-insensitive (else `TypeError`). Non-empty `'GET'` body fails with `InvalidRequestError`; use `'POST'` for bodies.
- `headers`: plain object, values string-coerced (`null`/`undefined` skipped). Over 256 properties or 256 KiB throws `InvalidRequestError` before host. RFC 9110 token names and printable ASCII or tab values are checked **before** forbidden headers drop (else `InvalidRequestError`). Case duplicates keep last value. `User-Agent` allowed; `Accept-Encoding`, `Host`, `Connection`, `Content-Length`, `Transfer-Encoding`, `TE`, `Upgrade`, `Keep-Alive`, `Trailer`, `Expect`, and `Proxy-*` silently drop.
- `body`: string (UTF-8) or object (JSON-encoded with `content-type: application/json` if unset). > 1 MiB throws `InvalidRequestError` before host.
- `queries`: plain object, values string-coerced (`null`/`undefined` skipped), percent-encoded onto `url`. Same limits as `headers`, counted on their own.
- `timeout`: finite number `>= 1` ms (truncated to int ms), clamped to remaining wall time (other values ignored).

**Observable host rules.**

- A script may `fetch` any host and port over `http` or `https`: public names,
  IP literals, `localhost` and devices on the home network. No host list and no
  consent limits it. User info in the URL and other schemes fail
  `BlockedHostError`.
- Plain `http` connects only to a local address (loopback, private, link-local,
  CGNAT, unique-local), judged on what the name resolves to; a public address
  needs `https`, else `BlockedHostError` and nothing is sent. With both kinds
  of address, only the local ones are dialed. Known limit: a fake-ip DNS proxy
  (Clash TUN, `198.18.x`) makes a home name such as `nas.lan` count as public,
  and so does a home name with only a global IPv6 address: use `https` or the
  local IP.
- `https` certificates are checked against the name in the URL.
- Redirects are never followed automatically: 3xx returns to the script, which
  may `fetch` `location` as a new checked request. Responses > 4 MiB throw
  `InvalidResponseError`.
- HTTP error statuses (404, 429, 503) return normally; the host never retries or
  auto-pauses on 429/503. Only `Response.error(..., {kind: 'rateLimited'})`
  (when pausing is enabled for that consumer) pauses the install (1-900 s,
  default 60 s); a caught host `RateLimitedError` alone does not. HTTP 429/503
  records a separate rate-limit signal prioritized if the script returns
  `Response.success(...)` with an empty or rejected answer. Exception:
  [`info.search`](#song-information-scripts), where results or `[]` outrank that signal.
- Same-plugin requests space >= 100 ms apart; spacing wait counts against
  request timeout and call wall time, and only a positive wait leaving `< 1 s`
  triggers early `NetworkError`. Per-request timeout gets remaining wall time
  (<= 90 s in streaming runs), 10 s connect timeout, no shorter total cap.
  Unsent failures (spacing wait, no time left, DNS failure) still consume 1 of
  the 10 sends.

On success returns frozen `{status, ok (200-299), url, headers, header(name), text(charset?), json(), base64()}`:
lower-cased header names (repeated values joined `, `); case-insensitive
`header(name)` (`null` if absent); no cookie jar (read `set-cookie`, store in
`localStorage`, send `Cookie` explicitly); `text(charset?)` uses `encoding_rs`
label (unknown -> `RangeError`), else `content-type` charset, else UTF-8
(invalid -> U+FFFD); `json()` parses `text()`; body cached once (mixing
`base64()` and `text()`/`json()` throws `Error`).

Failed calls throw a named `Error` (fixed message, never containing URL,
headers, body, or `localConfig`): `NetworkError` (connection/TLS/timeout),
`BlockedHostError` (user info, another scheme, or `http` to a public address),
`NotConsentedError` (see [Signed-in requests](#signed-in-requests)), `AbortError` (cancelled; ends `Cancelled` even if caught),
`InvalidRequestError` (rejected request / GET body / bad header / body > 1 MiB / headers or queries over their limit),
`InvalidResponseError` (e.g. body > 4 MiB), `RateLimitedError` (optional
`retryAfterSec`), `TooManyRequestsError` (10-send cap exhausted; nothing sent).

#### Signed-in requests

A plugin with `metadata.webPage` gets the switch "Use the signed-in account" on
its page (Android and iOS, off by default; not a plugin that uses AI, which never gets
the session). Signing in happens on the site, in "Open in app".
No manifest field is involved.

- `localConfig.getItem('webSession') === true` when the user allowed it for this
  run; otherwise `null` (also on Linux). Every script the user
  runs (their playback and automatic lookups included) can be allowed: never a
  run the AI makes, and never a plugin that uses AI. A setting
  of the plugin with that key never reaches the script.
- Ask for the session only on a request that really needs it, and never keep
  private content in `localStorage` or a cache: a later run the AI makes has no
  session but reads them back.
- Add the header `X-Hilody-Session: 1` to one `fetch` to send the site's
  cookies with it. The header itself is never sent. A cookie no HTTP header can
  carry (non-ASCII, control characters) is left out. The user may switch the
  permission off during a run: the next such `fetch` throws `NotConsentedError`.
- Only a one-shot `GET` over `https`, port 443, to exactly the host of
  `webPage`; anything else (streamed bodies included) throws
  `InvalidRequestError`, and a run that is not allowed gets `NotConsentedError`.
- Of the script's headers only `user-agent`, `accept` and `accept-language` are
  kept. The script cannot read the cookies, and `set-cookie` is removed from the
  answer.
- Not signed in: the request goes without cookies. The plugin recognises the
  signed-out answer and returns `Response.error(…, {kind: 'auth'})`.

**Sticky failure and faults.** First failing `fetch` is recorded even if caught
(invalid options throwing `TypeError` fail before recording). A bare script
`kind: 'network'` maps to server error unless backed by a network fetch failure;
a blocked fetch behind `network`/`server`/`invalidResponse` can yield
blocked-host instead. On `Response.success(...)`, an HTTP 429/503 signal takes
priority over a sticky fetch failure when a consumer inspects an empty or
rejected result (see per-kind rules below). Exceeding the shared 16 MiB budget
throws `RangeError` and ends `Memory` even if caught.

### `sleep(ms)`

Blocks the script thread for `ms` ms (converted via JS `Number(ms)`, so numeric
strings work; non-finite or `<= 0` -> `0`). Counts toward wall time and stops on
cancel.

### `localConfig.getItem(key)`

A saved value takes precedence over the manifest default; missing or invalid
effective values return `null` (an invalid saved value does not fall back to the
default). Returns the typed JSON value, read-only, as a fresh copy per call.
`webSession` is the app's key: see
[Signed-in requests](#signed-in-requests).
Never include secrets or input in logs, errors, or URL paths; the app masks
selected values on a best-effort basis only (selects/toggles excluded, short
strings survive, hidden-input masking starts at 4 UTF-16 units).

### `localStorage`

Per-install string KV store (`getItem`, `setItem` string-coerced, `removeItem`,
`clear`), 64 KiB UTF-8 quota (over quota throws `QuotaExceededError` unchanged).
Persists only on `Ok`/`ScriptError` when enabled (`chat.reply` and `music.suggest`
never read or persist storage). Overlapping runs: last writer wins.

### `cacheStorage`

A string cache with the four methods of `localStorage`, held in RAM. It lasts
until the app closes at the latest and **any entry may be gone at any time**.
A package of the old form (`metadata.type`) does not get it: there
`typeof cacheStorage` is `'undefined'`.

- A write is kept even when the run then times out or is cancelled. Runs that
  overlap share the space key by key, so neither replaces the other's map.
- The space changes with a reinstall, an update, a data wipe, a changed
  setting, a withdrawn web sign-in and cookies saved by hand. A run with a web
  session has a space of its own. A run that keeps no storage (chat, suggestions, song information) gets one
  that ends with it.
- Do not cache an account's private content: signing out or switching account
  on the web page itself is invisible to the app.
- Sign-in and session tokens belong in `localStorage`: the log redaction does
  not read `cacheStorage`.

### `console` and `Log`

`console.log/info/warn/error/debug` and `Log.log` join arguments with a space
(`JSON.stringify` plain objects, `String(error)` for `Error`). Cut at 500
chars/line, 50 lines/call (exactly 50 keep all 50; > 50 sets line 50 to
`… N lines dropped`). Never include secrets, credentials, or user input in
logs, errors, or URL paths (redaction is best-effort only).

### `Html.parse(text)`

HTML5 browser parsing (fragments wrap in `<html><head></head><body>`), returns
`<html>` `Element`. `Element`/`Elements` cannot be constructed with `new`.

- `Element`: `select(css)` (matching descendants in doc order, excl. self),
  `selectFirst(css)` (`Element | null`), `text()`, `html()`/`outerHtml()` (> 4
  MiB throws `RangeError` and ends `Memory`), `attr(name)` (exact then lower,
  local names only e.g. `href` for `xlink:href`, else `""`), `tagName()`
  (lower-case HTML, camelCase SVG e.g. `foreignObject`).
- `Elements`: `size()`, `get(i)` (`null` out of range), `first()`, `last()`,
  `text()` (joined `\n`), `attr(name)` (first element or `""`), `map(fn)`,
  `forEach(fn)`, `toArray()` (`get`/`first`/`last`/`toArray` return fresh
  wrappers — compare content, not identity).
- `text()`: collapses HTML whitespace to one space, `<br>` -> `\n`, breaks
  around `<p>`, `<div>`, `<pre>`, `<li>`, `<h1>`-`<h6>`, `<tr>`, `<table>`,
  `<section>`, `<article>`, `<blockquote>`, `<header>`, `<footer>`, separates
  `<td>`/`<th>` with space, preserves `<pre>` whitespace/newlines, caps blank
  lines outside `<pre>` to 1, trims outer newlines, preserves NBSP, ignores
  comments/`<script>`/`<style>`/`<template>`/`<noscript>`.
- Selectors: type, class, id, attr, combinators, `:not`, `:is`, `:has`,
  `:nth-child`, etc. State pseudo-classes (`:hover`, `:focus`, `:checked`),
  nested `:has`, syntax errors, or > 1024 B throw `SyntaxError` (snippet 80 B).
- Limits: 4 MiB UTF-8 input (`RangeError`); 8 docs/call (refused uses no slot,
  `RangeError`); 200 000 nodes/doc (`RangeError` + `Memory` even if caught);
  512 depth (`<html>` = 1, `RangeError`, may continue); 160 B/node + input +
  created attrs (incl. clones) vs 16 MiB shared budget (`RangeError` + `Memory`);
  1024 B selector (`SyntaxError`); 4 MiB serialised HTML (`RangeError` + `Memory`).

## Streaming runs

Opt-in mode used by `chat.reply` only (never lyrics, translation or music
scripts). Additional limits (`limits.rs`):

| Limit | Value | When hit |
|---|---|---|
| Streaming worker | 1 Rust thread, no Rust queue (app waits up to 10 s for admission) | Ends `Busy` |
| Wall time | Up to 300 s (`MAX_STREAM_WALL_TIME`) | Ends `Timeout` |
| Stream read idle | Default 60 s (90 s chat), clamped 1-90 s | `NetworkError` |
| Host wait grace | 10% of wait, 1-9 s (`MIN_OP_GRACE`..`MAX_OP_GRACE`) | `NetworkError` (`fetch`/open overruns consume remaining sends; read overruns close stream without charging sends) |
| `emit` size / rate | 64 KiB/event, 8 MiB total (`RangeError`); 100/s after burst 50 | Blocks (cancel/deadline aware) |
| Open streams | 2 (`MAX_OPEN_STREAMS`) | `TooManyStreamsError` |
| Stream body / refill | 16 MiB raw / 64 KiB max raw refill | `InvalidResponseError` (closed) |
| `readLine()` / `text()` | 1 MiB / 4 MiB UTF-8 | `RangeError` (closed) |

**Streamed `fetch`.** `fetch(url, {..., stream: true})` returns on headers with
frozen `{status, ok, url, headers, header(name)}` + blocking UTF-8
(BOM-stripped) readers: `readLine()` (no `\n`/`\r\n`/`\r`; `null` at EOF),
`read()` (non-empty chunk or `null`), `text()` (remaining body, `""` at EOF),
`close()` (idempotent). Idle timeout throws `NetworkError` and closes without
charging sends. After error, limit, `close()`, or EOF, `readLine()`/`read()`
return `null` and `text()` returns `""`. Buffered text uses the shared 16 MiB
budget. Dead streams hold a slot until close confirms (a timed-out close can
hold the slot for the rest of the run). Open = 1 send; reads/closes = 0. Ignored
outside streaming runs.

**`emit(value)`.** Present only in streaming runs (`typeof emit === 'undefined'`
otherwise). `JSON.stringify` (rejects non-serialisable values and lone
surrogates in keys/strings with `TypeError`), delivered immediately; payloads
never appear in runtime error messages or logs.

## Manifest

Zip caps: `<= 5 MiB` compressed, `<= 5 MiB` total declared unpacked, max 50
entries; UTF-8 `plugin.json` `<= 64 KiB`; flat
UTF-8 `src/*.js` `<= 1 MiB` each (helpers included), validated by
`lib/src/plugins/domain/package/manifest_parser.dart`. The app strips a leading
UTF-8 BOM from `plugin.json`/scripts, but `hilody-plugins/tools/build.py` reads
plain UTF-8 JSON — publish without a BOM. Unknown top-level/metadata keys are
ignored and preserved in raw stored `plugin.json`.

### Top-level and `metadata`

| Field | Rule |
|---|---|
| `metadata.apiVersion` | Required int `1` (`> 1` -> `NeedsNewerApp`) |
| `metadata.features` | Optional list of at most 8 names, each 1-40 characters: what the package needs that its script names cannot say, such as a new kind of setting. A name the app does not know means "needs a newer Hilody" (`NeedsNewerApp`), and it is checked right after `apiVersion`, before every other field. This version knows none |
| `metadata.usesAi` | Optional bool: the package sends what it is given to an AI. It covers the whole package, so none of its scripts gets a signed-in web session. A package with `chat.reply` counts as AI whether or not it says so. It is the author's statement: the app cannot check it |
| `metadata.name` | Required cleaned string 1-80 code points |
| `metadata.version` | Required int `1..1000000` |
| `metadata.author` | Optional cleaned string `<= 80` in app |
| `metadata.description` | Optional cleaned string `<= 500` (newlines kept) |
| `metadata` › `languages` | Optional list (<= 50 entries, <= 20 kept): ISO 639-1/639-3, script/region suffixes (4 letters, 2 letters, or 3 digits after `-`/`_`), or common English names; unusable skipped; `*`/`all`/`any` or invalid/empty = global. Never invalidates |
| `metadata.regexp` | Optional Dart `RegExp`, <= 500 code points (`music.link`) |
| `metadata.webPage` | Optional `https` URL of the plugin's site, <= 2048 chars, no userinfo (no `@` before the path), no written port (`:443` included); the host is a public DNS name (no IP or local name). Only meant to be opened in a WebView: the app never fetches it itself. A bad value refuses the package. On a music source it also marks the plugin's own site: a pasted link on that host (without a leading `www.` / `m.`) or on a name under it is handed to the plugin without asking first; a shared-hosting or country-registry name is nobody's own site |
| `script` | Required object (<= 50 entries), key `^[A-Za-z0-9_.-]{1,64}$` -> file `^[A-Za-z0-9_.-]{1,100}\.js$` under `src/`. The names say what the plugin does: see [Script names](#script-names) |
| `lyrics` | Optional object `{romanized?: bool, synced?: bool, wordTimed?: bool}` allowed with a `lyrics.get` or `music.lyrics` script (non-null refused otherwise). `romanized` is advisory for listing only; the host still accepts romanized/ruby output when omitted. `synced`: the plugin can answer with a time for each line (listing only, not inferred from `wordTimed`). `wordTimed`: the plugin can answer with word times (Enhanced LRC); only plugins with it are asked again for the word times of a song whose saved lyrics have line times only |
| `translate` | Required with `translate.lines`; ignored on others |
| `romanize` | Optional on an AI translator (`translate.lines` and `usesAi`); non-null refused on all others. Needs `script.romanize.lines` ([Romanize scripts](#romanize-scripts)) |
| `chat` | Required with `chat.reply`; non-null refused on all others |
| `config` | Optional object (`null` = absent, <= 20 fields) |

### Script names

A script is named `role.verb`; the role is the part before the dot. **Names with
a dot belong to Hilody.** A name of your own (a tab or "see all" page, say) has
no dot. The required scripts of a role are in bold.

| Role | Scripts |
|---|---|
| `music` | **`music.search`**, `music.stream` (without it the source is view only), `music.home`, `music.genre`, `music.album`, `music.artist`, `music.playlist`, `music.related`, `music.suggest`, `music.link`, `music.lyrics` |
| `lyrics` | **`lyrics.search`**, **`lyrics.get`** |
| `info` | **`info.search`** |
| `translate` | **`translate.lines`** |
| `romanize` | **`romanize.lines`** |
| `chat` | **`chat.reply`** |

The app runs these sets of roles: `music`, `lyrics`, `info`, `translate` (each
alone and without `usesAi`), `translate` with `usesAi` (an AI translator), which
may add `romanize`, and `chat`. Any other set of known roles is "needs a newer
Hilody". A role or a verb the app does not know is ignored and the package still
installs; a package with no known one needs a newer Hilody. A `script` object
with no dotted name at all is a broken `plugin.json`.

### Compatibility

These rules hold from the first release.

1. **Only add.** Allowed: new fields, scripts, roles and host functions, all
   optional; wider limits; accepting what was refused before. Not allowed:
   changing a meaning or a type, removing a field, narrowing a limit, making an
   optional thing required.
2. **A package that ran on one version runs on every later one.** When the app
   learns a role that a running package already has beside one it runs, and it
   does not run that set yet, it keeps ignoring the new role.
3. **A package that needs a newer app says so in `metadata.features`**, read
   before every other field. For a new host function, test it with `typeof`.
4. Unknown fields in a manifest, catalog or answer are ignored. An unknown error
   kind reads as `server`, so an older app treats the whole source as failing:
   weigh that before adding a kind.
5. What is refused today is no promise: a later version may accept it. Only what
   is accepted is never taken away.
6. A breaking change is `apiVersion: 2`, and the app reads both.

### `config` schema

Keys `^[A-Za-z0-9_]{1,40}$` (<= 20 fields, manifest order). Common attrs: `mode`
(required), `title` (required, 1-80), `subtitle` (<= 300, newlines kept),
`required` (bool, default `false`; on `toggle`, type-checked as bool then
excluded from missing checks), `default` (must pass field value rules). **No
`secret` format** (unknown formats fail install). Unapplicable attrs ignored,
except non-null `custom` rejected outside `select` (`custom: null` ignored).
Lower bounds must not exceed upper bounds (`minLength <= maxLength`,
`min <= max`, `minItems <= maxItems`). Omitted `rows` defaults to `3` on
`multiline` and `step` to `1` in the form (`step` is a UI increment only).

| `mode` | `format` (default first) | Mode-specific attributes and defaults |
|---|---|---|
| `input` | `text`, `multiline`, `number`, `integer`, `url` | `text`/`multiline`: `minLength` (`0..2000`), `maxLength` (`1..2000`), `rows` (`1..10`, `multiline` only). `text`/`url`: `placeholder` (<= 200). `number`/`integer`: finite `min`, `max`, `step > 0` (`integer` requires JS-safe ints `±9007199254740991`; only `input` `number` accepts decimal-string defaults; whole-number JSON defaults must be JS-safe ints even on `number`). `url` value and default: clean `https`, or `http` to a local address or local name (a public IP is refused; any other name is judged when the request is made), with host, no whitespace/userinfo, <= 2000 code points. Value cap: 2000 code points |
| `select` | `single`, `multiple` | `options`: 1-50 `{value (1-200, unique), title (1-80), subtitle? (<= 300)}` (empty/omitted only when `single` + `custom: true`). `custom`: bool (only `custom: true` forbidden on `multiple`). `multiple`: `minItems` (`0..options.length`), `maxItems` (`1..options.length`). `default`: `String` (`single`) or distinct `String[]` (`multiple`), must match declared option values even for `custom` |
| `toggle` | *(none; `format` rejected)* | `default`: bool |
| `list` | `text`, `number`, `integer`, `url` | `placeholder` (<= 200), `minItems` (`0..50`), `maxItems` (`1..50`). `default`: typed array (`text` non-blank <= 2000; `number` finite; `integer` JS-safe; `url` as for `input` `url`, <= 2000) |
| `map` | `text` | `maxItems` (`1..50`). Keys: clean, non-empty, 1-100, never `__proto__`; values <= 2000. `default`: `Record<string, string>` |

## Lyrics scripts

A lyrics plugin declares `lyrics.search` and `lyrics.get`. Both run with a
30 s base timeout (30.9 s runtime wall time including request spacing).

**`lyrics.search`.** Input for automatic lookup:
`{title, artist, artists, album, durationMs}` (missing tags are `null`,
`artists` is `string[] | null`, `durationMs` is ms; file paths/uids are never
sent). Input for user text search: `{text}`. Output: JSON array of up to 20
objects `{id, title, artist, album?, durationMs?, artworkUrl?, lyrics?, romanized?, ruby?}`:

- `id`: non-blank string, max 256 code points, no control chars (repeated ids drop later items).
- `title`, `artist`: required non-empty cleaned strings, `<= 512` code points each; `album` optional string (blank or `> 512` code points disappears; a non-string non-null `album` drops the candidate).
- `durationMs`: integer `> 0` (values over 24 h ignored).
- `artworkUrl`: optional picture of the result, only shown. The link rules are those of **Pictures** under [Song information scripts](#song-information-scripts). Send a 200-500 px picture and make no extra request only to get it. The picture server sees the user's address.
- `lyrics`: optional inline string, max 1 MiB (avoids a second `lyrics.get` call).
- `romanized`, `ruby`: optional reading fields attached when inline `lyrics` is present, following the exact same shape, alignment, and size caps as `lyrics.get` output (malformed or oversized readings are dropped while keeping the candidate and lyrics).
- Invalid items are dropped individually; a non-empty array with 0 valid items is rejected.

**`lyrics.get`.** Input: `{id}` (the chosen result's `id`).
Output: `null` (no lyrics), `{instrumental: true}` (wins over text and ignores
readings), or `{data, type?, romanized?, ruby?}`:

- `data`: required string `<= 1 MiB` UTF-8 (larger rejects the output). Line endings `\r\n`, lone `\r`, `\u2028`, and `\u2029` normalize to `\n`; C0 controls (except `\n`/`\t`), DEL and bidi overrides/embeddings/isolates are stripped. Lyrics and search labels retain C1 (`U+0080–U+009F`) and direction marks (`\u200E` LRM, `\u200F` RLM, `\u061C` ALM). Readings omit both C1 and direction marks. Blank or header-only LRC reads as `null`.
- `type`: optional string `'lrc'` or `'txt'` (omitted or unknown `type` strings auto-detect timed LRC; any non-null non-string `type` rejects the output). `type: 'txt'` always displays unsynced lyrics, even when the input contains LRC timestamps.
- `romanized`: optional `{language?, data}` (entire JSON block `<= 512 KiB` UTF-8, including `language` and any extra fields, measured before cleaning; unpaired UTF-16 surrogates drop the block). `language` is an optional BCP 47 tag (`^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,3}$`, e.g. `ja-Latn`, `zh-Latn-pinyin`, `ko-Latn`); when omitted or blank, the host detects the script language from the lyrics (`ja`, `zh`, `ko`). Alignment: synced LRC pairs timed romanized LRC by timestamp, or untimed (plain) romanized lines in order when the non-empty line counts match exactly; `txt` pairs non-empty lines in order and drops the entire `romanized` part if counts differ. When the lyrics contain timed lines, the same LRC parser sorts and expands timestamps on both sides. Otherwise, romanized rows keep their input order and lose up to 100 leading timestamps and any Enhanced LRC word tags on timed rows.
- `ruby`: optional array `[{text, segments: [{text, ruby?}]}]` (serialized JSON `<= 512 KiB` UTF-8; `text` is a required string matching joined `segments[].text`; unpaired UTF-16 surrogates drop the block). The host skips an item if the reading filter would change its `text` or any `segments[].text`, even when a direction mark matches the lyrics verbatim. It cleans `segments[].ruby` labels separately. Each remaining item's `segments[].text` concatenate to the line text and produce UTF-16 ruby spans assigned to every lyric line with the same trimmed text.
- **Per-part caps and fault tolerance:** Within the runtime's 2 MiB `MAX_OUTPUT_BYTES` ceiling, `data` is capped at `1 MiB`, `romanized` (whole block) at `512 KiB`, and `ruby` at `512 KiB`. The host measures each reading block as compact UTF-8 JSON after decoding and before filtering. Whitespace between tokens and the original escape spelling do not count. Both `romanized` and `ruby` have a maximum JSON depth of 8, counting each block root as level 1 and including values in unknown fields. Malformed, oversized, or throwing `romanized` or `ruby` drops only the offending reading part (logging one line on unexpected error) while keeping the lyrics. The manifest `"lyrics": {"romanized": true}` flag is advisory only; readings are accepted even when a plugin omits it.

**Error folding.** Lyrics consumers fold `auth`, `unavailable`, and
`unsupported`, `restricted` and `live` into server error, and `quota` into rate
limit (a music source's `music.lyrics` reads `live` as "no lyrics"). A bare script
`network` error maps to server error unless backed by a network fetch failure
(a blocked fetch behind `network`/`server`/`invalidResponse` maps to server in
lyrics). An empty or rejected result paired with a 429/503 signal or sticky
fetch failure is treated as a failure, never cached as "no lyrics".

## Translate scripts

A translator declares `translate.lines` and a required `translate` manifest
block; with `usesAi: true` it is an AI translator:

```json
"translate": {
  "languages": ["en", "vi", "ja", "zh-Hans"],
  "maxLines": 50,
  "maxChars": 4000,
  "timeoutSec": 45
}
```

- `languages`: required array of 1-200 strings; codes outside the host's 41
  supported codes (39 ISO 639-1 codes plus `zh-Hans` and `zh-Hant`, see
  `translationLanguageCodes` in `lib/src/plugins/domain/package/translate_spec.dart`)
  and duplicates are dropped, and at least 1 valid code must remain.
- `maxLines`: optional int `10..200`, default `50`.
- `maxChars`: optional int `1000..20000`, default `4000`.
- `timeoutSec`: optional int `1..600`, default `15`, clamped to host cap `90`
  (runtime wall time is `min(90 s, timeoutSec + 0.9 s)`).

**Additional AI translator manifest rules.** `config` must declare:
- `model`: `select` (`single`) with `options` and/or `custom: true` (if `custom: true`, `required: true` is mandatory);
- `style`: `select` (`single`) with `options` and/or `custom: true`;
- `customInstruction`: `input` (`format: "text"`). The plugin reads `model`, `style`, and `customInstruction` via `localConfig`; the host never injects them into `input`.

**`translate.lines` input.** One chunk per call. There is no source language
(no `from`): detect it from the lines. Chunks count UTF-16 code units over
first-seen distinct trimmed non-blank lines; a single line exceeding `maxChars`
gets its own chunk, subject to the song caps (max 1000 unique lines, 20 000
UTF-16 units, and 20 chunks per song). Run inputs are never written to the run
log's query field:

```json
{
  "lines": ["line 1", "line 2"],
  "to": "vi",
  "song": { "title": "", "artist": "", "lyrics": "full song lines joined by \\n (<= 20000 UTF-16 units)" }
}
```

**`translate.lines` output.** JSON array with the **exact same length and order** as
the input `lines`, each element `{text, detected?}`:

- `text`: required string, cleaned (controls/bidi stripped, newlines/tabs collapsed to space), max length `4 * source.length + 200` UTF-16 units.
- If strictly more than half of the non-blank source lines come back empty, the chunk is rejected.
- `detected`: optional BCP 47 tag (`^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$`); dropped if it matches `to` on a changed line.
- An echo response (every returned line equals its trimmed source) or rejected output combined with a 429/503 signal or sticky fetch failure reports that failure.

**Error folding.** `auth` -> bad key, `quota` -> quota, `rateLimited` -> rate
limit (pauses plugin), timeout -> network,
`unavailable`/`unsupported`/`restricted`/`live` -> server. A bare script `network` error maps to server unless backed by a network
fetch failure.

## Romanize scripts

An AI translator can also transliterate lyrics (Japanese, Chinese,
Korean):

```json
"script": { "translate.lines": "translate.js", "romanize.lines": "romanize.js" },
"romanize": { "languages": ["ja", "zh", "ko"], "ruby": true, "maxLines": 30, "maxChars": 1500, "timeoutSec": 90 }
```

- `languages`: required; only `ja`, `zh`, `ko` are kept, at least one must remain.
- `ruby`: optional bool, descriptive only.
- `maxLines`, `maxChars`, `timeoutSec`: ranges and defaults of the `translate` block.
- The block without `romanize.lines` is refused (`script.romanize.lines`); the script
  without the block means "cannot transliterate".

**Input**, one chunk per call, never logged. No title or artist:

```json
{ "lines": ["夜空に光る星"], "from": "ja", "ruby": true, "song": { "lyrics": "every line sent, joined by \n (<= 20000 UTF-16 units)" } }
```

`from` is `ja`, `zh` or `ko`; `ruby` is `false` for `ko`.

**Output**: a JSON array of the **same length and order** as `lines`:

```json
[{ "text": "yozora ni hikaru hoshi",
   "segments": [{"text":"夜空","ruby":"よぞら"},{"text":"に"},{"text":"光","ruby":"ひか"},{"text":"る"},{"text":"星","ruby":"ほし"}] }]
```

Checks (`lyrics/domain/reading/romanize_script_io.dart`):

1. Not JSON, not an array, or another item count: the chunk is refused.
2. `text`: line breaks and tabs become a space, control and bidi characters are
   dropped. The line is unusable with a lone surrogate (checked before that
   cleaning), over `8 x source + 200` UTF-16 units, without any Latin letter,
   with `〆` or `〇`, with a letter outside the Latin script (except `ʻ` `ʼ`, and
   a letter the source line holds itself, in either case, that is not Han, kana
   or Hangul), or with a digit the source line does not hold (`ye4`).
3. `segments` that are present but do not join back to the source line, or have
   a wrong shape: the whole line is unusable.
4. `ruby`: each base holds only Han, 々, 〇, 〆, ヶ, ヵ and digits, with at least
   one Han, 〇 or 〆 (`々` does not count as that one); a label is at most
   `8 x base + 8` UTF-16 units (Japanese and Chinese alike), without a lone
   surrogate, kana for Japanese (a combining voice mark only after a kana), Latin
   (rule 2) for Chinese; the spans together cover every Han of the line. One
   failure drops the ruby of the line and keeps `text`. For `ko`,
   `segments` are not read.
5. Without `segments`, `text` is kept and the on-device engine gives the ruby.
6. In a chunk of 4 lines or more, more than half unusable refuses the chunk. An
   unusable line of an accepted chunk is recorded as answered and not sent again,
   except when no line of the answer is usable and a fetch failure or rate limit
   came with it: the chunk then fails with that and nothing is recorded.
7. The reason the app logs for a refused chunk is a fixed text with no lyrics.
   What the script itself writes with `console.log` is the plugin's own log.

These are checks of shape: they cannot tell every translation into a
Latin-script language from a transliteration.

## Streaming scripts

A music source declares `music.search`, and may declare `music.stream`,
`music.suggest`, `music.lyrics`, the browse scripts (`music.home`,
`music.genre`, `music.album`, `music.playlist`, `music.artist`,
`music.related`, `music.link`) and scripts of its own.
All inputs are JSON objects. Text lengths count Unicode code points unless
noted; text is cleaned (control, bidi, and zero-width characters removed,
trimmed). Invalid items are dropped individually with fixed-reason notes.

### View-only sources

A source without `music.stream` can be browsed and searched but not played:
the app writes none of its songs, offers no radio, hides it from the AI, and does
not count it in the Free limit. Its catalog entry lists its `scripts`, so the
store knows it before the download.

**Ids** are passed back untouched (never trimmed): 1-256 code points, no
control chars, not `.` or `..`, not URL-shaped (`://` or leading `//`), no
unpaired UTF-16 surrogates.

**`music.search`.** Input: `{query, next?, filter?}` (`query` 1-2000 code points).
App contract output `{sections?, items?, filters?, next?}`:

- Send exactly one of `sections` and `items` with entries. Requires non-empty `sections` (max 20) or an `items` array (empty `[]` allowed); `sections` wins when non-empty (otherwise `items` becomes one untitled `list` section). Both `sections` and `items` are type-checked as arrays whenever non-null, even if `sections` wins.
- Section: `{title? (cut at 100), layout? ('top'|'list'|'shelf', else 'list'), items, more?}`. Lazy sections (no `items` array), empty sections, and `more.script` are dropped on `music.search`.
- Max 200 cards across all sections per page; repeated card ids within a section are dropped.
- `filters`: max 20 `{title (1-50), input (1 B..8 KiB), kind?}`. `kind` (`track` | `album` | `artist` | `playlist`, the card values) says the filter returns that kind only; any other value is ignored (the filter stays). Do not include an "All" chip (the app adds it automatically for the unfiltered query).
- `next`: optional string or `null` (a non-null non-string `next` rejects the whole page or detail); empty, `> 8 KiB`, or equal to input `next` string tokens are dropped as absent.
- **Chips by kind.** The results page has its own chips (songs, albums, artists, playlists) and groups the cards of the unfiltered answer by `kind`; section titles are not shown (the `top` section gets the app's own title). A filter that returns one kind declares it with `kind`: the kind's chip is then shown even when the unfiltered answer has cards of other kinds only, and asks `music.search` with that filter. Declared filters are used first, in list order; the first of a kind wins, and a filter declared as one kind is never read as another. Without `kind` the app cannot tell which kind the filter is (names are never guessed): it stays a chip of its own after the kinds. A second filter of the same kind also stays its own chip.

**Card.** `{kind?, id, title, subtitle?, artist?, artists?, album?, durationMs?, artworkUrl?, webUrl?, plays?, hasLyrics?}`:

- `kind`: `'track'` (default), `'album'`, `'playlist'`, or `'artist'` (anything else drops the card).
- `title`: required, 1-300 code points. `subtitle` <= 300, `artist` <= 200 (absent if over).
- `artists`: max 10 `{id?, title (1-200)}` (invalid `id` dropped).
- `album`: `{id?, title}` (title 1-300).
- `durationMs`: integer `1..86400000` (24 h), else unknown.
- `plays`: integer `0..10000000000000`, else unknown.
- `hasLyrics`: only `true` counts (omit rather than sending `false`; use only on track cards).
- `artworkUrl`: absolute `http` or `https` URL, any host, port or IP address, printable ASCII, <= 2048 chars, no userinfo, else absent. Plain `http` reaches only local addresses; redirects (up to 3 hops) may not go from `https` to `http`. It is stored with the song only when it is `https` to a public host name the user did not type, without a written port or a credential.
- `webUrl`: absolute `https` URL, printable ASCII, <= 2048 chars, no userinfo, no written port (`:443` included), else absent (it opens in a browser).
- Track cards should provide `artist`; `subtitle` carries extra info only and must not repeat `artist`, `album`, kind, count, or source name.

**`music.stream`.** Input: `{id, fresh?}` (`fresh: true` sent only on refresh).
Output: `{url, headers?, mimeType, bitrate?, expiresAtMs?}`:

- `url`: absolute `http` or `https`, <= 8 KiB, no userinfo; any host, port or IP address, plain `http` to local addresses only. Redirects (max 3) may not go from `https` to `http`. `headers` go only to the origin (scheme, host, port) of `url`; any other origin receives only `user-agent`, `accept`, and `accept-language`.
- `headers`: optional object, max 20 string pairs filtered by plugin request header rules; `range` and `if-range` are stripped.
- `mimeType`: <= 200 UTF-16 code units, no controls; prefix before `;` must match `^(audio|video|application)/[a-z0-9!#$&^_.+-]+$` (normalised lower-case; parameters stripped). Checked after `url` and `headers`.
- Playable types: `audio/mpeg`, `audio/mp3` (mp3); `audio/mp4`, `audio/x-m4a`, `video/mp4` (mp4); `audio/webm`, `video/webm`, `audio/x-matroska` (webm); `audio/flac`, `audio/x-flac` (flac); `audio/ogg`, `application/ogg`, `audio/opus`, `audio/vorbis` (ogg: Vorbis, Opus or FLAC in Ogg); HLS `application/vnd.apple.mpegurl`, `application/x-mpegurl`, `audio/mpegurl`, `audio/x-mpegurl` (VOD CMAF fMP4 AAC only, clear or single-key `AES-128` CBC+PKCS7; one unchanged unencrypted whole-resource `EXT-X-MAP` init section, no discontinuities or `EXT-X-GAP`, 1-20 000 segments of `(0, 60]` s each, total `<= 24 h`; DRM/`SAMPLE-AES`, MPEG-TS, live, and byte-range playlists are refused; playlist, segment and key URLs follow the rules of `url` and may not go from the playlist's `https` to `http`; a playlist reached on another origin than `url` gets none of the other `headers` for anything it names). Other well-formed types (`audio/wav`, `audio/aac`, `video/mp2t`, ...) read as unsupported. For a non-HLS stream the first bytes decide the format, not `mimeType`: a label that names another playable type still plays, and HTML or a playlist is refused.
- `bitrate` (positive integer) and `expiresAtMs` (UTC epoch ms, integer `1..8640000000000000`), else unknown.

**`music.suggest`.** Input: `{query}`. Output: JSON array of strings (not an
object). Cleaned, 1-200 code points, deduplicated, first 10 kept. Runs outside
the per-install queue (bypassing serialization) with empty non-persistent
`localStorage` and a 5 s timeout (5.9 s wall); newer calls cancel older ones.

**`music.lyrics` (optional).** Input: `{id}`. The output contract is that of
`lyrics.get` (`null`, `{instrumental: true}`, or `{data, type?, romanized?,
ruby?}` with caps `data` `<= 1 MiB`, `romanized` `<= 512 KiB`, `ruby`
`<= 512 KiB`). A source that declares it may also include the optional manifest
`"lyrics": {"romanized": true}` block. Clean BOM/CRLF/credits. `null` and script
errors of kind `unavailable`/`unsupported`/`live` cache as "no lyrics" for 14
days; never return `null` after a failed fetch. Runs on the install queue (20 s
timeout / 20.9 s wall, 10 s queue cap, preemptable by an active `music.stream`);
`rateLimited` does **not** pause the source (lyrics keeps its own backoff).

### Browse scripts

Optional scripts (`music.home`, `music.genre`, `music.album`,
`music.playlist`, `music.artist`, `music.related`, `music.link`) reuse the card,
id, and link rules above (app contract). Browse readers cap raw array walks at 4x
the item cap (`200*4` page items, `500*4` detail tracks, `20*4` tabs, `200*4`
genres) and keep the first 20 drop notes.

**Custom script references.** Tabs, lazy sections, and `more` reference a
script of the plugin's own, by manifest key or unique file name matching
`^[A-Za-z0-9_.-]{1,64}$` (excluding `.` and `..`; exact manifest keys win before
unique filename lookup). Names with a dot (`music.stream`, ...) and their files
are refused, as are file names shared by two keys. Call shape: `{script, input?}`
(`input` string <= 8 KiB, default `""`), delivered as `{input}` (plus `next` on
paged calls).

- **`music.home`.** Input `{}`. Output: an array of 1-20 tabs `{title (1-50), script, input?}`. A home of one page declares one tab.
- **Page scripts** (tabs, `more`, `music.genre` page). Input `{input, next?}`. A source page tab loads the next page on scroll, both for a flat list and for `sections`: later sections are added at the end; the first one carries on the last section when both are non-lazy `list` sections and it has the same title or none. A `sections` tab keeps paging after a page with no card but a `next`; a page that only repeats cards ends it (50 pages / 1000 cards at most). Output `{sections?, items?, next?}` (filters ignored; same `sections`/`items`/`next` rules as `music.search`). Sections may be **lazy** (no `items`, carry `{script, input?}`) and may set `more: {script, input?}`. Flat pages (`items`, no `sections`) may set `rank: true` (ignored with sections). Lazy section answers (`{input}`, no `next`) drop nested lazy sections and `more`.
- **`music.genre`.** Two shapes on the same script, told apart by the input:
  - List (`{}`): array of 1-200 `{title (1-100), input (1 B..8 KiB), group? (cut at 100)}` in at most 30 groups. Every entry opens `music.genre`; the tile colour is derived from the title. Entries without `input` are dropped; 0 valid entries is invalid.
  - Page (`{input, next?}`): returns a page for that genre.
- **`music.album`, `music.playlist`, `music.artist`.** Input `{id, next?}`. Output: `{info, tracks?, sections?, next?}`; a later page (`next` in the input) has no `info`. A non-null non-string `next` rejects the output. `info`: `title` (required, 1-300), `subtitle` (<= 300), `artists` (max 10) or `artist` (<= 200), `artworkUrl`, `webUrl`, `description` (plain text, max 5000 code points, 3+ newlines collapsed to 2), `year` (`1000..9999`), `trackCount` (`0..1000000`). `tracks` keeps track cards only, max 500 per page.
- **`music.related`.** Input `{id, next?}` (track id). Output: page.
- **`music.link`.** Input `{url}` (normalised `https`, <= 2048 chars, public host, no port/userinfo). Called only after `metadata.regexp` matches in a bounded isolate (100 ms match cap, 2 s spawn cap). Output: a single valid card object.

**Errors, timing, and queue.** `music.suggest` has a 5 s timeout (5.9 s wall)
and bypasses per-install serialization; `music.search`, `music.stream`, browse,
and `music.lyrics` have a 20 s timeout (20.9 s wall). Run inputs are not written to the
run log's query field (redaction is best-effort only). One script runs at a
time per install; `music.stream` for the active track preempts an in-flight
search/browse/lyrics call once and re-runs it after the stream finishes (a
second preemption stops the retried call as busy; scripts must tolerate
re-execution). `auth` signals whole-source credential failure (use
`restricted` for a single gated track). On browse scripts, unreadable or empty
output after a 429/503 signal or sticky fetch failure reports that failure; on
`music.search`, unreadable output stays invalid output.

## Chat scripts

A chat plugin declares `chat.reply` and a required `chat` manifest block.
`execute(input)` runs as a [streaming run](#streaming-runs) (`emit` available)
without logging inputs to the query field and with no persistent `localStorage`
(starts empty, never saved; key rotation lives within one run).

**Manifest.** `chat.reply` and a `chat` block, both required (non-null `chat`
refused on all others):

```json
"chat": {
  "models": [
    {"id": "gemini-2.5-flash", "title": "Gemini 2.5 Flash", "tools": true, "vision": true, "context": 1048576}
  ],
  "custom": {"tools": true, "vision": false, "context": 32768},
  "keyField": "apiKeys",
  "idleTimeoutSec": 90
}
```

- `models` (optional, 0-50): capability overlay keyed by unique `id` (`^[A-Za-z0-9._:/@-]{1,120}$`), `title` (1-80, defaults to `id`), `tools`/`vision` bools (default `false`), `context` int `1024..10000000` (default `32768`).
- `custom` (optional): fallback capabilities for models without an overlay entry; defaults `{tools: false, vision: false, context: 32768}`.
- `keyField` (optional): key of a `required` `input` or `list` field in `config`.
- `idleTimeoutSec` (optional): int `1..90`, default `90` (maximum wait for bytes per streamed body read, bounded by remaining wall time; idle failure throws `NetworkError`. Emitting status does not reset a blocked read, and long JS computation without emits does not trigger it).
- `config.model` must be a `single` `select` with `options` and/or `custom: true` (need not be `required`).

**Input.**

```jsonc
{
  "v": 1,
  "model": "gemini-2.5-flash",
  "system": "...",
  "boundary": "k7f3a9c2e1",
  "messages": [
    {"role": "user", "parts": [
      {"type": "text", "text": "..."},
      {"type": "data", "source": "lyrics", "text": "..."}
    ]},
    {"role": "assistant", "parts": [
      {"type": "text", "text": "..."},
      {"type": "tool_call", "id": "t3-r1-0", "providerId": "call_abc", "name": "search_library", "args": {"query": "..."}}
    ], "provider": {}},
    {"role": "tool", "parts": [
      {"type": "tool_result", "id": "t3-r1-0", "providerId": "call_abc", "name": "search_library",
       "content": [{"type": "text", "text": "..."}], "isError": false}
    ]}
  ],
  "tools": [{"name": "search_library", "description": "...", "parameters": {}}],
  "toolChoice": "auto",
  "options": {"maxOutputTokens": null}
}
```

- **Parts:** `text`, `data`, `tool_call`, `tool_result` (`image` is reserved and dropped by plugins). Reject unknown `v` with `ai:bad_request`.
- **`data` parts:** untrusted text (`source` in `lyrics`, `queue`, `now_playing`, `track`, `album`, `artist`, `genre`, `language`, `playlist`, `input`). Render as `<data-{boundary} source="...">...</data-{boundary}>` inside the user turn, never as plain instructions.
- **Tools:** `parameters` uses a JSON Schema subset (`type`, `properties`, `required`, `items`, `enum`, `minimum`, `maximum`, `maxItems`, `description`). Provider-side tools (web search, grounding, URL context, code execution, MCP) are banned: offer only the `tools` array from the input. On the final round, `toolChoice` is `"none"`.
- **Host input guarantees:** estimated input budget in UTF-8 bytes is `min(768 KiB, max(0, floor(1.5 * context) - 2 * maxOutputTokens))`; each tool result <= 16 KiB; `provider` blobs <= 256 KiB/message and 4 MiB/conversation, echoed (along with `providerId` matching `^[A-Za-z0-9_.:-]{1,64}$`) only to the same install, version, and model; mismatched historical turns are flattened to text.

**Emits.** `{"t":"text","d":"<delta>"}` and
`{"t":"status","s":"thinking"|"generating"}` (unknown `t` ignored). Coalesce
text deltas to at most one emit per 50 ms or 256 characters and flush before
returning. Emitted text is shown live and retained only if no final result
arrives (capped at 256 KiB).

**Final result.** `Response.success({...})` (<= 2 MiB):

```jsonc
{
  "finish": "stop" | "tool_calls" | "length" | "blocked",
  "text": "<full assistant text, thinking excluded>",
  "toolCalls": [{"providerId": "call_abc", "name": "search_library", "args": {}}],
  "usage": {"input": 1234, "output": 321},
  "provider": {}
}
```

Both `finish` and string `text` are required (even when `finish` is `"blocked"`).
Absent or `null` `toolCalls` defaults to `[]` (capped at 8 per round, 24 per
turn). Every tool call requires a string `name`; names over 64 UTF-16 units or
not in the offered `tools` list are refused as unknown tools. Unparseable tool
arguments must be sent as a raw string (`"args": "<raw>"`, never `{}`) so the
host returns an error tool result. Empty text with empty `toolCalls` is
rejected unless `finish` is `"blocked"`. `provider` is an optional JSON object
(non-objects ignored) and `usage` `input` / `output` are optional non-negative
integers.

**Errors.** `Response.error("ai:<code>", {kind, retryAfterSec})` with the code
only (never include provider text, secrets, or user input in errors, logs, or
URL paths). Chat failures retain request metadata (redacted host and path) and
an optional leading `ai:<code>`, and discard console output, stack, and
free-form message text. Unknown codes become `server`; `no_key` is never a
plugin code.

| `code` | `kind` | Meaning |
|---|---|---|
| `key` | `auth` | Invalid API key |
| `quota` | `quota` | Account out of quota |
| `rate_limit` | `rateLimited` | Rate limited (`retryAfterSec` if known); no auto-retry |
| `config` | `invalidResponse` | Incomplete plugin settings (e.g. custom preset missing URL) |
| `bad_request` | `invalidResponse` | Provider rejected the request |
| `model_not_found` | `invalidResponse` | Model missing or implies banned provider-side tools |
| `context_length` | `invalidResponse` | Conversation exceeds model context |
| `too_large` | `invalidResponse` | Request too large; never triggers key rotation |
| `blocked` | `invalidResponse` | Model safety filter refused |
| `empty` | `invalidResponse` | Model returned empty output |
| `server` | `server` | Provider or plugin failure |

## Song information scripts

A song information plugin declares `info.search`, which finds information about
one song so it can be filled into its tags. A `config` form is shown on the
plugin's page. Other script keys are kept and unused.

**Caller:** "Find info" on the edit screen of one song asks every installed
song information plugin that is switched on, at once (`docs/library.md`, Song lookup).

**Input:** `{"title": "Shape of You", "artist": "Ed Sheeran"}`. `title` is 1-300
characters and required; `artist` is 0-300 characters, `""` when unknown. They
are the drafted title without a "feat." part and the first drafted artist, shown
under the title of the lookup sheet. Nothing else is sent; ignore unknown
fields.

**Output:** `Response.success([...])`, an array of candidates, best first. Return
`[]` when nothing is found.

```json
[{"id": "a09e947f", "title": "Shape of You", "artists": ["Ed Sheeran"],
  "durationMs": 233713, "version": "",
  "artworkUrl": "https://img.example.com/song.jpg",
  "releases": [{"album": "÷", "albumArtists": ["Ed Sheeran"], "date": "2017-03-03",
                "trackNo": 4, "trackTotal": 16, "discNo": 1, "discTotal": 1,
                "compilation": false,
                "artworkUrl": "https://img.example.com/album.jpg"}]}]
```

| Field | Reading rule |
|---|---|
| whole answer | checked before reading: at most 256 KiB (UTF-8); larger or not an array is a data error; candidates after the 10th are dropped |
| `id` | required, 1-256 characters; with control characters the candidate is dropped, not cleaned; repeated ids keep the first |
| `title`, `artists[]` | required; each string 1-300; 1-20 artists |
| text total | title plus joined artists at most 2 KiB (UTF-8), else the candidate is dropped; album plus joined album artists at most 2 KiB, else that release is dropped |
| `durationMs` | integer > 0 and <= 24 h; anything else counts as absent |
| `version` | optional, at most 200: the source's note such as "live" or "Korean version", always shown. A wrong or too long value drops the whole candidate |
| `releases[]` | optional, at most 50, preferred first, the rest dropped; `album` required (1-300), the others optional, `albumArtists` like `artists`. A broken release is dropped alone. Merge two releases only when album, album artists, date, disc and track numbers all match |
| `artworkUrl`, `releases[].artworkUrl` | optional: the recording's picture, the release's album picture. See Pictures below; when unsure which it is, send it as the album's |
| `compilation` | optional, `true` for a compilation or various-artists release; any other value counts as absent |
| `date` | `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, a real calendar date, year 1000-2100. Release date only; leave it out when the source has only an upload date |
| track and disc numbers | integers 1-999; a wrong half, a number above its total, or a total without a number drops the pair |
| wrong release field | the field is dropped but remembered as wrong, not absent: the tag keeps its value |

Every string is untrusted: control, hidden and bidirectional characters are
removed and white space collapsed before lengths are checked. Long strings are
not cut. A broken candidate is dropped alone; a non-empty array with no valid
candidate is a data error. Text is shown as plain text, and the source name on
screen is the installed plugin's name, never taken from the answer.

**Pictures:** a link is an absolute `https` URL with a host, no user info, at
most 2048 characters; anything else drops only the picture, without a log line.
The app downloads it from that server when the result's row is shown, under the
rules of a card's `artworkUrl` (the link itself stays `https`): at most 2 MiB,
PNG, JPEG or WebP. The server therefore sees the
user's address. A recording with at most one release shows its own picture,
else the album's; with several releases each row shows its album's, else the
recording's. A picture is only shown, never filled into the song.

**Run:** an urgent run with a 30 s timeout that logs no input or script text and
keeps no `localStorage` between calls; logs hold only the failure kind, status
code, duration and host names, with the secrets the app knows masked. `console`
output, the stack, error messages, and request methods and paths are not kept,
so debug a script with `tools/` in the plugin repository. A new run starts at
least
1 s after the previous one ended or was cancelled; space the requests within one
run yourself.

**Errors:** when the script cannot get an answer it must return `Response.error`
with a `kind`, so `[]` means the source was asked and has no such song.

| Finished run | Read as |
|---|---|
| candidates, even after a 429/503 signal or a failed `fetch` | results |
| `[]` with no sticky fetch failure (a 429/503 signal alone is a successful retry) | not found |
| `[]` with a sticky fetch failure | that failure |
| JSON of the wrong shape | plugin error, even after a 503 |
| `Response.error`, timeout | that error |

This differs from the other kinds: a 429/503 signal never outranks results or
`[]`.

## Seek bar skins

Seek bar skins are declarative `.zip` packages (`skin.json`) rather than
JavaScript plugins.
See [skins.md](https://github.com/hilody/hilody/blob/dev/docs/skins.md) for the `skin.json` schema, asset/Lottie caps, and
catalog format.

## Settings inputs

Single-line `input` fields with `format: text` (and `list` of `text`) request
plain Latin keyboard input without IME autocorrect or suggestions (so Telex
composition does not interfere with keys, ids, or URLs). Use `format: multiline`
for prose. The one exception is any single-line `input` (`format: text`) keyed
`customInstruction` (regardless of plugin type), for which the settings form
enables normal prose typing.

## What is absent

Absent from the runtime: `XMLHttpRequest`, `WebSocket`, `require`, `import`,
`setTimeout`, `setInterval`, modules, filesystem/process APIs, and WebView.

`eval` and `Function` are deleted from `globalThis`, so `eval(...)` and
`Function(...)` throw `ReferenceError`. Reading `.constructor` on any function
(plain, async, generator, async generator, bound functions, classes) throws
`TypeError: Hilody plugins cannot compile code at run time (eval / Function are disabled)`.
Only package files execute; `load(name)` is unaffected.

Author compatibility note: `instanceof Function`, `Function.prototype` by name,
reading `.constructor` on a function, Babel class helpers, and `Function('return this')` do not
work. Use `Object.getPrototypeOf(function () {})` for the function prototype
and `globalThis` for the global object.
