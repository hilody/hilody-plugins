<p align="right">
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

# hilody-plugins

Official plugin repository for [Hilody](https://github.com/hilody/hilody) — covering lyrics sources, audio streaming, lyrics translation, AI chat assistants, and custom seekbar skins.

## Installation

1. Open **Hilody** and go to **Settings › Plugins**.
2. Browse the built-in catalog to install plugins directly, or add this repository's index URL:
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins.json
   ```
3. You can also install any built `.zip` package manually from [`dist/`](./dist/).

## Available Plugins

### Lyrics (18)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| Anime Song Lyrics | None | Anime OP/ED (Romaji, Kanji, English) |
| BiniLyrics | None | Synced LRC & plain text via LyricsPlus |
| Color Coded Lyrics | None | K-Pop & Asian pop (Original, Romanization, English) |
| Hợp Âm Chuẩn | None | Vietnamese lyrics with guitar chords |
| J-Lyric | None | Japanese lyrics (J-Pop, Anisong, Vocaloid) |
| Kugou Music | None | Synced LRC (Chinese & international) |
| Kuwo Music | None | Synced LRC (Chinese & international) |
| LRCLIB | None | Open community synced LRC & plain text database |
| Megalobiz | Optional API key | Synced LRC via public developer API |
| Musixmatch | Optional token | Synced LRC & plain text |
| NetEase Cloud Music | None | Synced LRC & plain text |
| NhacCuaTui | None | Synced LRC & plain text (Vietnamese) |
| PetitLyrics | None | Word-synced & line-synced Japanese LRC |
| QQ Music | None | Synced LRC & plain text |
| Spotify | `sp_dc` cookie | Synced LRC & plain text |
| Unison | None | Open community synced LRC & plain text |
| Vocaloid Lyrics Wiki | None | Vocaloid / CeVIO / Utaite (Japanese, Romaji, English) |
| ZingMP3 | None | Synced LRC (Vietnamese) |

### Streaming (13)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| Audius | None | MP3 320 kbps, search, explore, genres |
| Bandcamp | None | Indie & electronic discovery, MP3 128 kbps |
| Bilibili | None | DASH AAC audio, search, explore, genres |
| Internet Archive | None | Live concerts, classical, podcasts, audiobooks |
| Jamendo Music | None | Independent Creative Commons music, MP3 320 kbps |
| Kuwo Music | None | Chinese, Anime & Western catalog, MP3 128/320 kbps |
| NhacCuaTui | None | Vietnamese catalog, charts & playlists, MP3 128/320 kbps |
| NicoNico Douga | None | Vocaloid, Utaite & Japanese catalog, HLS AAC 192 kbps |
| Radio Browser | None | Global live FM/AM internet radio streams |
| SoundCloud | None | HLS AAC 160 kbps & MP3, search, explore, genres |
| Subsonic / Navidrome | Server URL & account | Self-hosted Subsonic / Navidrome / Airsonic / Gonic |
| YouTube | None | Audio-only streaming, search, discover, regional charts |
| ZingMP3 | None | Vietnamese catalog, charts & playlists, MP3 128 kbps |

### Translate (6)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| Baidu Translate | App ID & Secret | Baidu Translate Open API |
| DeepL Translate | API key | DeepL Free & Pro API |
| Edge Translate | None | Microsoft Edge translation service |
| Google Translate | None | Works out of the box |
| Immersive Translate | User token | Supports multiple engines via Immersive Translate |
| Naver Papago Translate | Client ID & Secret | NAVER Cloud Platform Papago API |

### AI Translate (7)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| ChatGPT Translate | API key | OpenAI API |
| Claude Translate | API key | Anthropic API |
| DeepSeek Translate | API key | DeepSeek API |
| Gemini Translate | API key | Google Gemini API |
| Grok Translate | API key | xAI API |
| OpenAI-compatible Translate | API key & model | OpenRouter, Groq, DeepSeek, or custom endpoint |
| Qwen Translate | API key & model | Alibaba Cloud DashScope API |

### AI Chat (6)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| ChatGPT | API key | OpenAI Responses API with tool support |
| Claude Chat | API key | Anthropic Messages API with tool support |
| DeepSeek Chat | API key | DeepSeek API with thinking mode & tool support |
| Gemini Chat | API key | Google Gemini & Gemma models with tool support |
| Grok Chat | API key | xAI Grok API with tool support |
| OpenAI-compatible | Preset & API key | OpenAI, DeepSeek, OpenRouter, Groq, Gemini, or custom URL |

### Seekbar Skins (24)

<details>
<summary>View all 24 seekbar skins (no code, declarative assets only)</summary>

| Skin | Style |
| :--- | :--- |
| Aurora | Mirrored wave with teal-to-purple glow |
| Autumn | Warm autumn colors with drifting maple leaves |
| Bubble | Jade dots with rising bubbles |
| Car | Classic car cruising along a thin track |
| Cassette | Retro cassette tape with spinning reels |
| Cat | Walking cat that curls up to sleep when paused |
| Coffee | Steaming coffee cup gliding across the bar |
| Firefly | Glowing dots with floating fireflies |
| Fish | Swimming fish riding a gentle wave |
| Flame | Height-colored fire bars with rising sparks |
| Ghost | Cute floating ghost on a wavy track |
| Heartbeat | Rhythmic wave with floating hearts |
| Matrix | Cyberpunk neon-green bars with rising code blocks |
| Neon | Pure declarative pink-to-blue glowing bars |
| Notes | Music-reactive wave emitting musical notes |
| Ocean | Deep-blue ocean wave with sea spray particles |
| Rainbow | Multicolor mirrored wave with neon glow |
| Rocket | Spaceship flying across the wave with thruster flames |
| Runner | Stick figure running along a thin track |
| Sakura | Soft pink wave with falling cherry blossom petals |
| Snail | Crawling snail with a fixed-color trail |
| Starfall | Golden wave with sparkling falling stars |
| Sunset | Red-to-gold sunset hills with warm glow |
| Vinyl | Spinning Lottie vinyl record tinted to your theme |

</details>

## Developing Plugins

Each plugin lives in `src/<type>/<slug>/`, where `<type>` matches `metadata.type` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`, `seekbar`). Built packages are output flat into `dist/<slug>/` alongside the root [`plugins.json`](./plugins.json) index.

```
src/<type>/<slug>/
├── plugin.json    # metadata, scripts, and config schema
├── icon.png       # optional (≤ 256×256, ≤ 64 KB)
└── src/           # plugin scripts (or assets/ for seekbar skins)
```

### Build & Validate

```bash
python3 tools/build.py             # build dist/ packages and update plugins.json
node tools/check.js                # run offline checks (seekbar, ai-chat, translate, subtitle rules)
python3 -I tools/check_seekbar.py  # validate all seekbar skins
```

### Documentation

- **Plugin Development Guide & Templates**: [`templates/README.md`](./templates/README.md)
- **Host API Reference**: [`docs/plugin-host-api.md`](https://github.com/hilody/hilody/blob/main/docs/plugin-host-api.md) in the main Hilody repository

## Disclaimer

Several plugins interact with third-party services through unofficial APIs and are not affiliated with or endorsed by those services. Use them responsibly and in accordance with each provider's terms of service.
