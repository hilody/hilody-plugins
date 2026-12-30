<p align="right">
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

# hilody-plugins

Kho nội dung chính thức của [Hilody](https://github.com/hilody/hilody): plugin, skin và skill.

| Phần | Thư mục | Thêm vào app | Chạy kiểm |
| :--- | :--- | :--- | :--- |
| Plugin: lời bài hát, phát nhạc, dịch, chat AI, thông tin bài | [`src/`](./src/), đóng gói vào [`dist/`](./dist/) | mục cài đặt bên dưới | `node tools/check.js` |
| Skin: kiểu thanh tua và lời bài hát | [`skins/`](./skins/README.vi.md) | **Cửa hàng skin › Kho**: `https://raw.githubusercontent.com/hilody/hilody-plugins/main/skins/skins.json` | `cd skins && python3 -I tools/check.py && python3 -I tools/test_tools.py` |
| Skill cho chat: lời dặn dùng lại cho Trò chuyện AI | [`chat-skills/`](./chat-skills/) | gợi ý **Hilody skill**, hoặc `https://raw.githubusercontent.com/hilody/hilody-plugins/main/skills.json` | `node tools/check.js` |
| Skill cho agent viết plugin | [`skills/hilody-plugin/`](./skills/hilody-plugin/) | không thêm vào app: đưa cho agent viết mã | `node tools/check.js templates` |

Trước đây skin nằm ở [hilody/hilody-skins](https://github.com/hilody/hilody-skins); kho đó được giữ cho bản app cũ.

## Cài đặt

1. Mở **Hilody** và vào **Cài đặt › Plugin**.
2. Thêm một hoặc cả hai đường dẫn danh mục dưới đây. Plugin lời bài hát, dịch, AI và metadata (không có nguồn nhạc):
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins-basic.json
   ```
   Chỉ nguồn nhạc (plugin streaming):
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins-streaming.json
   ```
   Hoặc tất cả trong một danh mục, dùng thay cho hai địa chỉ trên:
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins.json
   ```
   Chỉ dùng hai địa chỉ đầu, hoặc chỉ dùng `plugins.json`, đừng thêm cả hai kiểu: cùng một plugin sẽ hiện hai lần, vì ứng dụng coi plugin từ địa chỉ danh mục khác là một plugin khác. Nếu bạn đã thêm `plugins.json` thì đừng thêm hai danh mục kia.
3. Bạn cũng có thể cài thủ công từng gói `.zip` đã đóng gói trong thư mục [`dist/`](./dist/).

## Danh sách Plugin

### Lời bài hát — Lyrics (21)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| Anime Song Lyrics | Không | Nhạc anime kèm furigana và Romaji riêng khi có |
| BiniLyrics | Không | Lời LyricsPlus kèm phiên âm theo dòng nếu có |
| Color Coded Lyrics | Không | Lời gốc nhạc châu Á kèm phiên âm tiếng Hàn, Nhật hoặc Trung |
| Hợp Âm Chuẩn | Không | Lời bài hát tiếng Việt kèm hợp âm guitar |
| J-Lyric | Không | Lời Nhật từ J-Lyric, kèm furigana khi trang có |
| Kugou Music | Không | Lời đồng bộ LRC có mốc từng chữ (nhạc Hoa & quốc tế) |
| Kuwo Music | Không | Lời đồng bộ LRC (nhạc Hoa & quốc tế) |
| LRCLIB | Không | Kho lời đồng bộ LRC (từng chữ nếu có) & văn bản mở của cộng đồng |
| Lyrical Nonsense | Không | Lời gốc J-Pop và K-Pop kèm furigana và phiên âm riêng |
| Lyrics.ovh | Không | Lời bài hát quốc tế qua JSON API công khai |
| Megalobiz | API key (tuỳ chọn) | Lời đồng bộ LRC qua API công khai |
| Musixmatch | Token (tuỳ chọn) | Lời đồng bộ LRC (từng chữ nếu có) & văn bản |
| NetEase Cloud Music | Không | Lời đồng bộ (từng chữ nếu có) hoặc văn bản kèm Romaji tiếng Nhật |
| NhacCuaTui | Không | Lời đồng bộ LRC & văn bản (nhạc Việt) |
| PetitLyrics | Không | Lời đồng bộ từng từ/từng dòng cho nhạc Nhật |
| QQ Music | Không | Lời đồng bộ LRC & văn bản |
| Spotify | Tài khoản đã đăng nhập trong Hilody, hoặc cookie `sp_dc` | Lời đồng bộ LRC & văn bản |
| Unison | Không | Lời cộng đồng kèm phiên âm TTML trong dòng hoặc phần đầu |
| Uta-Net | Không | Lời Nhật từ Uta-Net, kèm furigana khi trang có |
| Vocaloid Lyrics Wiki | Không | Lời Vocaloid, CeVIO và Utaite kèm furigana và Romaji |
| ZingMP3 | Không | Lời đồng bộ LRC, từng chữ nếu có (nhạc Việt) |

### Phát nhạc trực tuyến — Streaming (28)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| ASMR.one | Không | Kho ASMR & Drama CD kèm danh sách thư mục |
| Audius | Không | MP3 320 kbps, tìm kiếm, khám phá, thể loại |
| Bandcamp | Không | Khám phá nhạc Indie & điện tử, MP3 128 kbps |
| Bilibili | Không | Âm thanh DASH AAC, tìm kiếm, khám phá, thể loại |
| ccMixter | Không | Nhạc Creative Commons, remix & điện tử, MP3 trực tiếp |
| Deezer | Không | Bản thử nghiệm chỉ xem bảng xếp hạng, bài hát, album, nghệ sĩ và danh sách phát. Cần Deezer phê duyệt. |
| Frostedsakura Stash | Không | Kho VTuber ASMR & audio (OpenList API) |
| Genie | Không | Bản thử nghiệm chỉ xem, có tìm kiếm, bảng xếp hạng, album và nghệ sĩ. |
| Internet Archive | Không | Bản thu lịch sử, hòa nhạc, nhạc cổ điển, podcast, sách nói |
| Jamendo Music | Không | Nhạc độc lập Creative Commons, MP3 320 kbps |
| Jellyfin | Máy chủ HTTPS và token người dùng (lưu dạng văn bản) | Chỉ xem, cần Hilody mới hơn. Dùng tài khoản không có quyền quản trị và xoá token trước khi đổi máy chủ. |
| JioSaavn | Không | Kho nhạc quốc tế, US-UK, K-Pop & Ấn Độ, MP4/AAC 320 kbps & lời bài hát |
| Koemimi | Không | Kho audio giọng nói & ASMR đa ngôn ngữ, M4A |
| Kuwo Music | Không | Nhạc Hoa, Anime & Âu Mỹ, MP3 320 kbps |
| LibriVox | Không | Hơn 20.000 sách nói miền công cộng miễn phí, MP3 64/128 kbps |
| Machu Team | Không | Podcast trinh thám, kinh dị & bình phim tiếng Việt |
| Melon | Không | Bản thử nghiệm chỉ xem, có tìm kiếm, bảng xếp hạng, album và nghệ sĩ. |
| NhacCuaTui | Không | Nhạc Việt, bảng xếp hạng & playlist, MP3 128/320 kbps |
| NicoNico Douga | Không | Vocaloid, Utaite & nhạc Nhật, HLS AAC 192 kbps |
| Podcasts | Không | Podcast toàn cầu & Việt Nam qua danh mục Apple Podcasts |
| Relisten | Không | Kho thu âm hòa nhạc live của hơn 200 ban nhạc, MP3 |
| SoundCloud | Không | HLS AAC 160 kbps & MP3, tìm kiếm, khám phá, thể loại |
| TikTok | Không | Khám phá & tìm kiếm âm thanh TikTok theo danh mục |
| VOV Live | Không | Sách nói, Đọc truyện đêm khuya & podcast VOD của VOV, MP3 |
| YouTube | Không (Đã xem, Đăng ký và Playlist: tài khoản đã đăng nhập) | Phát âm thanh từ YouTube, tìm kiếm, khám phá, bảng xếp hạng, video đã xem, kênh đăng ký, playlist của bạn |
| YouTube Music | Không | Bài hát, album, nghệ sĩ, bảng xếp hạng, tâm trạng & thể loại, radio, lời thường |
| Zing Audio | Không | Kho truyện audio & sách nói tiếng Việt |
| ZingMP3 | Không | Nhạc Việt, bảng xếp hạng & playlist, MP3 128 kbps |

Máy chủ Subsonic / Navidrome không cần plugin: kết nối ngay trong app ở **Trực tuyến › Cloud**.

### Dịch lời — Translate (8)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| Baidu Translate | App ID & Secret | API dịch thuật của Baidu |
| DeepL Translate | API key | DeepL Free & Pro API |
| Edge Translate | Không | Dịch vụ dịch thuật của Microsoft Edge |
| Google Translate | Không | Dùng ngay không cần cấu hình |
| Immersive Translate | User token | Hỗ trợ nhiều engine qua Immersive Translate |
| LibreTranslate | URL server & key (tuỳ chọn) | Máy chủ LibreTranslate tự host hoặc công khai |
| MyMemory Translate | Email (tuỳ chọn) | API dịch công khai miễn phí, dùng ngay không cần key |
| Naver Papago Translate | Client ID & Secret | Papago API trên NAVER Cloud Platform |

### Dịch lời bằng AI — AI Translate (10)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| ChatGPT Translate | API key | OpenAI API |
| Claude Translate | API key | Anthropic API |
| DeepSeek Translate | API key | DeepSeek API |
| Gemini Translate | API key | Google Gemini API |
| GLM Translate | API key | Zhipu AI / Z.AI GLM API (Quốc tế & Trung Quốc) |
| Grok Translate | API key | xAI API |
| Kimi Translate | API key | Moonshot AI Kimi API (Quốc tế & Trung Quốc) |
| Mistral Translate | API key | Mistral AI API |
| OpenAI-compatible Translate | API key & model | OpenRouter, Groq, DeepSeek hoặc endpoint tuỳ chỉnh |
| Qwen Translate | API key & model | Alibaba Cloud DashScope API |

Cả mười plugin còn phiên âm được lời tiếng Nhật, Trung, Hàn (romaji kèm furigana, pinyin, Revised Romanization), trên bản app có hỗ trợ phiên âm bằng AI.

### Trợ lý AI — AI Chat (10)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| ChatGPT | API key | OpenAI Responses API, hỗ trợ gọi công cụ |
| Claude Chat | API key | Anthropic Messages API, hỗ trợ gọi công cụ |
| DeepSeek Chat | API key | DeepSeek API, hỗ trợ chế độ suy luận & gọi công cụ |
| Gemini Chat | API key | Các mô hình Google Gemini & Gemma, hỗ trợ gọi công cụ |
| GLM Chat | API key | Zhipu AI / Z.AI GLM API, hỗ trợ gọi công cụ (Quốc tế & Trung Quốc) |
| Grok Chat | API key | xAI Grok API, hỗ trợ gọi công cụ |
| Kimi Chat | API key | Moonshot AI Kimi API, hỗ trợ suy luận & gọi công cụ (Quốc tế & Trung Quốc) |
| Mistral Chat | API key | Mistral AI API, hỗ trợ gọi công cụ |
| OpenAI-compatible | Preset & API key | OpenAI, DeepSeek, OpenRouter, Groq, Gemini hoặc URL tuỳ chỉnh |
| Qwen Chat | API key | Alibaba Cloud DashScope Qwen API, hỗ trợ gọi công cụ (Quốc tế & Trung Quốc) |

### Thông tin bài hát — Metadata (15)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| Bugs | Không | Kho nhạc Hàn; API không chính thức |
| Deezer Info | Không | Thử nghiệm tra nghệ sĩ và bìa album. Cần Deezer phê duyệt. |
| Genie Info | Không | Thử nghiệm tra bài trên Genie, kèm album, thời lượng và ngày phát hành nếu có. |
| iTunes | Không | iTunes Search API của Apple: album, ngày, số bài |
| JioSaavn Info | Không | Thử nghiệm tra nghệ sĩ, album, năm và thời lượng. Cần JioSaavn cho phép. |
| KuGou | Không | Kho nhạc Hoa; API không chính thức, không có ngày và số bài |
| LRCLIB Info | Không | Tên bài, nghệ sĩ, album và thời lượng qua LRCLIB v2 beta |
| Melon Info | Không | Thử nghiệm tra bài trên Melon, kèm album, thời lượng và ngày phát hành nếu có. |
| MusicBrainz | Không | Cơ sở dữ liệu nhạc mở: album, ngày, số bài |
| NetEase Cloud Music | Không | API web không chính thức: album, ngày, số bài |
| TheAudioDB | Không | Cần tên nghệ sĩ; album, số đĩa và số bài |
| TouhouDB | Không | Bản phối Touhou |
| UtaiteDB | Không | Bản hát lại của utaite |
| VocaDB | Không | Bài hát Vocaloid |
| ZingMP3 | Không | Kho nhạc Việt; API web không chính thức |

## Phát triển Plugin

**Tạm chưa có trong kho.** Deezer, Genie, Jellyfin và Melon vẫn được đóng gói nhưng không nằm trong danh mục (`HIDDEN` trong `tools/build.py`), cho tới khi ứng dụng phát được bài của chúng từ nguồn khác. Bốn nguồn này cần bản Hilody hỗ trợ nguồn chỉ xem. Nguồn không có `script.stream` là nguồn chỉ xem: `tools/build.py` tự ghi `"features": ["browse-only"]`, còn `tools/checks/catalog/check_packages.js` giữ danh sách những nguồn được phép chỉ xem. Xem [báo cáo tích hợp](CATALOGUE-TRIAL.md) trước khi phát hành.

Mỗi plugin nằm trong `src/<type>/<slug>/`, trong đó `<type>` trùng với `metadata.type` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`, `metadata`). Gói sau khi build được xuất phẳng vào `dist/<slug>/` cùng ba tệp danh mục ở gốc: [`plugins.json`](./plugins.json) (tất cả), [`plugins-basic.json`](./plugins-basic.json) (trừ streaming) và [`plugins-streaming.json`](./plugins-streaming.json) (chỉ streaming).

[`suggested-repos.json`](./suggested-repos.json) là danh sách app hiển thị ở mục "Gợi ý". Tệp này được sửa bằng tay, chỉ chứa các kho không có nguồn nhạc và phải giữ nguyên địa chỉ này; `node tools/check.js` kiểm tra nó.

```
src/<type>/<slug>/
├── plugin.json    # thông tin plugin, script và cấu hình
├── icon.png       # tuỳ chọn (≤ 256×256, ≤ 64 KB)
└── src/           # mã nguồn plugin
```

### Build & Kiểm tra

```bash
python3 tools/build.py             # đóng gói vào dist/ và ghi ba tệp danh mục
node tools/check.js                # chạy bộ kiểm tra offline (ai-chat, translate, metadata, danh mục, subtitle)
```

### Skill cho Trò chuyện AI (`skills.json`)

Một skill là một tệp chữ chứa lời dặn cho Trò chuyện AI, đặt ở `chat-skills/<id>/SKILL.md` (thư mục `skills/` là thứ khác: Agent Skill để viết plugin). `python3 tools/build.py` ghi [`skills.json`](./skills.json) từ các tệp đó, `node tools/check.js` kiểm cả hai. Muốn tự đăng skill thì làm đúng cách xếp này trong kho của bạn:

```json
{
  "metadata": { "name": "Skill của tôi", "author": "toi" },
  "data": [],
  "skills": [
    {
      "id": "running-playlist", "schema": 1, "version": 1,
      "name": "Nhạc cho buổi chạy", "author": "toi",
      "description": "Tạo playlist vừa đúng thời lượng buổi chạy",
      "tools": ["search_library", "get_track_info", "create_playlist"],
      "path": "chat-skills/running-playlist/SKILL.md",
      "size": 1480, "sha256": "<64 ký tự hex>"
    }
  ]
}
```

| Trường | Luật |
| :--- | :--- |
| `id` | bắt buộc, `a-z 0-9 _ -`, tối đa 64, không trùng; là tên thư mục và `name` trong tệp |
| `schema` | bắt buộc, `1` |
| `version` | bắt buộc, 1 đến 1000000; sửa gì cũng phải tăng, nếu không bản đã cài không bao giờ được cập nhật |
| `name` | bắt buộc, 1 đến 40 ký tự; là `hilody-display-name` trong tệp |
| `description` | bắt buộc, 1 đến 1024 ký tự |
| `author` | tuỳ chọn, tối đa 80 ký tự |
| `tools` | bắt buộc, tối đa 64 tên, trùng với `allowed-tools` trong tệp; `[]` khi tệp ghi `hilody-tools: "none"` |
| `path` | bắt buộc, địa chỉ tệp `SKILL.md` |
| `size`, `sha256` | bắt buộc, tính đúng trên các byte của tệp (tối đa 64 KiB) |

Hai điều hay sai: `data` luôn phải có (không đăng plugin thì ghi `[]`), và danh sách công cụ luôn phải khai, kể cả khi rỗng.

### Tài liệu tham khảo

- **Agent skill để viết plugin**: [`skills/hilody-plugin/`](./skills/hilody-plugin/): mẫu cho mọi loại plugin, công cụ kiểm tra và công cụ chạy thử; người viết tay cũng làm theo [`SKILL.md`](./skills/hilody-plugin/SKILL.md) được
- **Tài liệu Host API**: [`docs/plugin-host-api.md`](https://github.com/hilody/hilody/blob/main/docs/plugin-host-api.md) ở kho mã nguồn chính của Hilody

## Giấy phép

[MIT](./LICENSE). Tên và logo của dịch vụ bên thứ ba, kể cả trong biểu tượng plugin, thuộc về chủ sở hữu của chúng và không nằm trong giấy phép này.

## Ghi công

Một số plugin được chuyển từ, hoặc viết có tham khảo, các kho tiện ích vBook sau:

- [Darkrai9x/vbook-extensions](https://github.com/Darkrai9x/vbook-extensions): plugin dịch và chat ChatGPT, Claude, DeepSeek, Gemini, Grok; DeepL, Google, Edge và Baidu Translate
- [Moleys/vbook-ext](https://github.com/Moleys/vbook-ext): OpenAI-compatible Translate
- [BaoBao666888/ext-vbook-w](https://github.com/BaoBao666888/ext-vbook-w): TikTok, Immersive Translate

## Lưu ý

Một số plugin kết nối tới dịch vụ bên thứ ba qua API không chính thức và không có liên kết hay được bảo chứng bởi các dịch vụ đó. Người dùng tự chịu trách nhiệm khi sử dụng và tuân thủ điều khoản của từng nhà cung cấp.
