<p align="right">
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

# hilody-plugins

Official content repository for [Hilody](https://github.com/hilody/hilody): plugins, skins and skills.

| Part | Folder | Add to the app | Check |
| :--- | :--- | :--- | :--- |
| Plugins: lyrics, streaming, translation, AI chat, song metadata | [`src/`](./src/), built into [`dist/`](./dist/) | [Installation](#installation) below | `node tools/check.js` |
| Skins: seek bar and lyrics styles | [`skins/`](./skins/README.md) | **Skin store › Repositories**: `https://raw.githubusercontent.com/hilody/hilody-plugins/main/skins/skins.json` | `cd skins && python3 -I tools/check.py && python3 -I tools/test_tools.py` |
| Chat skills: instructions for AI chat | [`chat-skills/`](./chat-skills/) | the **Hilody skill** suggestion, or `https://raw.githubusercontent.com/hilody/hilody-plugins/main/skills.json` | `node tools/check.js` |
| Agent skill for writing plugins | [`skills/hilody-plugin/`](./skills/hilody-plugin/) | not added to the app: give it to your coding agent | `node tools/check.js templates` |

Skins used to live in [hilody/hilody-skins](https://github.com/hilody/hilody-skins); that repository stays for older app versions.

## Installation

1. Open **Hilody** and go to **Settings › Plugins**.
2. Add one or both of these catalogue URLs. Lyrics, translation, AI and metadata plugins (no music sources):
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins-basic.json
   ```
   Music sources (streaming plugins) only:
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins-streaming.json
   ```
   Or everything in one catalogue, instead of the two above:
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins.json
   ```
   Use either the first two addresses or `plugins.json`, never both kinds: the same plugin would show twice, because the app treats a plugin from another catalogue address as a different plugin. If you already added `plugins.json`, add neither of the other two.
3. You can also install any built `.zip` package manually from [`dist/`](./dist/).

## Available Plugins

### Lyrics (21)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| Anime Song Lyrics | None | Anime themes with furigana and separate Romaji when available |
| BiniLyrics | None | LyricsPlus lyrics with line readings when available |
| Color Coded Lyrics | None | Original Asian pop lyrics with Korean, Japanese or Chinese readings |
| Hợp Âm Chuẩn | None | Vietnamese lyrics with guitar chords |
| J-Lyric | None | Japanese lyrics from J-Lyric, with furigana when the page has it |
| Kugou Music | None | Synced LRC with word-by-word times (Chinese & international) |
| Kuwo Music | None | Synced LRC (Chinese & international) |
| LRCLIB | None | Open community synced LRC (word-by-word when available) & plain text database |
| Lyrical Nonsense | None | Original J-Pop and K-Pop lyrics with furigana and separate Romanization |
| Lyrics.ovh | None | Global plain text lyrics via public JSON API |
| Megalobiz | Optional API key | Synced LRC via public developer API |
| Musixmatch | Optional token | Synced LRC (word-by-word when available) & plain text |
| NetEase Cloud Music | None | Synced (word-by-word when available) or plain lyrics with Japanese Romaji |
| NhacCuaTui | None | Synced LRC & plain text (Vietnamese) |
| PetitLyrics | None | Word-synced & line-synced Japanese LRC |
| QQ Music | None | Synced LRC & plain text |
| Spotify | Signed-in account in Hilody, or `sp_dc` cookie | Synced LRC & plain text |
| Unison | None | Community lyrics with inline and Apple TTML readings |
| Uta-Net | None | Japanese lyrics from Uta-Net, with furigana when the page has it |
| Vocaloid Lyrics Wiki | None | Vocaloid, CeVIO and Utaite lyrics with ruby and Romaji |
| ZingMP3 | None | Synced LRC, word-by-word when available (Vietnamese) |

### Streaming (27)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| Apple Music | None | Browse-only Apple Music songs, albums, charts and artists with links to Apple Music |
| ASMR.one | None | ASMR & Drama CD audio archive with folder tracklists |
| Audius | None | MP3 320 kbps, search, explore, genres |
| Bandcamp | None | Indie & electronic discovery, MP3 128 kbps |
| Bilibili | None | DASH AAC audio, search, explore, genres |
| ccMixter | None | Creative Commons remixes, vocals & electronic MP3 |
| Deezer | None | Browse-only preview of Deezer charts, songs, albums, artists and playlists. Developer approval required. |
| Frostedsakura Stash | None | VTuber ASMR & audio archive (OpenList API) |
| Genie | None | Browse-only preview of Genie search, charts, albums and artists. |
| Internet Archive | None | Live concerts, classical, podcasts, audiobooks |
| Jamendo Music | None | Independent Creative Commons music, MP3 320 kbps |
| Jellyfin | HTTPS server and user access token (plain text) | Browse only, requires a newer Hilody. Use a non-admin account and clear the token before changing servers. |
| JioSaavn | None | Global, Hindi & international catalog, MP4/AAC 320 kbps & lyrics |
| Koemimi | None | Multilingual voice & ASMR audio clips, M4A |
| Kuwo Music | None | Chinese, Anime & Western catalog, MP3 320 kbps |
| LibriVox | None | 20,000+ public domain audiobooks, MP3 64/128 kbps |
| Melon | None | Browse-only preview of Melon search, charts, albums and artists. |
| NhacCuaTui | None | Vietnamese catalog, charts & playlists, MP3 128/320 kbps |
| NicoNico Douga | None | Vocaloid, Utaite & Japanese catalog, HLS AAC 192 kbps |
| Podcasts | None | Global & Vietnamese podcasts via Apple Podcasts directory |
| Relisten | None | Live concert recordings from 200+ touring bands, MP3 |
| SoundCloud | None | HLS AAC 160 kbps & MP3, search, explore, genres |
| TikTok | None | TikTok audio feeds, categories & search |
| VOV Live | None | Vietnamese VOD audiobooks, stories & radio shows, MP3 |
| YouTube | None (history, subscriptions and playlists: signed-in account) | Audio-only streaming, search, discover, regional charts, watch history, subscriptions, your playlists |
| YouTube Music | None | Songs, albums, artists, charts, moods & genres, radio, plain lyrics |
| ZingMP3 | None | Vietnamese catalog, charts & playlists, MP3 128 kbps |

Subsonic / Navidrome servers need no plugin: connect them in the app under **Online › Cloud**.

### Translate (8)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| Baidu Translate | App ID & Secret | Baidu Translate Open API |
| DeepL Translate | API key | DeepL Free & Pro API |
| Edge Translate | None | Microsoft Edge translation service |
| Google Translate | None | Works out of the box |
| Immersive Translate | User token | Supports multiple engines via Immersive Translate |
| LibreTranslate | Server URL & optional key | Self-hosted or public LibreTranslate server |
| MyMemory Translate | Optional email | Free public translation API, works out of the box |
| Naver Papago Translate | Client ID & Secret | NAVER Cloud Platform Papago API |

### AI Translate (10)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| ChatGPT Translate | API key | OpenAI API |
| Claude Translate | API key | Anthropic API |
| DeepSeek Translate | API key | DeepSeek API |
| Gemini Translate | API key | Google Gemini API |
| GLM Translate | API key | Zhipu AI / Z.AI GLM API (Intl & China) |
| Grok Translate | API key | xAI API |
| Kimi Translate | API key | Moonshot AI Kimi API (Intl & China) |
| Mistral Translate | API key | Mistral AI API |
| OpenAI-compatible Translate | API key & model | OpenRouter, Groq, DeepSeek, or custom endpoint |
| Qwen Translate | API key & model | Alibaba Cloud DashScope API |

All ten also transliterate Japanese, Chinese and Korean lyrics (romaji with furigana, pinyin, Revised Romanization), in apps that support AI transliteration.

### AI Chat (10)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| ChatGPT | API key | OpenAI Responses API with tool support |
| Claude Chat | API key | Anthropic Messages API with tool support |
| DeepSeek Chat | API key | DeepSeek API with thinking mode & tool support |
| Gemini Chat | API key | Google Gemini & Gemma models with tool support |
| GLM Chat | API key | Zhipu AI / Z.AI GLM API with tool support (Intl & China) |
| Grok Chat | API key | xAI Grok API with tool support |
| Kimi Chat | API key | Moonshot AI Kimi API with thinking & tool support (Intl & China) |
| Mistral Chat | API key | Mistral AI API with tool support |
| OpenAI-compatible | Preset & API key | OpenAI, DeepSeek, OpenRouter, Groq, Gemini, or custom URL |
| Qwen Chat | API key | Alibaba Cloud DashScope Qwen API with tool support (Intl & China) |

### Metadata (15)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| Bugs | None | Korean catalog; unofficial API |
| Deezer Info | None | Experimental Deezer credits and album artwork. Developer approval required. |
| Genie Info | None | Experimental Genie search with album, duration and release date when available. |
| iTunes | None | Apple's iTunes Search API: album, date, track numbers |
| JioSaavn Info | None | Experimental JioSaavn song credits, album, year and duration. Requires service permission. |
| KuGou | None | Chinese catalog; unofficial API, no dates or track numbers |
| LRCLIB Info | None | Title, artist, album and duration via LRCLIB v2 beta |
| Melon Info | None | Experimental Melon search with album, duration and release date when available. |
| MusicBrainz | None | Open music database: album, date, track numbers |
| NetEase Cloud Music | None | Unofficial web API: album, date, track numbers |
| TheAudioDB | None | Needs the artist; album, disc and track numbers |
| TouhouDB | None | Touhou arrangements |
| UtaiteDB | None | Utaite covers |
| VocaDB | None | Vocaloid songs |
| ZingMP3 | None | Vietnamese catalog; unofficial web API |

## Developing Plugins

**Not in the store for now.** Deezer, Genie, Jellyfin and Melon are built but left out of the catalogues (`HIDDEN` in `tools/build.py`) until the app can play their songs from another source. A source without `music.stream` is view only; `tools/checks/catalog/plugin_rules.js` holds the list of the sources meant to be view only. See the [integration report](CATALOGUE-TRIAL.md) before distributing any preview.

Each plugin lives in `src/<folder>/<slug>/` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`, `metadata`). The folder only sorts the sources; what a plugin is comes from its script names (`music.search`, `lyrics.get`, …), and `tools/checks/catalog/folders.json` says which ones each folder needs. Built packages are output flat into `dist/<slug>/` alongside three root catalogues: [`plugins.json`](./plugins.json) (everything), [`plugins-basic.json`](./plugins-basic.json) (all but music sources) and [`plugins-streaming.json`](./plugins-streaming.json) (music sources only).

[`suggested-repos.json`](./suggested-repos.json) is the list the app shows as "Suggested". It is edited by hand, holds only repositories without music sources, and must stay at this address; `node tools/check.js` checks it.

```
src/<type>/<slug>/
├── plugin.json    # metadata, scripts, and config schema
├── icon.png       # optional (≤ 256×256, ≤ 64 KB)
└── src/           # plugin scripts
```

### Build & Validate

```bash
python3 tools/build.py             # build dist/ packages and the three catalogues
node tools/check.js                # every offline check
node tools/check.js plugin <slug>  # the contract rules for one plugin
```

`check.js plugin` also runs every script of the plugin with the saved replies in `tools/fixtures/<slug>/contract.json`; the format is at the top of `tools/checks/catalog/sample_runs.js`.

`build.py` stops, and names them, when a plugin is still in the old form (`metadata.type`, one-word script names): a catalogue never holds both.

Beyond what the app asks, `tools/harness/validate_source_output.js` holds the music sources to stricter rules: `music.home` answers without a request with tabs only; every section has a known `layout` and its own items; no `rank` beside `sections`; no empty, oversized or repeated `next`; a detail page has at least one card; `hasLyrics` is `true` on track cards only; genres have unique `input` and no `color`; source lyrics are `null`, `{"instrumental": true}` or `{data, type?}` with `lrc` / `txt`, no BOM or `\r`.

### Chat skills (`skills.json`)

A chat skill is one text file of instructions for AI chat, `chat-skills/<id>/SKILL.md` (`skills/` is something else: the agent skill for writing plugins). `python3 tools/build.py` writes [`skills.json`](./skills.json) from those files and `node tools/check.js` checks both. To publish your own, put the same layout in your repository:

```json
{
  "metadata": { "name": "My skills", "author": "me" },
  "data": [],
  "skills": [
    {
      "id": "running-playlist", "schema": 1, "version": 1,
      "name": "Music for a run", "author": "me",
      "description": "Makes a playlist as long as your run",
      "tools": ["search_library", "get_track_info", "create_playlist"],
      "path": "chat-skills/running-playlist/SKILL.md",
      "size": 1480, "sha256": "<64 hex characters>"
    }
  ]
}
```

| Field | Rule |
| :--- | :--- |
| `id` | required, `a-z 0-9 _ -`, at most 64, unique; the folder name and the `name` in the file |
| `schema` | required, `1` |
| `version` | required, 1 to 1000000; raise it on every change, or installed copies never update |
| `name` | required, 1 to 40 characters; `hilody-display-name` in the file |
| `description` | required, 1 to 1024 characters |
| `author` | optional, at most 80 characters |
| `tools` | required, at most 64 names, the same as `allowed-tools` in the file; `[]` when the file says `hilody-tools: "none"` |
| `path` | required, address of the `SKILL.md` |
| `size`, `sha256` | required, of the exact bytes of the file (at most 64 KiB) |

Two common mistakes: `data` must always be there (`[]` when you publish no plugins), and the tool list must always be declared, even when it is empty.

### Documentation

- **Agent skill for writing plugins**: [`skills/hilody-plugin/`](./skills/hilody-plugin/): starter plugins for every kind, a checker and a runner; people can follow its [`SKILL.md`](./skills/hilody-plugin/SKILL.md) as well
- **Host API Reference**: [`docs/plugin-host-api.md`](https://github.com/hilody/hilody/blob/main/docs/plugin-host-api.md) in the main Hilody repository

## License

[MIT](./LICENSE). The names and logos of third-party services, including those in plugin icons, belong to their owners and are not covered by that license.

## Disclaimer

Several plugins interact with third-party services through unofficial APIs and are not affiliated with or endorsed by those services. Use them responsibly and in accordance with each provider's terms of service.
