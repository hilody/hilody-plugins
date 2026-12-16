# Changelog

All notable changes to `hilody-plugins` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Lyrics plugins (18)**: NetEase Cloud Music, ZingMP3, NhacCuaTui, Musixmatch, QQ Music, PetitLyrics, Kugou Music, Spotify, J-Lyric, Color Coded Lyrics, LRCLIB, Megalobiz, Vocaloid Lyrics Wiki, Anime Song Lyrics, Kuwo Music, Hợp Âm Chuẩn, Unison, and BiniLyrics.
- **Streaming plugins (13)**: YouTube, Audius, SoundCloud, Bilibili, Radio Browser, ZingMP3, Subsonic / Navidrome, NhacCuaTui, Kuwo Music, NicoNico Douga, Internet Archive, Jamendo Music, and Bandcamp.
- **Translate plugins (6)**: DeepL Translate, Google Translate, Immersive Translate, Edge Translate, Baidu Translate, and Naver Papago Translate.
- **AI Translate plugins (7)**: Gemini, ChatGPT, Claude, DeepSeek, Grok, OpenAI-compatible, and Qwen Translate with custom model support and option subtitles.
- **AI Chat plugins (6)**: Gemini, OpenAI-compatible, DeepSeek, Grok, ChatGPT (Responses API), and Claude (Messages API) with streaming, tool calling, and key rotation.
- **Seekbar skins (24)**: Declarative and Lottie-based custom seekbar skins (`aurora`, `autumn`, `bubble`, `car`, `cassette`, `cat`, `coffee`, `firefly`, `fish`, `flame`, `ghost`, `heartbeat`, `matrix`, `neon`, `notes`, `ocean`, `rainbow`, `rocket`, `runner`, `sakura`, `snail`, `starfall`, `sunset`, and `vinyl`).
- **Streaming capabilities**: Per-tab home scripts, see-all shelf pages, configurable YouTube chart regions (17 regions), full YouTube Music artist pages, and optional embedded lyrics scripts across 7 streaming plugins.
- **Tooling & validation**: `tools/build.py` catalog builder, `tools/check_seekbar.py` (with Lottie validator and hostile fixtures), QuickJS-faithful chat/translate/source test harnesses, and plugin templates in `templates/`.

### Changed
- Rebranded plugin metadata, user agents, and UI copy to use the Hilody name.
- Organized plugin sources by type under `src/<type>/<slug>/` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`, `seekbar`) while keeping flat `dist/<slug>/` outputs.
- Renamed the `source` plugin type to `streaming` and standardized all plugin configs to the 5 supported Hilody config modes.
- Localized UI labels across 10 international streaming plugins to English, and delegated genre color selection to the app.
- Rewrote `README.md` (English) and added `README.vi.md` (Vietnamese) with a compact catalog of all 74 plugins.

### Fixed
- Hardened AI Chat plugins (`claude-chat`, `chatgpt-chat`, `gemini-chat`, `openai-compatible-chat`) for provider blob replay, text separators, stream heartbeats, and error classification.
- Improved streaming metadata quality: cleaner card subtitles, multi-artist handling, sharper cover art selection, and declared artwork host validation.
- Reported missing Bilibili videos as unavailable and forwarded `domand_bid` cookies for NicoNico Douga streams.
- Fixed SoundCloud playlist pagination, YouTube artist/album resolution, and Archive.org classical genre browsing.
- Standardized credential storage to text config fields across plugins.
