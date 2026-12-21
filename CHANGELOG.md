# Changelog

All notable changes to `hilody-plugins` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Lyrics plugins (21)**: Anime Song Lyrics, BiniLyrics, Color Coded Lyrics, Hợp Âm Chuẩn, J-Lyric, Kugou Music, Kuwo Music, LRCLIB, Lyrical Nonsense, Lyrics.ovh, Megalobiz, Musixmatch, NetEase Cloud Music, NhacCuaTui, PetitLyrics, QQ Music, Spotify, Unison, Uta-Net, Vocaloid Lyrics Wiki, and ZingMP3.
- **Streaming plugins (26)**: 5sing Kugou, ASMR.one, Audius, Bandcamp, Bilibili, ccMixter, Frostedsakura Stash, Internet Archive, Jamendo Music, JioSaavn, Koemimi, Kuwo Music, LibriVox, Machu Team, NhacCuaTui, NicoNico Douga, Podcasts, Radio Browser, Relisten, SoundCloud, Subsonic / Navidrome, TikTok, VOV Live, YouTube, Zing Audio, and ZingMP3.
- **Translate plugins (8)**: Baidu Translate, DeepL Translate, Edge Translate, Google Translate, Immersive Translate, LibreTranslate, MyMemory Translate, and Naver Papago Translate.
- **AI Translate plugins (10)**: ChatGPT, Claude, DeepSeek, Gemini, GLM, Grok, Kimi, Mistral, OpenAI-compatible, and Qwen Translate with custom model support and option subtitles.
- **AI Chat plugins (10)**: ChatGPT (Responses API), Claude (Messages API), DeepSeek, Gemini, GLM, Grok, Kimi, Mistral, OpenAI-compatible, and Qwen Chat with streaming, tool calling, and key rotation.
- **Streaming capabilities**: Per-tab home scripts, see-all shelf pages, configurable YouTube chart regions (17 regions), full YouTube Music artist pages, and optional embedded lyrics scripts across 9 streaming plugins.
- **Tooling & validation**: `tools/build.py` catalog builder, QuickJS-faithful chat/translate/source test harnesses, and plugin templates in `templates/`.

### Changed
- **Color Coded Lyrics v5** — Identify reading language from the original section.
- **Lyrical Nonsense v2** — Preserve ruby and return Romaji separately from original lyrics.
- **J-Lyric v5** — Preserve furigana in Japanese lyrics.
- **Uta-Net v2** — Extract furigana from the lyrics DOM.
- **Vocaloid Lyrics Wiki v3** — Pair Romaji by table row and preserve ruby templates.
- **Anime Song Lyrics v3** — Separate Romaji from original lyrics and retire section selection.
- **Unison v2** — Read inline and keyed Apple TTML transliterations.
- **BiniLyrics v2** — Include transliterations in lyrics and inline search results.
- **NetEase Cloud Music v7** — Request Japanese Romaji and normalize LRC timestamps.
- Rebranded plugin metadata, user agents, and UI copy to Hilody.
- Organized plugin sources by type under `src/<type>/<slug>/` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`) while keeping flat `dist/<slug>/` outputs.
- Renamed the `source` plugin type to `streaming` and standardized all plugin configs to the 5 supported Hilody config modes.
- Localized UI labels across 10 international streaming plugins to English, and delegated genre color selection to the app.
- Rewrote `README.md` (English) and added `README.vi.md` (Vietnamese) with a compact catalog of all 75 plugins.

### Removed
- Removed `seekbar` plugins (moved to [hilody/hilody-skins](https://github.com/hilody/hilody-skins)).

### Fixed
- Hardened AI Chat plugins (`claude-chat`, `chatgpt-chat`, `gemini-chat`, `openai-compatible-chat`) for provider blob replay, text separators, stream heartbeats, and error classification.
- Improved streaming metadata quality: cleaner card subtitles, multi-artist handling, sharper cover art selection, and declared artwork host validation.
- Reported missing Bilibili videos as unavailable and forwarded `domand_bid` cookies for NicoNico Douga streams.
- Fixed SoundCloud playlist pagination, YouTube artist/album resolution, and Archive.org classical genre browsing.
- Standardized credential storage to text config fields across plugins.
