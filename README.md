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

### Lyrics (21)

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
| Lyrical Nonsense | None | Multi-version J-Pop, Anime & K-Pop lyrics (Original, Romaji, English) |
| Lyrics.ovh | None | Global plain text lyrics via public JSON API |
| Megalobiz | Optional API key | Synced LRC via public developer API |
| Musixmatch | Optional token | Synced LRC & plain text |
| NetEase Cloud Music | None | Synced LRC & plain text |
| NhacCuaTui | None | Synced LRC & plain text (Vietnamese) |
| PetitLyrics | None | Word-synced & line-synced Japanese LRC |
| QQ Music | None | Synced LRC & plain text |
| Spotify | `sp_dc` cookie | Synced LRC & plain text |
| Unison | None | Open community synced LRC & plain text |
| Uta-Net | None | Japanese lyrics database (J-Pop, Anisong, J-Rock) |
| Vocaloid Lyrics Wiki | None | Vocaloid / CeVIO / Utaite (Japanese, Romaji, English) |
| ZingMP3 | None | Synced LRC (Vietnamese) |

### Streaming (26)

| Plugin | Setup | Notes |
| :--- | :--- | :--- |
| 5sing Kugou | None | Chinese indie, original & cover music (HQ/SQ) |
| ASMR.one | None | ASMR & Drama CD audio archive with folder tracklists |
| Audius | None | MP3 320 kbps, search, explore, genres |
| Bandcamp | None | Indie & electronic discovery, MP3 128 kbps |
| Bilibili | None | DASH AAC audio, search, explore, genres |
| ccMixter | None | Creative Commons remixes, vocals & electronic MP3 |
| Frostedsakura Stash | None | VTuber ASMR & audio archive (OpenList API) |
| Internet Archive | None | Live concerts, classical, podcasts, audiobooks |
| Jamendo Music | None | Independent Creative Commons music, MP3 320 kbps |
| JioSaavn | None | Global, Hindi & international catalog, MP4/AAC 320 kbps & lyrics |
| Koemimi | None | Multilingual voice & ASMR audio clips, M4A |
| Kuwo Music | None | Chinese, Anime & Western catalog, MP3 128/320 kbps |
| LibriVox | None | 20,000+ public domain audiobooks, MP3 64/128 kbps |
| Machu Team | None | Vietnamese mystery, true crime & horror podcasts |
| NhacCuaTui | None | Vietnamese catalog, charts & playlists, MP3 128/320 kbps |
| NicoNico Douga | None | Vocaloid, Utaite & Japanese catalog, HLS AAC 192 kbps |
| Podcasts | None | Global & Vietnamese podcasts via Apple Podcasts directory |
| Radio Browser | None | Global live FM/AM internet radio streams |
| Relisten | None | Live concert recordings from 200+ touring bands, MP3 |
| SoundCloud | None | HLS AAC 160 kbps & MP3, search, explore, genres |
| Subsonic / Navidrome | Server URL & account | Self-hosted Subsonic / Navidrome / Airsonic / Gonic |
| TikTok | None | TikTok audio feeds, categories & search |
| VOV Live | None | Vietnamese VOD audiobooks, stories & radio shows, MP3 |
| YouTube | None | Audio-only streaming, search, discover, regional charts |
| Zing Audio | None | Vietnamese audiobooks (truyện audio) |
| ZingMP3 | None | Vietnamese catalog, charts & playlists, MP3 128 kbps |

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

### Seekbar Skins (28)

<details>
<summary>View all 28 seekbar skins (no code, declarative assets only)</summary>

| Skin | Style |
| :--- | :--- |
| Aurora | Mirrored wave with teal-to-purple glow |
| Aurora Strands | Four glowing teal-to-purple strands pulsing with the music |
| Autumn | Warm autumn colors with drifting maple leaves |
| Bubble | Jade dots with rising bubbles |
| Car | Classic car cruising along a thin track |
| Cassette | Retro cassette tape with spinning reels |
| Cat | Walking cat that curls up to sleep when paused |
| Coffee | Steaming coffee cup gliding across the bar |
| Firefly | Glowing dots with floating fireflies |
| Firefly Strands | Two warm golden strands converging with rising fireflies |
| Fish | Swimming fish riding a gentle wave |
| Flame | Height-colored fire bars with rising sparks |
| Ghost | Cute floating ghost on a wavy track |
| Heartbeat | Rhythmic wave with floating hearts |
| Matrix | Cyberpunk neon-green bars with rising code blocks |
| Nebula Strands | Four per-strand colored waves converging through a glowing star |
| Neon | Pure declarative pink-to-blue glowing bars |
| Notes | Music-reactive wave emitting musical notes |
| Ocean | Deep-blue ocean wave with sea spray particles |
| Rainbow | Multicolor mirrored wave with neon glow |
| Rocket | Spaceship flying across the wave with thruster flames |
| Runner | Stick figure running along a thin track |
| Sakura | Soft pink wave with falling cherry blossom petals |
| Sakura Strands | Three soft-pink silk strands converging with falling petals |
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
