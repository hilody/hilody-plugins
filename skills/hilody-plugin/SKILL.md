---
name: hilody-plugin
description: Writes, changes, checks and packs plugins for the Hilody music player (lyrics, lyrics translation, music sources, song info, AI chat). Use when the user wants a Hilody plugin for a service or website, or when a Hilody plugin does not install or fails when it runs.
license: MIT
compatibility: Needs Node.js 20 or newer for the two scripts, and a zip tool. Network access only for trying the plugin on the real service.
---

# Hilody plugins

A plugin is a zip with a `plugin.json` and a few plain JavaScript files. Hilody runs one file at a time in its own engine (QuickJS, not a browser and not Node), calls the global function `execute(input)` once, and reads what it returns.

Work in this order. Do not skip 2, 5 and 6: they are what makes the plugin work and not only look right.

## 1. Pick the kind

A script is named `role.verb`, and the names say what the plugin is. There is no `type` field.

| The user wants | Start from | Scripts (bold = required) |
|---|---|---|
| Lyrics for songs | `templates/lyrics` | **`lyrics.search`**, **`lyrics.get`** |
| Lyrics translated by a translation service | `templates/translate` | **`translate.lines`** |
| Lyrics translated by an AI model | `templates/ai-translate` | **`translate.lines`**, `romanize.lines`; `metadata.usesAi: true` |
| Search and play music from an online service | `templates/streaming` | **`music.search`**, `music.stream` (without it: view only), `music.{home,genre,album,artist,playlist,related,suggest,link,lyrics}` |
| Song information to fill in tags | `templates/metadata` | **`info.search`** |
| An AI service to chat with | `templates/ai-chat` | **`chat.reply`**; `metadata.usesAi: true` |

- A name with a dot is Hilody's: use only the names above. Your own scripts (tabs, "see all" pages) have no dot, such as `tab`, and are not one of the old one-word names (`search`, `stream`, …).
- `metadata.usesAi: true` on every plugin that sends the user's data to an AI. The app then gives none of its scripts a signed-in account.
- One package has one role (`translate.lines` with `romanize.lines` is the AI translator). A mix such as music with lyrics is refused until a later Hilody: write two plugins.

## The reference still names the old scripts

[references/host-api.md](references/host-api.md) is a copy from an app version before these names. Where it differs, this file and the two scripts are right:

| The reference says | Write |
|---|---|
| `metadata.type`, `metadata.hosts`, the `browse-only` feature | nothing: leave them out |
| scripts `search`, `lyrics` of a lyrics plugin | `lyrics.search`, `lyrics.get` |
| `song`, `translate`, `romanize`, `chat` | `info.search`, `translate.lines`, `romanize.lines`, `chat.reply` |
| `search`, `stream`, `autocomplete`, `resolve`, … of a music source | `music.search`, `music.stream`, `music.suggest`, `music.link`, `music.…` |
| the lyrics script takes the id, a string | it takes `{ "id": "…" }`, like `music.lyrics` |
| `home` may answer with one page | `music.home` answers with tabs only: one page is one tab |
| a page has `sections` or `items` (`sections` wins) | send exactly one of the two |
| `more: { filter }` on a search section | give the filter a `kind`; `more` is `{ script, input }`, on pages only, not on `music.search` |
| `album` is a string, or `albums[0]` | `album: { id?, title }` |
| a flat detail answer, or `items` for its tracks | `{ info, tracks?, sections?, next? }`; no `info` on later pages, no `kind` or `id` in `info` |
| ids of 200, links of 2000 | ids 256 code points, links 2048 characters, a song up to 24 h |
| no `cacheStorage` | `cacheStorage` works like `localStorage`, 1 MiB, in memory only: it drops the oldest entries when full and may be empty at any time. Keep sign-in and session codes in `localStorage` |
| error kinds | also `restricted` (this one song needs a paid plan, an age, a region) and `live` |
| a metadata plugin has no `config` | it may have one |

Music on the user's own server: Hilody connects to Subsonic / Navidrome and WebDAV itself (**Online**, then **Cloud**), no plugin needed. For other servers, plugins can fetch and play from a name or IP address on any port. Use HTTPS for public addresses.

Ask only what you cannot find out: which service, and whether the user has an account or key when it needs one. The look of the seek bar is a skin, not a plugin: https://hilody.site/skins/.

## 2. Learn the service before writing code

- Find its real API or page and make one real request for each step you need (`curl`). Never guess an address, a parameter or a field name.
- Read the limits before you test: the documentation and the `x-ratelimit-…` / `retry-after` headers. Some services allow only a few requests a day without a key: test with saved replies, and when what is left is too little for normal use, tell the user before you build, with what an account or key would change.
- For music sources look at the audio itself: the app plays MP3, M4A (AAC inside MP4, not a bare `.aac` file), FLAC, Ogg (Vorbis, Opus) and WebM, by the `mimeType` you return (the list is under "Streaming scripts" in the reference). HLS works only as a finished playlist (`#EXT-X-ENDLIST`) of fMP4 segments (`#EXT-X-MAP`) with AAC: no MPEG-TS (`.ts`), live stream or DRM. `run.js` cannot see this: open the playlist yourself.
- Save the replies. Cut them down, remove keys and personal data, and keep them as fake replies for step 6. Save one "nothing found" and one error reply too.
- Use absolute HTTP(S) URLs without user info for fetch, streaming media and card artwork. HTTP may connect only to loopback, private, link-local, CGNAT or unique-local addresses. DNS decides this at connection time. With mixed answers only local addresses are used. Fetch returns redirects to the script. Media and artwork must never redirect from HTTPS to HTTP.
- Keep card webUrl links HTTPS without a written port (even :443). Card artwork and web links must be printable ASCII, at most 2048 characters. Metadata plugin pictures require HTTPS.
- Use an API the user is allowed to use. Do not get around logins, payment, copy protection or bot checks; say so when the service offers no other way.

## 3. Copy the template and fill in `plugin.json`

Copy the folder out of the skill and keep the layout (`plugin.json`, `src/*.js`). The templates talk to a made-up service, `api.example.com`: what they send and return to Hilody is right, how they read a reply is not yours. Rewrite those lines from the replies you saved; field names, units (seconds or milliseconds) and nesting will differ. A template shows everything its kind can do: delete the scripts, settings and `regexp` your service does not need, from `plugin.json` and from `src/` together. Then change, all under `metadata` except `config`:

- `name`, `author`: together they identify the plugin. Never change them later, or the app sees a new plugin. When the user gives no author, leave the field out and say so; do not invent one.
- `version`: a whole number. The app refuses a zip whose version is not higher than the installed one.
- Optional `metadata.webPage` opens the service in a WebView. Use an HTTPS URL of at most 2048 characters with a public DNS name, no user info and no written port (even `:443`).
- `config`: only settings a script reads. There is no field type for secrets: a key goes into `input` / `text`, several keys into `list` / `text`, and is stored as plain text. Say that in `subtitle`.
- `description`: what it does, in one sentence.

Every field, limit and the input and output of each script are in [references/host-api.md](references/host-api.md). It is long: read the sections "Script contract", "Host API", "Manifest" and the one for your role.

## 4. Write the scripts

What goes wrong most often:

- `execute` must be a global: write `function execute(input) { … }`. `const execute = …` is not found by the app.
- Calls are synchronous. No `await`, no `.then()`, no `setTimeout`; `fetch(…)` returns the reply itself.
- No `URL`, `URLSearchParams`, `Buffer`, `TextEncoder`, `Intl`, `require`, `import`, `eval`. Pass query values with `fetch(url, { queries: { q: text } })`.
- Return `Response.success(data)` or `Response.error(message, { kind })`, always. Put `return` in front of it.
- An empty result means "the service said there is nothing". A failed request, a wrong key or a page you could not read is an error with the right `kind`, never `[]` or `null`.
- `auth` means "the key or login is wrong", and for a music source the app then stops and asks the user to check its settings. When the plugin has no key, a 401 or 403 is something else: `unavailable` for an item that is gone, `restricted` for one that is there but not for this user, `rateLimited` or `server` for the service.
- Wrap `fetch` in `try` / `catch` and return `{ kind: 'network' }`: an uncaught error looks like a broken plugin.
- Every field of a reply can be missing or have another type. Skip the one bad item, not the whole answer.
- At most 10 requests in one run. Time: 30 s for lyrics and song info, 20 s for music sources (5 s for `music.suggest`), 15 s for translation unless `timeoutSec` says more.
- The app names itself in `User-Agent`. When a service asks every client to say who it is, set your own (`headers: { 'User-Agent': 'MyPlugin/1.0' }`), without anything about the user.
- Never log or return a key, a cookie or what the user typed.
- Shared functions go into another file in `src/`, loaded with `load('common.js')`.

## 5. Check the package

```sh
node <skill>/scripts/check.js my-plugin
```

It applies the rules of the app's installer. Fix every `error`. Read every `warning`: fix it or know why it is harmless.

## 6. Run every script

First with the saved replies, no network needed. Without DNS, the runner treats only localhost and local IP literals as local for HTTP. Use a local IP for offline examples.

```sh
node <skill>/scripts/run.js my-plugin lyrics.search '{"title":"Song","artist":"Singer"}' --fake replies.json --config settings.json
```

`replies.json` is a list; the first entry whose `url` is part of the requested address answers:

```json
[
  { "url": "/search", "status": 429, "headers": { "retry-after": "30" }, "once": true },
  { "url": "/search", "status": 200, "body": { "results": [] } },
  { "url": "/lyrics", "error": "network" }
]
```

`settings.json` holds the settings as the user would save them, for example `{ "apiKey": "test" }`. The input of each script is in the host API reference. For `lyrics.get` it is `run.js my-plugin lyrics.get '{"id":"12345"}'`.

Run each script with: a good reply, nothing found, refused (401 or 403), too many requests (429), a reply that is not what you expect, no network. The tool judges the answer the way the app does and prints what the app would drop or refuse. Exit code 0 means the app takes the whole answer. 1 means it does not: refused, something dropped, an empty answer to `--fake` replies, or a `Response.error`; for an error you meant to get, name its kind with `--expect restricted`. 3 "cannot be checked here" (`Html`, `crypto.js`): do not call that a success.

Then once without `--fake` on the real service, with the user's own key if it needs one. Let the user write the key into a file outside the plugin folder, pass that file with `--config`, and delete it afterwards. `run.js` prints whole addresses: do not repeat a `request:` line that has a key in it.

For `music.stream`, also request the address it returned, with the headers it returned, and look at the first bytes: `run.js` checks the answer, not the audio.

These scripts run the plugin's code in Node without a sandbox: use them on your own plugin or one you have read.

## 7. Pack it

```sh
(cd my-plugin && zip -r ../my-plugin.zip plugin.json src)
node <skill>/scripts/check.js my-plugin.zip
```

Add `icon.png` (PNG, at most 256 × 256 pixels and 64 KiB) if there is one. `plugin.json` has to be at the top of the zip, or inside one single folder.

## 8. Hand it over

Tell the user:

1. Copy the zip to the device, open **Settings › Plugins**, then **More options › Install from file…**.
2. Review the plugin on the install screen, then **Install**.
3. Where it shows up: a music source in **Online**; lyrics and translation in **Settings › Lyrics**, where a lyrics plugin installed from a file has to be switched on first; song info under **Find info** when editing a song; AI chat in the settings of the AI chat.
4. Its settings are on the plugin's own page in **Settings › Plugins**.
5. If something fails, open the plugin's page, then **Log**, and send you what it says.

In Vietnamese the names are **Cài đặt › Plugin**, **Tùy chọn khác › Cài từ tệp…**, **Cài**, **Trực tuyến**, **Cài đặt › Lời bài**, **Tìm thông tin**, **Nhật ký**.

Say plainly what was tried and what was not: which scripts ran on real replies, and that nobody has tried it inside the app until the user has.

For a change to an existing plugin: keep `name` and `author`, raise `version` by 1, do 5 to 7 again. To share it with others: https://hilody.site/plugins/publish/.
