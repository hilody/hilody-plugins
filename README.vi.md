<p align="right">
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

# hilody-plugins

Kho plugin chính thức cho [Hilody](https://github.com/hilody/hilody) — bao gồm nguồn lời bài hát, phát nhạc trực tuyến, dịch lời, trợ lý AI và giao diện thanh phát nhạc (seekbar).

## Cài đặt

1. Mở **Hilody** và vào **Cài đặt › Plugin**.
2. Duyệt danh mục có sẵn để cài trực tiếp, hoặc thêm đường dẫn kho plugin sau:
   ```
   https://raw.githubusercontent.com/hilody/hilody-plugins/main/plugins.json
   ```
3. Bạn cũng có thể cài thủ công từng gói `.zip` đã đóng gói trong thư mục [`dist/`](./dist/).

## Danh sách Plugin

### Lời bài hát — Lyrics (21)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| Anime Song Lyrics | Không | Lời nhạc anime OP/ED (Romaji, Kanji, tiếng Anh) |
| BiniLyrics | Không | Lời đồng bộ (LRC) và văn bản qua LyricsPlus |
| Color Coded Lyrics | Không | Lời K-Pop & nhạc châu Á (Gốc, phiên âm, tiếng Anh) |
| Hợp Âm Chuẩn | Không | Lời bài hát tiếng Việt kèm hợp âm guitar |
| J-Lyric | Không | Lời nhạc Nhật (J-Pop, Anisong, Vocaloid) |
| Kugou Music | Không | Lời đồng bộ LRC (nhạc Hoa & quốc tế) |
| Kuwo Music | Không | Lời đồng bộ LRC (nhạc Hoa & quốc tế) |
| LRCLIB | Không | Kho lời đồng bộ LRC & văn bản mở của cộng đồng |
| Lyrical Nonsense | Không | Lời J-Pop, Anime & K-Pop đa phiên bản (Gốc, Romaji, tiếng Anh) |
| Lyrics.ovh | Không | Lời bài hát quốc tế qua JSON API công khai |
| Megalobiz | API key (tuỳ chọn) | Lời đồng bộ LRC qua API công khai |
| Musixmatch | Token (tuỳ chọn) | Lời đồng bộ LRC & văn bản |
| NetEase Cloud Music | Không | Lời đồng bộ LRC & văn bản |
| NhacCuaTui | Không | Lời đồng bộ LRC & văn bản (nhạc Việt) |
| PetitLyrics | Không | Lời đồng bộ từng từ/từng dòng cho nhạc Nhật |
| QQ Music | Không | Lời đồng bộ LRC & văn bản |
| Spotify | Cookie `sp_dc` | Lời đồng bộ LRC & văn bản |
| Unison | Không | Kho lời đồng bộ LRC & văn bản mở của cộng đồng |
| Uta-Net | Không | Kho lời nhạc Nhật lớn nhất (J-Pop, Anisong, J-Rock) |
| Vocaloid Lyrics Wiki | Không | Lời Vocaloid / CeVIO / Utaite (tiếng Nhật, Romaji, tiếng Anh) |
| ZingMP3 | Không | Lời đồng bộ LRC (nhạc Việt) |

### Phát nhạc trực tuyến — Streaming (26)

| Plugin | Yêu cầu | Mô tả |
| :--- | :--- | :--- |
| 5sing Kugou | Không | Nhạc indie, sáng tác gốc & cover Trung Quốc (HQ/SQ) |
| ASMR.one | Không | Kho ASMR & Drama CD kèm danh sách thư mục |
| Audius | Không | MP3 320 kbps, tìm kiếm, khám phá, thể loại |
| Bandcamp | Không | Khám phá nhạc Indie & điện tử, MP3 128 kbps |
| Bilibili | Không | Âm thanh DASH AAC, tìm kiếm, khám phá, thể loại |
| ccMixter | Không | Nhạc Creative Commons, remix & điện tử, MP3 trực tiếp |
| Frostedsakura Stash | Không | Kho VTuber ASMR & audio (OpenList API) |
| Internet Archive | Không | Bản thu lịch sử, hòa nhạc, nhạc cổ điển, podcast, sách nói |
| Jamendo Music | Không | Nhạc độc lập Creative Commons, MP3 320 kbps |
| JioSaavn | Không | Kho nhạc quốc tế, US-UK, K-Pop & Ấn Độ, MP4/AAC 320 kbps & lời bài hát |
| Koemimi | Không | Kho audio giọng nói & ASMR đa ngôn ngữ, M4A |
| Kuwo Music | Không | Nhạc Hoa, Anime & Âu Mỹ, MP3 128/320 kbps |
| LibriVox | Không | Hơn 20.000 sách nói miền công cộng miễn phí, MP3 64/128 kbps |
| Machu Team | Không | Podcast trinh thám, kinh dị & bình phim tiếng Việt |
| NhacCuaTui | Không | Nhạc Việt, bảng xếp hạng & playlist, MP3 128/320 kbps |
| NicoNico Douga | Không | Vocaloid, Utaite & nhạc Nhật, HLS AAC 192 kbps |
| Podcasts | Không | Podcast toàn cầu & Việt Nam qua danh mục Apple Podcasts |
| Radio Browser | Không | Phát trực tiếp các đài phát thanh FM/AM toàn cầu |
| Relisten | Không | Kho thu âm hòa nhạc live của hơn 200 ban nhạc, MP3 |
| SoundCloud | Không | HLS AAC 160 kbps & MP3, tìm kiếm, khám phá, thể loại |
| Subsonic / Navidrome | URL server & tài khoản | Kết nối máy chủ tự host (Navidrome, Subsonic, Airsonic, Gonic) |
| TikTok | Không | Khám phá & tìm kiếm âm thanh TikTok theo danh mục |
| VOV Live | Không | Sách nói, Đọc truyện đêm khuya & podcast VOD của VOV, MP3 |
| YouTube | Không | Phát âm thanh từ YouTube, tìm kiếm, khám phá, bảng xếp hạng |
| Zing Audio | Không | Kho truyện audio & sách nói tiếng Việt |
| ZingMP3 | Không | Nhạc Việt, bảng xếp hạng & playlist, MP3 128 kbps |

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

### Giao diện thanh phát nhạc — Seekbar (28)

<details>
<summary>Xem toàn bộ 28 giao diện seekbar (chỉ dùng khai báo và hình ảnh, không chạy mã)</summary>

| Tên | Phong cách |
| :--- | :--- |
| Cực quang | Sóng phản chiếu chuyển màu xanh ngọc sang tím, phát sáng |
| Dải cực quang | Bốn sợi sóng phát sáng chuyển màu xanh ngọc sang tím, nhún nhịp theo âm nhạc |
| Mùa thu lá bay | Sắc thu ấm áp cùng lá phong rơi nhẹ |
| Bọt khí | Hàng chấm ngọc bích với bọt khí nổi lên |
| Xe dạo phố | Xe hơi cổ điển lướt trên thanh mảnh |
| Băng cát-xét | Cuộn băng cát-xét quay bánh răng khi phát nhạc |
| Mèo đi dạo | Mèo con bước trên thanh, cuộn mình ngủ khi tạm dừng |
| Tách cà phê | Tách cà phê ấm trượt trên thanh kèm làn khói nhẹ |
| Đom đóm | Hàng chấm phát sáng cùng đom đóm bay lượn |
| Dải đom đóm | Hai sợi ánh sáng vàng ấm gom vào điểm tròn cùng đàn đom đóm bay lên |
| Cá bơi | Cá nhỏ bơi lượn trên dòng sóng êm |
| Ngọn lửa | Vạch sóng đổi màu vàng sang đỏ kèm tia lửa |
| Bóng ma nhỏ | Bóng ma nhỏ nhấp nhô trên đường sóng |
| Nhịp tim | Đường sóng nhịp nhàng cùng trái tim bay bổng |
| Ma trận xanh | Vạch sóng cyberpunk xanh neon kèm khối mã bay lên |
| Tinh vân | Bốn sợi sóng đổi sắc từng sợi gom qua ngôi sao phát sáng cùng bụi sao lấp lánh |
| Neon | Vạch dày hồng sang xanh phát sáng, thuần khai báo |
| Nốt nhạc | Đường sóng theo nhạc kèm nốt nhạc bay ra |
| Sóng biển | Sóng đại dương chuyển sắc xanh thẳm, tung bọt nước |
| Cầu vồng | Sóng phản chiếu đa sắc viền neon |
| Tàu vũ trụ | Tàu vũ trụ lướt trên sóng, phụt lửa động cơ |
| Người chạy | Người que chạy trên thanh mảnh, đứng lại khi dừng |
| Hoa anh đào | Đường sóng hồng phấn kèm cánh hoa anh đào rơi |
| Dải anh đào | Ba sợi lụa hồng phấn trôi êm, thu gom qua cánh hoa đào cùng những cánh hoa khẽ rơi |
| Ốc sên | Ốc sên bò để lại vệt màu cố định |
| Mưa sao băng | Đường sóng vàng kim kèm ngôi sao lấp lánh |
| Hoàng hôn | Dãy đồi hoàng hôn đỏ thẫm sang vàng nắng |
| Đĩa than | Đĩa than (Lottie) quay ở đầu thanh, đổi màu theo theme |

</details>

## Phát triển Plugin

Mỗi plugin nằm trong `src/<type>/<slug>/`, trong đó `<type>` trùng với `metadata.type` (`lyrics`, `streaming`, `translate`, `ai-translate`, `ai-chat`, `seekbar`). Gói sau khi build được xuất phẳng vào `dist/<slug>/` cùng tệp chỉ mục [`plugins.json`](./plugins.json).

```
src/<type>/<slug>/
├── plugin.json    # thông tin plugin, script và cấu hình
├── icon.png       # tuỳ chọn (≤ 256×256, ≤ 64 KB)
└── src/           # mã nguồn plugin (hoặc assets/ với seekbar)
```

### Build & Kiểm tra

```bash
python3 tools/build.py             # đóng gói vào dist/ và cập nhật plugins.json
node tools/check.js                # chạy bộ kiểm tra offline (seekbar, ai-chat, translate, subtitle)
python3 -I tools/check_seekbar.py  # kiểm tra toàn bộ plugin seekbar
```

### Tài liệu tham khảo

- **Hướng dẫn phát triển & mẫu plugin**: [`templates/README.vi.md`](./templates/README.vi.md)
- **Tài liệu Host API**: [`docs/plugin-host-api.md`](https://github.com/hilody/hilody/blob/main/docs/plugin-host-api.md) ở kho mã nguồn chính của Hilody

## Lưu ý

Một số plugin kết nối tới dịch vụ bên thứ ba qua API không chính thức và không có liên kết hay được bảo chứng bởi các dịch vụ đó. Người dùng tự chịu trách nhiệm khi sử dụng và tuân thủ điều khoản của từng nhà cung cấp.
