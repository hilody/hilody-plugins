# Changelog

All notable changes to `hilody-plugins` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- **New plugin contract (checker and tools; the plugins follow).** Scripts are named `role.verb` and `metadata.type` and `metadata.hosts` are gone; `usesAi` marks AI plugins; each answer has one form; `cacheStorage` and the error kinds `restricted` and `live` are new; ids may be 256 code points and links 2048 characters. Catalogues list `scripts`. `node tools/check.js plugin <slug>` checks one plugin, running each of its scripts with the saved replies in `tools/fixtures/<slug>/contract.json`.
- **One content repository**: the skins of `hilody-skins` now live in `skins/`, with their history. Skin catalogue: `https://raw.githubusercontent.com/hilody/hilody-plugins/main/skins/skins.json`; the suggested repositories point there.
- **License**: the repository and every official skin are MIT (skins were `CC0-1.0`); every skin goes up one version.
- **Lyrics.ovh v4, Kuwo v7, BiniLyrics v7, Color Coded Lyrics v8, NetEase v11, Musixmatch v10, ZingMP3 v8, NhacCuaTui v8, Lyrical Nonsense v4** — Lyrics search results now include cover art when available.
- **Audius v21** — Search also shows playlists and artists, each with its own “see all”.
- **SoundCloud v28** — Search also shows playlists and albums, and artists, each with its own “see all”.
- **ZingMP3 v22** — Search also shows playlists and albums, and artists, each with its own “see all”.
- **Bilibili v20** — Search also shows creators, with their own “see all”.
- **Bandcamp v16** — Search results are split into tracks, albums, and artists or labels.
- **Podcasts v7** — Shows and episodes in search each have their own “see all”.
- **JioSaavn v4, LibriVox v4, NhacCuaTui v21, Relisten v3, VOV Live v3** and the plugins above — Each search filter now says what it lists (songs, albums, artists or playlists), for newer Hilody versions.

### Fixed
- **YouTube v43, YouTube Music v5, Bilibili v22, NhacCuaTui v22** — Changing the audio quality applies to songs played before, instead of after up to 30 minutes.
- **SoundCloud, Audius, ZingMP3, Bilibili** — A slow playlist, artist or creator search no longer holds back the songs for more than 3 seconds. On SoundCloud, the very first search shows songs only, while it gets connected.
- **Internet Archive v16** — Song lengths are right (4:03 no longer shows as 0:04), and each song is listed once instead of once per file format.
- **YouTube v40, YouTube Music v3** — Songs no longer fail with error 403 at random: YouTube refuses the audio of some anonymous visitors, so the plugin checks the link and takes another visitor. Songs also start with less data.
- **Spotify v10** — Finds songs again: Spotify's public API answers every web sign-in with “too many requests”, so the plugin now searches the way the web player does.
- **Kuwo Music v20** — A song opened from a link shows its name, artist and cover instead of its number.
- **NhacCuaTui v19** — Artist pages show the artist's own name and picture, also for artists without songs.
- **YouTube v42, YouTube Music v4** — When the top result is the only artist, playlist or album found, the app still knows how to list more of them.
- **SoundCloud v28** — Songs whose upload failed at SoundCloud, which can never play, are no longer listed.
- **SoundCloud v27** — The oldest songs, whose ID has fewer than five digits, play again.
- **Failed loads** (Audius, Bilibili, Jamendo, Kuwo, NhacCuaTui, SoundCloud, YouTube, ZingMP3, Color Coded Lyrics, J-Lyric, PetitLyrics) now show an error instead of an empty page or "no lyrics".
- **Detail pages** — Kuwo related tracks and Bilibili artists are looked up by ID; Bandcamp artist pages opened from a card list that artist's tracks and albums.
- **Accounts and keys** — Spotify keeps only a hash of the `sp_dc` cookie and reports a bad one as a sign-in error; Musixmatch no longer saves the shared token and reports a refused user token; DeepL moves on to the next key.
- **AI chat and translate** — Gemini keeps a long thinking answer alive; OpenAI-compatible chat refuses models that run their own tools; Claude and Google Translate show the failure that matters when several keys fail; the Google Cloud key goes in a header, not the address.
- **Immersive Translate** reports a missing translation instead of showing the original line.

### Removed
- **AI Chat and AI Translate models the providers switched off**: Claude 3 aliases, `deepseek-chat` / `deepseek-reasoner`, Gemini 4 Argon and Gemini 2.5 Flash / Pro, GPT-5 and GPT-5 mini, Kimi K2 and Moonshot v1, Magistral, Qwen Turbo, QwQ, Qwen3 235B, Qwen 2.5 and Qwen MT Turbo. Qwen MT Plus is gone too: it does not take the instructions the plugin sends. Where a saved choice reaches the plugin it runs on the replacement; otherwise the default.
- **Zing Audio**, **Machu Team** — no longer offered; installed copies keep working without updates.
- **Radio Browser** — almost no station could play: the app only streams from hosts a plugin lists, and every station has its own server.
- **Subsonic / Navidrome** — a home server could not be searched or played through the plugin. Connect it in the app under **Online › Cloud** instead.
- **5sing Kugou** — nothing could be found: the search server has no valid https certificate, and the app only calls https.

### Added
- **Apple Music v1** — Browse-only songs and albums charts, three-way search, album and artist pages, with 600×600 artwork and links back to Apple Music.
- **YouTube v41** — A Playlists tab for the signed-in account. The account tabs (History, Subscriptions, Playlists) now come before New Releases.
- **Line-by-line lyrics are declared** — 17 plugins that return timed lyrics say so (`lyrics.synced`), so the plugin page of the next app version lists “Line by line” next to “Word by word”: BiniLyrics, Kugou, Kuwo, LRCLIB, Megalobiz, Musixmatch, NetEase, NhacCuaTui, PetitLyrics, QQ Music, Spotify, Unison and ZingMP3 lyrics, and the lyrics of the ASMR.one, Kuwo, NhacCuaTui and ZingMP3 sources.
- **YouTube v40** — Two new tabs, History and Subscriptions, for the account signed in inside Hilody. They appear after you turn on "Use the signed-in account" on the plugin page; the plugin now opens m.youtube.com in the app.
- **Spotify v9** — can use the account signed in inside Hilody: turn on "Use the signed-in account" on the plugin page. With it off, the `sp_dc` cookie works as before.
- **YouTube Music** — a music source of its own, next to YouTube: search by songs, videos, albums, artists and playlists, charts for 17 regions, moods and genres, radio, lyrics and `music.youtube.com` links.
- **New models**: GPT-6.3 Astra (and in ChatGPT Translate GPT-6.2 Sol, 6.2 Astra, 5.2), Claude Opus 5.6 and Sonnet 5.6, Gemini Helium and 4 Neon, Kimi K3.2 Flash (the new default), K3.1 Pro and K3, GLM-5.4, 5.3, 5.3 Flash, 4.7 and 4.7 Flash, Mistral 5 Flash and Nano, Qwen 3.8 Flash, 3.7 Plus and 4 Max.
- **Web page for AI plugins**: every AI Chat and AI Translate plugin except the OpenAI-compatible ones names the provider's chat site; the app asks for permission again because of the new host.
- **Chat skills** — `skills.json` lists four instruction files for AI chat in `chat-skills/`: running playlist, English through lyrics, duplicate clean-up and queue continuation.
- **Open in app** — plugins whose service has a website declare it (`webPage`). Music sources offer themselves only on links they can open; SoundCloud also opens `www.` and `m.` links, YouTube opens `/live/` links. Some lyrics, metadata and translate plugins list one more host for this, so the app asks before updating them.
- **Two more catalogues** — `plugins-basic.json` (everything but music sources) and `plugins-streaming.json` (music sources only); `plugins.json` stays as it was.
- **Suggested repositories** — `suggested-repos.json` lists the repositories the app suggests, none with music sources.
- **AI transliteration**: all 10 AI Translate plugins add a `romanize` script for Japanese (romaji and furigana), Chinese (pinyin) and Korean lyrics.
- **Lyrics plugins (21)**: Anime Song Lyrics, BiniLyrics, Color Coded Lyrics, Hợp Âm Chuẩn, J-Lyric, Kugou Music, Kuwo Music, LRCLIB, Lyrical Nonsense, Lyrics.ovh, Megalobiz, Musixmatch, NetEase Cloud Music, NhacCuaTui, PetitLyrics, QQ Music, Spotify, Unison, Uta-Net, Vocaloid Lyrics Wiki, and ZingMP3.
- **Streaming plugins (26)**: 5sing Kugou, ASMR.one, Audius, Bandcamp, Bilibili, ccMixter, Frostedsakura Stash, Internet Archive, Jamendo Music, JioSaavn, Koemimi, Kuwo Music, LibriVox, Machu Team, NhacCuaTui, NicoNico Douga, Podcasts, Radio Browser, Relisten, SoundCloud, Subsonic / Navidrome, TikTok, VOV Live, YouTube, Zing Audio, and ZingMP3.
- **Translate plugins (8)**: Baidu Translate, DeepL Translate, Edge Translate, Google Translate, Immersive Translate, LibreTranslate, MyMemory Translate, and Naver Papago Translate.
- **AI Translate plugins (10)**: ChatGPT, Claude, DeepSeek, Gemini, GLM, Grok, Kimi, Mistral, OpenAI-compatible, and Qwen Translate with custom model support and option subtitles.
- **AI Chat plugins (10)**: ChatGPT (Responses API), Claude (Messages API), DeepSeek, Gemini, GLM, Grok, Kimi, Mistral, OpenAI-compatible, and Qwen Chat with streaming, tool calling, and key rotation.
- **Streaming capabilities**: Per-tab home scripts, see-all shelf pages, configurable YouTube chart regions (17 regions), full YouTube Music artist pages, and optional embedded lyrics scripts across 9 streaming plugins.
- **Tooling & validation**: `tools/build.py` catalog builder, QuickJS-faithful chat/translate/source test harnesses, and plugin templates in `templates/`.

### Changed
- **Color Coded Lyrics v5** — Return the original lyrics with a separate romanization; the section option and the English translation are gone. English originals still show.
- **Lyrical Nonsense v2** — Return the original lyrics with furigana and separate Romaji; the section option and the English translation are gone.
- **J-Lyric v5** — Read furigana when the page has it.
- **Uta-Net v2** — Read furigana when the page has it.
- **Vocaloid Lyrics Wiki v3** — Return the original lyrics with furigana and Romaji paired by row; the section option and the English translation are gone.
- **Anime Song Lyrics v3** — Return the original lyrics with furigana and separate Romaji; the section option and the English translation are gone.
- **Unison v2** — Return transliterations, also for lyrics delivered with search results.
- **BiniLyrics v2** — Include transliterations in lyrics and inline search results.
- **Unison v4** — Keep word-by-word times from TTML and enhanced LRC.
- **BiniLyrics v4** — Keep word-by-word times in synced lyrics.
- **LRCLIB v5** — Add word-by-word times from Lyricsfile on lines that match the synced lyrics.
- **ZingMP3 v5** — Add word-by-word times on lines that match the timed sentences.
- **NetEase Cloud Music v8** — Add word-by-word times from YRC on lines that match the synced lyrics, using one extra request.
- **Musixmatch v6** — Add word-by-word times from richsync on lines that match the synced lyrics.
- **Kugou Music v5** — Add word-by-word times from KRC to synced lyrics; one extra request per song.
- **NetEase Cloud Music v7** — Request Japanese Romaji and normalize LRC timestamps.
- Rebranded plugin metadata, user agents, and UI copy to Hilody.
- Organized plugin sources by type under `src/<type>/<slug>/` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`) while keeping flat `dist/<slug>/` outputs.
- Renamed the `source` plugin type to `streaming` and standardized all plugin configs to the 5 supported Hilody config modes.
- Localized UI labels across 10 international streaming plugins to English, and delegated genre color selection to the app.
- Rewrote `README.md` (English) and added `README.vi.md` (Vietnamese) with a compact catalog of all 75 plugins.

### Removed
- Removed `seekbar` plugins (moved to [hilody/hilody-skins](https://github.com/hilody/hilody-skins)).

### Fixed
- **AI Translate**: Kimi K2/K3 no longer get a temperature they refuse; GLM and Qwen turn off thinking where they can; Gemini 3.8 Flash gets `low` instead of the refused `minimal`; Claude moves to the next key when an account has no credit.
- **Google Translate**: tries the other free host when one fails, and translates Chinese left inside a line.
- **LibriVox** — a book by three or more authors names and links each one.
- **JioSaavn** — a long artist list no longer loses its links.
- **Internet Archive** — each creator is listed as its own artist; long creator lists, links and translator notes no longer end up in the artist name.
- **ASMR.one** — each voice actor of a work is listed as an artist of its own.
- **ZingMP3** — playlists and albums with several artists list each one, so each name opens its own page.
- **Kuwo** — a song by several artists lists each one, each with their own page; before, `周杰伦&费玉清` was one artist. An artist page shows that artist's songs instead of a text search for their number.
- **Kuwo** — an album page opens that album; before, its ID was searched as text and another album came up.
- **NhacCuaTui** — songs, playlists and albums with several artists list each one, so each name opens its own page.
- **YouTube** — a song by several artists lists each one with their own channel, so each name opens its own page.
- **Kuwo Music v16** — Songs Kuwo lets everyone hear play again, over https. The rest are skipped as unavailable instead of playing an 11-second notice.
- **Machu Team v3** — Stories open with their parts, and each part plays.
- **Bilibili v17** — Picking part 2 or later of a video plays that part; `av` links open. Short `b23.tv` codes are no longer claimed.
- **Frostedsakura Stash v5** — Folders with many subfolders open with the tracks read so far; a server error is shown instead of an empty album.
- **ASMR.one v4** — Subtitles show as timed lyrics, also WebVTT and SRT.
- **TikTok v3** — Browsed tracks are remembered, so they play when TikTok hides the video page; long descriptions are cut instead of dropping the track.
- **Podcasts v6**, **Zing Audio v5**, **TikTok v3** — Errors say what went wrong instead of "no results" or "busy".
- **Internet Archive v13**, **Bandcamp v13**, **Jamendo Music v14**, **NicoNico Douga v17** — Search suggestions appear.
- **Machu Team**, **Frostedsakura Stash**, **TikTok**, **Zing Audio**, **ASMR.one**, **Jamendo Music**, **ccMixter v2** — A search or tab without a result says so instead of failing.
- **Naver Papago v6**, **MyMemory v3** — A wrong key, a used-up quota or too many requests is reported as such.
- **Qwen Translate v6** — A custom address works.
- **LRCLIB, Megalobiz, Naver Papago Translate** — Packages no longer carry an old copy of themselves inside; each version goes up by one.
- **BiniLyrics v3, Lyrics.ovh v2, Unison v3** — Never report the song's own duration as the length of the found lyrics; it is left out when the source does not give one. BiniLyrics direct lookups also return the title and artist the service gave.
- Hardened AI Chat plugins (`claude-chat`, `chatgpt-chat`, `gemini-chat`, `openai-compatible-chat`) for provider blob replay, text separators, stream heartbeats, and error classification.
- Improved streaming metadata quality: cleaner card subtitles, multi-artist handling, sharper cover art selection, and declared artwork host validation.
- Reported missing Bilibili videos as unavailable and forwarded `domand_bid` cookies for NicoNico Douga streams.
- Fixed SoundCloud playlist pagination, YouTube artist/album resolution, and Archive.org classical genre browsing.
- Standardized credential storage to text config fields across plugins.
