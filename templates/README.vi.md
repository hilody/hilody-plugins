<p align="right">
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

# Mẫu phát triển Plugin cho Hilody

Thư mục mẫu và tài liệu hướng dẫn nhanh để viết plugin cho [Hilody](https://github.com/hilody/hilody).

## 1. Cấu trúc gói Plugin

Mỗi plugin đặt tại `src/<type>/<slug>/` (trùng với `metadata.type`) và được đóng gói thành `dist/<slug>/plugin.zip`:

```text
plugin.zip
├── plugin.json    # (Bắt buộc) Manifest khai báo metadata, script/seekbar/chat, config
├── icon.png       # (Tuỳ chọn) ≤ 256×256 px, ≤ 64 KB
└── src/           # Mã nguồn JavaScript (hoặc assets/ cho seekbar — không cho phép file JS)
```

Các file phụ (như `common.js`) đặt trong `src/` và nạp qua `load("common.js")`.

## 2. Các loại Plugin (`metadata.type`)

| Loại | Script / Khối bắt buộc | Mục đích | Thư mục mẫu |
| :--- | :--- | :--- | :--- |
| `lyrics` | `script.search`, `script.lyrics` | Tìm kiếm và tải lời bài hát đồng bộ (LRC) hoặc văn bản | [`lyrics/`](./lyrics/) |
| `streaming` | `script.search`, `script.stream` *(tuỳ chọn: `home`, `tab`, `genre`, `album`, `playlist`, `artist`, `related`, `autocomplete`, `resolve`, `lyrics`)* | Nguồn phát nhạc trực tuyến, trang khám phá và phân giải link | [`streaming/`](./streaming/) |
| `translate` | `script.translate`, khối `translate` | Dịch lời bài hát theo từng dòng qua API dịch thuật | [`translate/`](./translate/) |
| `ai-translate` | `script.translate`, khối `translate`, `config.{model,style,customInstruction}` | Dịch lời bằng AI, hỗ trợ tinh chỉnh trong app & hướng dẫn theo từng bài | [`ai-translate/`](./ai-translate/) |
| `ai-chat` | `script.chat`, khối `chat`, `config.model` | Trợ lý AI phát luồng (streaming) có gọi công cụ (mỗi lần chạy = 1 lượt model) | [`ai-chat/`](./ai-chat/) |
| `seekbar` | khối `seekbar` *(chỉ JSON khai báo + `assets/` PNG/WebP/Lottie; không chạy JS)* | Tuỳ biến thanh phát nhạc, con trỏ sprite/Lottie và hạt bay (dải cao 72 dp) | [`seekbar/`](./seekbar/) |

### Lưu ý theo từng loại

- **`ai-translate`**: Bắt buộc khai báo 3 trường `model` (`select` đơn, có thể bật `"custom": true`), `style` (`select` đơn) và `customInstruction` (`input` dạng `text`). Khi chạy, Hilody tự gộp hướng dẫn chung và hướng dẫn riêng của bài hát vào `customInstruction`.
- **`ai-chat`**: Chạy ở chế độ streaming với `emit({ t: "text", d })` và `fetch(url, { stream: true })`. `localStorage` không lưu qua các lần chạy. Lỗi chỉ được trả mã `ai:<code>` (không rò rỉ API key hay nội dung lỗi gốc từ nhà cung cấp).
- **`streaming`**: Thẻ bài hát (`track`) phải luôn có `artist` (không lặp lại trong `subtitle`). `stream.js` trả về `{ url, mimeType, bitrate?, expiresAtMs?, headers? }`.
- **`seekbar`**: Thuần khai báo — mọi file `src/*.js` đều bị từ chối. Ảnh nên vẽ ở tỷ lệ 3× dp và kiểm tra bằng `python3 -I tools/check_seekbar.py`.

## 3. Biến toàn cục trong QuickJS Sandbox

Script chạy trong môi trường QuickJS cô lập với các API sẵn có:

| Global API | Mô tả |
| :--- | :--- |
| `fetch(url, options?)` | Gửi HTTP request tới các domain đã khai báo trong `metadata.hosts`.<br>Options: `method`, `headers`, `queries`, `body`, `timeout` (ms) và `stream: true` (chỉ `ai-chat`).<br>Response: `status`, `ok`, `text()`, `json()`, `header(name)` (chế độ stream: `readLine()`, `read()`, `text()`, `close()`). |
| `Response.success(data)` | Trả kết quả thành công về cho Hilody. |
| `Response.error(msg, opts?)` | Báo lỗi có phân loại.<br>`opts.kind`: `"server"`, `"network"`, `"rateLimited"`, `"quota"`, `"auth"`, `"invalidResponse"`, `"unavailable"`, `"unsupported"`.<br>`opts.retryAfterSec`: Số giây chờ (tuỳ chọn với `"rateLimited"`). |
| `emit(value)` | *(Chỉ trong `ai-chat`)* Gửi sự kiện streaming (vd `{ t: "text", d: "..." }`) ngay lập tức về app. |
| `localConfig.getItem(key)` | Đọc giá trị cấu hình từ `config` theo đúng kiểu (`string`, `number`, `boolean`, `Array`, `Object`, hoặc `null`). |
| `localStorage` | Lưu key-value giữa các lần chạy (giới hạn 64 KiB UTF-8; không lưu ở `ai-chat` và `autocomplete`). Các hàm: `getItem`, `setItem`, `removeItem`, `clear`. |
| `Html.parse(htmlText)` | Phân tích HTML và truy vấn CSS selector (`select`, `selectFirst`, `text`, `attr`, `html`). |
| `load("file.js")` | Nạp script khác trong `src/` vào scope toàn cục (`load("crypto.js")` nạp sẵn CryptoJS 4.2.0). |
| `sleep(ms)` | Tạm dừng `ms` mili-giây (tính vào thời gian timeout của script). |
| `console.log(...)` | Ghi log chẩn đoán. Tuyệt đối không log API key, cookie hay nội dung lời bài hát. |

## 4. Tham chiếu Config Schema (`plugin.json`)

Mục `config` hỗ trợ tối đa 20 trường. Mỗi trường cần `title` (1–80 ký tự), `mode`, và có thể thêm `subtitle` (≤ 300 ký tự), `required` (boolean), `default`.

Hilody hỗ trợ **5 mode cấu hình**:

| Mode | Format | Thuộc tính bổ sung | Kiểu `default` | Giá trị `localConfig.getItem(key)` |
| :--- | :--- | :--- | :--- | :--- |
| `input` | `text` *(mặc định)* | `placeholder`, `minLength`, `maxLength` | `string` | `string \| null` |
| `input` | `multiline` | `rows` (1–10, mặc định 3), `minLength`, `maxLength` | `string` | `string \| null` |
| `input` | `number` | `min`, `max`, `step` (số thực) | số hữu hạn | `number \| null` |
| `input` | `integer` | `min`, `max`, `step` (số nguyên) | số nguyên | `number \| null` |
| `input` | `url` | `placeholder` | chuỗi `https://...` | `string \| null` |
| `select` | `single` *(mặc định)* | `options: [{ value, title, subtitle? }]`, `custom` (boolean) | `string` | `string \| null` |
| `select` | `multiple` | `options`, `minItems`, `maxItems` | `string[]` | `string[] \| null` |
| `toggle` | *(không có)* | *(không có)* | `boolean` | `boolean \| null` |
| `list` | `text` / `number` / `integer` / `url` | `placeholder`, `minItems`, `maxItems` (≤ 50) | `Array` | `Array \| null` |
| `map` | `text` *(hoặc để trống)* | `maxItems` (≤ 50) | `Object` | `Object \| null` |

> **Lưu ý**:
> - Lưu API key/token bằng `mode: "input", format: "text"` (1 key) hoặc `mode: "list", format: "text"` (danh sách xoay vòng key). Không dùng `format: "secret"` hay `mode: "textarea"`.
> - Thêm `"custom": true` trên trường `select` đơn để cho phép người dùng tự nhập giá trị tuỳ chỉnh (ví dụ mã model AI mới).

## 5. Tài liệu API đầy đủ

Xem giới hạn runtime, schema thẻ streaming/browse và bảng mã lỗi AI chat chi tiết tại [`docs/plugin-host-api.md`](https://github.com/hilody/hilody/blob/main/docs/plugin-host-api.md) trong kho mã nguồn chính của Hilody.
