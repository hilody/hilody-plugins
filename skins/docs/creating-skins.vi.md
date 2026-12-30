<p align="right">
  <a href="../README.vi.md">← Quay lại README</a> · <a href="creating-skins.md">English</a> · <strong>Tiếng Việt</strong>
</p>

# Hướng dẫn tạo skin cho Hilody

Tài liệu này trình bày định dạng `skin.json`, giới hạn gói và tài nguyên, quy tắc ảnh preview, các lệnh kiểm tra/đóng gói, cách cài tệp `.zip` để thử cục bộ trong Hilody và quy trình gửi skin mới vào `hilody-skins`. Kho skin là thư mục `skins/` của `hilody-plugins`; đường dẫn và lệnh dưới đây tính từ `skins/`.

## Mục lục

- [Skin là gì?](#skin-là-gì)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Định dạng `skin.json`](#định-dạng-skinjson)
  - [Các khoá ở gốc](#các-khoá-ở-gốc)
  - [Cấu trúc khối `seekbar`](#cấu-trúc-khối-seekbar)
  - [Cảnh](#cảnh)
  - [Chuyển động](#chuyển-động)
  - [Cỡ theo vị trí bài](#cỡ-theo-vị-trí-bài)
  - [Cấu trúc khối `lyrics`](#cấu-trúc-khối-lyrics)
- [Giới hạn gói & tài nguyên](#giới-hạn-gói--tài-nguyên)
- [Quy tắc ảnh preview](#quy-tắc-ảnh-preview)
  - [Ảnh xem trước](#ảnh-xem-trước)
- [Kiểm tra, đóng gói & tự kiểm thử](#kiểm-tra-đóng-gói--tự-kiểm-thử)
- [Thử skin cục bộ trong Hilody](#thử-skin-cục-bộ-trong-hilody)
- [Gửi skin mới (PR)](#gửi-skin-mới-pr)
- [Hạn chế hiện tại (Known Gaps)](#hạn-chế-hiện-tại-known-gaps)

## Skin là gì?

Skin của Hilody là gói giao diện **thuần dữ liệu** (`skin.json` + hình ảnh tĩnh và/hoặc tệp Lottie JSON). Skin **không chạy mã**, **không gọi mạng** và **không cần màn xin quyền**.

Một skin có một hoặc hai phần: `seekbar` và `lyrics`; skin bìa (`cover`) và skin cả ứng dụng (`app`) sẽ được bổ sung ở các phiên bản sau.

## Cấu trúc thư mục

Mỗi skin nằm trong `src/<loại>/<id>/` và được đóng gói ra `dist/<id>/` cùng tệp danh mục [`skins.json`](../skins.json) ở thư mục gốc:

```text
src/seekbar/<id>/
├── skin.json                    # tệp khai báo (bắt buộc, ≤ 256 KiB / 262.144 byte)
├── preview/
│   ├── seekbar-light.webp       # 800 × 320 px, ≤ 100 KiB / 102.400 byte
│   └── seekbar-dark.webp        # (hoặc một ảnh preview dùng chung cho cả hai theme)
└── assets/                      # tuỳ chọn: ảnh sprite PNG/WebP hoặc Lottie JSON

dist/<id>/
├── skin.zip                     # gói nén cố định timestamp chứa skin.json, preview/, assets/
├── seekbar-light.webp           # ảnh preview tách riêng để cửa hàng hiển thị không cần tải gói
└── seekbar-dark.webp            # (skin dùng 1 ảnh preview sẽ tách ra một tệp seekbar.<đuôi>)
```

## Định dạng `skin.json`

Ví dụ (`src/seekbar/neon/skin.json`):

```json
{
  "schema": 1,
  "id": "neon",
  "version": 2,
  "name": "Neon",
  "author": "hilody",
  "license": "MIT",
  "description": "Vạch dày, hồng sang xanh, phát sáng. Không có ảnh, chỉ khai báo.",
  "preview": {
    "seekbar": {
      "light": "preview/seekbar-light.webp",
      "dark": "preview/seekbar-dark.webp"
    }
  },
  "seekbar": {
    "track": { "kind": "bars", "density": "loose", "color": "grad", "rest": "outline" },
    "colors": { "primary": "#ff4fd8", "secondary": "#4fd8ff" },
    "glow": 8
  }
}
```

### Các khoá ở gốc

| Khoá | Bắt buộc | Quy tắc |
| :--- | :---: | :--- |
| `schema` | Có | Phải là `1`. |
| `id` | Có | `^[a-z0-9][a-z0-9_-]{0,63}$`, trùng tên thư mục và duy nhất trong toàn repo. |
| `version` | Có | Số nguyên `1..1.000.000` (tăng dần mỗi lần cập nhật; ứng dụng Hilody chấp nhận tới `2.147.483.647`). |
| `name` | Có | Một đoạn văn ngắn `1..40` điểm mã Unicode (không xuống dòng, không ký tự điều khiển, không khoảng trắng đầu/cuối hay lặp). |
| `author` | Có* | Một đoạn văn ngắn `1..40` điểm mã Unicode (*bắt buộc với `tools/check.py` trong kho này; tuỳ chọn ở ứng dụng Hilody). |
| `license` | Có | Một đoạn văn ngắn `1..64` điểm mã Unicode (vd `MIT`). Skin của riêng bạn thì bạn tự chọn giấy phép; skin trong kho này đều là `MIT`. |
| `description` | Không | Một đoạn văn ngắn `0..200` điểm mã Unicode. |
| `preview` | Có* | Đối tượng trỏ ảnh preview cho từng phần (`seekbar`, `lyrics`: `{ "light": "...", "dark": "..." }` hoặc một chuỗi đường dẫn dùng chung cho cả hai theme; *bắt buộc với `tools/check.py` trong kho này, tuỳ chọn ở ứng dụng Hilody — xem [Quy tắc ảnh preview](#quy-tắc-ảnh-preview)). |
| `seekbar` | † | Khai báo giao diện thanh tua. |
| `lyrics` | † | [Khai báo phần lời](#cấu-trúc-khối-lyrics) (†skin có ít nhất một trong hai). |

> **Đơn vị đếm độ dài văn bản**: Độ dài của `name`, `author`, `license` và `description` được đếm theo **điểm mã Unicode** (Unicode code points — khớp `len()` trong Python và `runes.length` trong Dart).
>
> **Khoá lạ**: Ứng dụng Hilody bỏ qua các khoá không biết để skin viết cho bản mới vẫn mở được trên bản app cũ. Trong kho này, `tools/check.py` **báo lỗi với mọi khoá lạ** để phát hiện lỗi gõ nhầm trước khi phát hành.

### Cấu trúc khối `seekbar`

Màu sắc (`SkinColor`) chấp nhận vai trò màu của theme (`primary`, `secondary`, `tertiary`, `onSurface`, `onSurfaceVariant`) hoặc mã hex 6 ký tự `#rrggbb` (không có alpha).

#### Khoá gốc của `seekbar`

| Khoá | Bắt buộc | Quy tắc & mặc định |
| :--- | :---: | :--- |
| `track` | Có | Hình dạng và kiểu đường tua (xem bảng dưới). |
| `colors` | Không | `{ "primary"?: SkinColor, "secondary"?: SkinColor }` (bỏ trống sẽ lấy theo theme). |
| `baseline` | Không | Số `0.2..0.9` (mặc định `0.5`), vị trí đường gốc theo chiều cao khung 72 dp. |
| `glow` | Không | Số `0..16` (mặc định `0`), bán kính phát sáng. |
| `thumb` | Không | Con trỏ bằng ảnh sprite hoặc hoạt ảnh Lottie tại điểm phát. |
| `emitter` | Không | Bộ phát hạt hình ảnh khi đang phát nhạc, từ điểm phát hoặc khắp thanh. |

#### `seekbar.track`

Bắt buộc có `kind`. Chỉ cho phép các khoá thuộc đúng `kind` đã chọn:

| `kind` | Khoá và giá trị hợp lệ |
| :--- | :--- |
| `bars`, `dots`, `line`, `mirror` | `density`: `loose` \| `mid` *(mặc định)* \| `dense`; `color`: `solid` *(mặc định)* \| `grad` \| `height`; `rest`: `dim` *(mặc định)* \| `outline` \| `hide` |
| `squig` | `amplitude`: `low` \| `mid` *(mặc định)* \| `high`; `wavelength`: `short` \| `mid` *(mặc định)* \| `long`; `motion`: `drift` *(mặc định)* \| `music` \| `still`; `thumb`: `bar` *(mặc định)* \| `dot` \| `none` |
| `strands` | `count`: số nguyên `2..4` *(mặc định `4`)*; `amplitude`: `low` \| `mid` *(mặc định)* \| `high`; `motion`: `drift` \| `music` *(mặc định)* \| `still`; `thumb`: `bar` *(mặc định)* \| `dot` \| `none`; `color`: `solid` *(mặc định)* \| `grad` \| `perStrand`; `pinch`: boolean *(mặc định `false`)* |
| `flat` | `thickness`: `thin` \| `mid` *(mặc định)* \| `thick`; `stroke`: `solid` *(mặc định)* \| `dots` \| `dashes`; `thumb`: `bar` *(mặc định)* \| `dot` \| `none`; `color`: `solid` *(mặc định)* \| `grad` |
| `scene` | `rest`, `played`, `tileWidth` *(đều bắt buộc)*, `restTint` — xem [Cảnh](#cảnh) |

#### `seekbar.thumb`

Khai báo **đúng một** trong hai khoá `image` (dải ảnh sprite) hoặc `lottie` (Lottie JSON):

- **Khoá chung**:
  - `size` *(bắt buộc)*: `[rộng, cao]` theo dp, mỗi chiều `4..32` (tối đa `32 × 32` dp để luôn vừa vùng lấn của thanh tua).
  - `anchor`: `[x, y]`, mỗi giá trị `0..1` (mặc định `[0.5, 0.5]`).
  - `bob`, `sway`, `bounce`, `pulse`: [chuyển động](#chuyển-động), không bắt buộc.
  - `grow`: `[từ, tới]`, mỗi số `0.2..1`, không bắt buộc: xem [Cỡ theo vị trí bài](#cỡ-theo-vị-trí-bài).
- **Sprite (`image`)**:
  - `image` *(bắt buộc)*: `assets/<tên>.png` hoặc `.webp` (`[A-Za-z0-9_.-]{1,64}`).
  - `frames`: số nguyên `1..64` (mặc định `1`); chiều rộng pixel của ảnh phải chia hết cho `frames`.
  - `fps`: số nguyên `1..30` (mặc định `12`).
  - `tint`: `SkinColor`.
  - `paused`: số nguyên `0..frames-1` (mặc định `0`).
  - `loop`: `[đầu, cuối]`, các khung lặp lại khi đang phát (`0 <= đầu <= cuối <= frames-1`, mặc định là mọi khung). Khung dừng là tư thế nghỉ thì để nó ngoài khoảng này, nếu không mỗi vòng nó lại hiện một lần. App bản cũ bỏ qua khoá này và lặp mọi khung.
- **Lottie (`lottie`)**:
  - `lottie` *(bắt buộc)*: `assets/<tên>.json` (`[A-Za-z0-9_.-]{1,64}`, ≤ 256 KiB; kiểm tra theo danh sách cho phép nghiêm ngặt trong [`tools/lottie_rules.py`](../tools/lottie_rules.py): chỉ lớp shape (`ty: 4`) và null (`ty: 3`), 1–20 lớp với `ind` nguyên duy nhất và `parent` không vòng lặp, ≤ 300 khung hình với `ip < op`, `fr` `1..60`, khung vẽ `w`/`h` `1..1024`, `ddd` bằng `0` hoặc bỏ trống, `assets`/`fonts`/`chars` rỗng, độ sâu lồng nhau ≤ 32, ≤ 20.000 nút JSON, mọi số hữu hạn `|n| <= 1e5`, chỉ cho phép mục hình dạng `gr sh rc el sr fl st gf gs tr tm`, số đỉnh sao ≤ 64, số điểm gradient `1..16`, tay cầm easing `x` trong `0..1` và `y` trong `-1..2` với ≤ 64 đường cong khác nhau, không expression, matte, effect, slot, nét đứt hay lặp khoá).
  - `recolor`: `{ "<tênNhóm>": SkinColor }` (tối đa 8 tên nhóm, mỗi tên 1..64 đơn vị UTF-16 tồn tại dưới dạng `nm` của nhóm shape trong tệp Lottie).
  - `paused`: chỉ số khung hình (`0 <= paused < op - ip`) hoặc `"freeze"` (mặc định `0`).

#### `seekbar.emitter`

| Khoá | Bắt buộc | Quy tắc |
| :--- | :---: | :--- |
| `image` | Có | `assets/<tên>.png` hoặc `.webp` (`[A-Za-z0-9_.-]{1,64}`). |
| `size` | Có | `[rộng, cao]` theo dp: rộng `4..64`, cao `4..72`. |
| `rate` | Có | Số `0 < rate <= 20` hạt mỗi giây. |
| `life` | Có | `[min, max]` giây với `0 < min <= max <= 3`. |
| `velocity` | Có | `{ "x": [min, max], "y": [min, max] }` theo px/s, trong khoảng `-200..200`, `min <= max`. |
| `tint` | Không | `SkinColor`. |
| `spin` | Không | `[min, max]` độ/s trong khoảng `-720..720` (`min <= max`). |
| `fade` | Không | Boolean (`true` hoặc `false`). |
| `follow` | Không | `"music"`: đoạn to thả nhiều hạt hơn (xem [Chuyển động](#chuyển-động)). |
| `area` | Không | `"bar"`: hạt sinh ở bất kỳ đâu dọc thanh thay vì ở điểm phát. |

Với `"area": "bar"`, hạt sinh ở mép dải 72 dp: mép trên khi `velocity.y` hướng xuống, mép dưới khi hướng lên. Cho `velocity.y` một chiều duy nhất. Trần số hạt không tăng theo bề rộng (20 hạt mỗi giây, 60 hạt cùng lúc), nên thanh rộng thì thưa hơn. Không có `fade: true` thì `life` nhân `velocity.y` chậm nhất phải ít nhất bằng 72 dp cộng nửa chiều cao hạt, nếu không hạt biến mất giữa chừng; `check.py` cảnh báo trường hợp này. Bản app chưa có `area` bỏ qua khoá này và thả hạt ở điểm phát. Ở bố cục Cong, skin có `area` không thả hạt nào.

### Cảnh

`"kind": "scene"` vẽ cả một cảnh dọc thanh thay cho đường hay dạng sóng: dãy đèn lồng sáng dần, nụ hoa nở dần. Một cảnh là **hai ảnh tĩnh của cùng một ô**, cao 72 dp. App lặp ô cho đầy thanh, vẽ `rest` cả dải và vẽ `played` tới chỗ đang phát, mép mờ dần 16 dp. Cảnh cần bản app có hỗ trợ cảnh; bản cũ hơn chỉ hiện một thanh phẳng.

```json
"seekbar": {
  "baseline": 0.86,
  "track": { "kind": "scene", "rest": "assets/rest.webp", "played": "assets/played.webp", "tileWidth": 120 },
  "colors": { "primary": "#5cbf5f" },
  "thumb": { "image": "assets/thumb.webp", "size": [30, 22.5], "anchor": [0.5, 0.99] }
}
```

| Khoá | Bắt buộc | Quy tắc |
| :--- | :---: | :--- |
| `rest`, `played` | Có | `assets/<tên>.png` hoặc `.webp`, ảnh tĩnh, **hai ảnh cùng cỡ điểm ảnh**. |
| `tileWidth` | Có | `24..144` dp. Tỉ lệ ảnh phải là `tileWidth : 72` (lệch tối đa 2 % hoặc 1 điểm ảnh). |
| `restTint` | Không | `SkinColor`, mặc định `onSurfaceVariant`. |

Cách vẽ:

- Nền trong suốt, để một cặp ảnh dùng được cho theme sáng, tối và nền theo bìa.
- **Mép trái và mép phải phải nối liền**, vì ô được lặp. `check.py` không kiểm được, hãy nhìn ảnh xem trước.
- `rest` **chỉ dùng độ đậm nhạt** (màu đen kèm độ trong). App tự tô màu nên màu trong ảnh bị bỏ.
- Xuất ảnh gấp ba cỡ vẽ: `tileWidth × 3` x `216` điểm ảnh.
- Nên để `tileWidth` 112–128. App co giãn ô cho số ô chẵn: ô 144 dp giãn 22 % trên thanh 352 dp của điện thoại; `check.py` cảnh báo khi quá 12 %.
- Đặt `baseline` đúng đường con trỏ đứng và khai `thumb`: không có con trỏ thì không biết đang phát tới đâu.
- Khai `colors.primary`: bố cục Cong không uốn được ảnh, nên vẽ đường phẳng bằng màu này cùng con trỏ của skin.

Bản app chưa có kiểu Cảnh vẫn cài được skin nhưng vẽ đường phẳng và không lưu hai ảnh. Sau khi nâng app phải cài lại skin, hoặc phát hành skin với `version` lớn hơn.

Các skin cảnh trong repo này được xuất bằng [`tools/export_scenes.py`](../tools/export_scenes.py).

### Chuyển động

Đều không bắt buộc. Skin không khai thì vẽ như cũ. Chuyển động cần bản app mới hơn bản có skin cảnh: bản chưa có chuyển động bỏ qua các khoá này và con trỏ đứng yên.

| Khoá | Giá trị | Tác dụng |
| :--- | :--- | :--- |
| `thumb.bob` | `[dp 0..6, giây 1..8]` | Nhấp nhô, lệch tối đa chừng ấy dp mỗi phía. |
| `thumb.sway` | `[độ 0..15, giây 1..8]` | Nghiêng qua lại quanh `anchor`. |
| `thumb.bounce` | `[dp 0..6, giây 0.3..1]` | Nảy đều theo nhịp riêng; đoạn càng to nảy càng cao. |
| `thumb.pulse` | số `0..0.4` | Đủ cỡ ở nhịp to nhất, nhỏ đi tối đa chừng ấy ở đoạn êm. |
| `emitter.follow` | `"music"` | Số hạt × 0,4 (êm nhất) tới × 2 (to nhất), vẫn tối đa 20 hạt mỗi giây. |

Độ to lấy từ dạng sóng của bài, khoảng bốn mức mỗi giây, nên chuyển động không bắt từng nhịp trống. Bài chưa có dạng sóng (hay gặp ở bài online) thì `bounce` và `pulse` đứng yên ở đủ cỡ, còn `follow` thả hạt ở mức thường. Tạm dừng hoặc bật Giảm chuyển động thì mọi thứ đứng yên. Con trỏ nên nằm trong dải 72 dp khi chuyển động; `check.py` cảnh báo khi nó có thể ra ngoài.

### Cỡ theo vị trí bài

`thumb.grow` là `[từ, tới]`: cỡ con trỏ, tính theo phần của `size`, ở đầu bài và ở cuối bài, ở giữa thay đổi đều theo vị trí. `[0.375, 1]` làm quả cầu tuyết 32 dp lớn dần từ 12 dp lên 32 dp; `[1, 0.5]` thì nhỏ dần. Con trỏ co giãn quanh `anchor`, nên đặt neo ở đáy thì nó luôn chạm đất. Cỡ đi theo vị trí chứ không theo thời gian: tạm dừng thì giữ nguyên, kéo tua thì đổi ngay, bật Giảm chuyển động vẫn đổi. `check.py` xét con trỏ có ra ngoài dải hay không theo cỡ lớn nhất. Bản app chưa có `grow` bỏ qua khoá này và vẽ con trỏ đủ cỡ `size`.

### Cấu trúc khối `lyrics`

`kind` chọn cách vẽ câu hát: `list` (danh sách lời, đổi giao diện), `chat` (hội thoại hai phía), `route` (các ga trên đường ray) hoặc `dialog` (khung thoại như trong game). Một gói có thể chứa `seekbar`, `lyrics` hoặc cả hai; skin chỉ có lời nằm ở `src/lyrics/<id>/`, bộ đôi ở lại `src/seekbar/<id>/`. Các bản app đã phát hành chưa vẽ skin lời.

```json
"lyrics": { "kind": "chat", "font": "serif", "colors": { "primary": "#2b4c8c", "secondary": "#8a3b2e" } }
```

```json
"lyrics": { "kind": "route", "font": "mono", "align": "center", "colors": { "primary": "#c2570c" } }
```

| Khoá | Kiểu | Luật & mặc định |
| :--- | :--- | :--- |
| `kind` | mọi kiểu, bắt buộc | `list` \| `chat` \| `route` \| `dialog` |
| `font` | mọi kiểu | `sans` \| `serif` \| `mono` \| `jetbrainsMono` \| `vt323` \| `xanhMono` \| `plexMono` \| `mplusCode` \| `alegreya` \| `itim`; mặc định `sans`, là phông app. Các tên sau `mono` là phông đi kèm app, đã cắt còn chữ Latin và tiếng Việt; chữ nào phông thiếu thì lấy phông app. Gói không được mang tệp phông. |
| `align` | `list`, `route` | `start` \| `center`. Có khai thì thắng cài đặt "Căn lời" của người dùng. |
| `colors.primary` | `chat`, `route` | `SkinColor`: bong bóng đang hát phía một; ray, ga và tàu. Mặc định `primary`. |
| `colors.secondary` | `chat` | `SkinColor`: bong bóng đang hát phía hai. Mặc định `tertiary`. |

![Các phông lời đi kèm app](images/lyrics-fonts.webp)

`tools/check.py` từ chối mọi khoá khác, kể cả khoá của kiểu khác và khoá thiếu điều kiện "cần" dưới đây. App thì bỏ khoá đó và cảnh báo.

#### `list`: danh sách lời, đổi giao diện

`{ "kind": "list" }` đúng là danh sách thường; mọi khoá khác đều tuỳ chọn. Skin danh sách thuộc một trong bốn kiểu: chữ tô dần theo lời (mặc định), đốm nảy trên chữ (`"reveal": "bounce"`), chữ gõ ra như code (`"reveal": "type"`), hoặc có cảnh đứng cạnh lời (`scene`).

**Mọi skin danh sách không có cảnh**

| Khoá | Luật & mặc định |
| :--- | :--- |
| `align` | `start` \| `center`; mặc định theo cài đặt người dùng. |
| `reveal` | `sweep` *(mặc định)*: tô dần. `bounce`: đốm nảy trên chữ, xem bên dưới. `type`: gõ ra. |
| `past`, `upcoming` | `dim` *(mặc định)* \| `hide`: câu đã hát, câu chưa hát. Với `type`, `upcoming` mặc định `hide`. Câu ẩn vẫn giữ chỗ và hiện lại khi người dùng tự cuộn. |
| `gap` | Đoạn không lời: `notes` *(mặc định)* \| `dots` (ba chấm đầy dần kèm số giây; hết câu cuối thì để trống). |
| `activeLine` | Dấu câu đang hát: `fill` *(mặc định)* \| `band` (dải ngang có vạch; căn giữa thì chỉ còn dải) \| `marker` \| `fade` \| `none` |
| `activeWord` | Chữ đang hát, ở bài có giờ từng chữ: `color`, `mark` `none` *(mặc định)* \| `pill` \| `underline`, `markColor` (cần `mark`). |
| `glow` | `0..8`, mặc định `0`: quầng sáng sau câu đang hát. |
| `texture` | `halo` \| `scanlines` \| `dots`; mặc định không có. Cần `colors.pattern` mới thấy. |
| `colors.primary` | `SkinColor`: đốm, con trỏ, vạch. Khai một mình được: nền vẫn theo bìa. |
| `colors.background` | `#rrggbb`, hoặc danh sách 1 đến 3 màu, từ trên xuống. Bắt buộc khi đã đặt màu nào bên dưới. |
| `colors.text`, `line`, `pattern` | `#rrggbb`: chữ lời (mặc định đen hoặc trắng, màu nào đọc được), nền câu đang hát, màu hoạ tiết. |
| `colors.comment` | `SkinColor`: dòng dịch, phiên âm. |
| `dark` | `{ "colors": { … } }`: chỉ ghi màu khác đi khi app tối. |

**Bóng nảy (`"reveal": "bounce"`)**

Một đốm nhảy từ chữ này sang chữ khác, đốm chạm chữ nào thì chữ đó sáng. Cần bài có giờ từng chữ; bài chỉ có giờ theo câu thì cả câu hiện một lần, không có đốm. Khi bật giảm chuyển động thì không có đốm, chữ vẫn đổi theo lời.

| Khoá | Luật & mặc định |
| :--- | :--- |
| `ball` | Cần `bounce`. `"dot"` *(mặc định)*: đốm tròn. Hoặc `{ "image": "assets/<tên>.png" }` (`.png` hoặc `.webp`, ảnh tĩnh, mỗi cạnh tối đa 96 px). |
| `colors.primary` | Màu của đốm. Với `bounce` còn phải đọc được 3:1 trên nền câu đang hát (`colors.line`), vì đốm đi ngang qua đó. |

```json
"lyrics": { "kind": "list", "reveal": "bounce" }
```

Đốm là ảnh, màu nhấn khác, nền vẫn theo bìa:

```json
"lyrics": { "kind": "list", "reveal": "bounce", "ball": { "image": "assets/ball.png" }, "colors": { "primary": "tertiary" } }
```

**Chỉ dùng khi `"reveal": "type"`**

| Khoá | Luật & mặc định |
| :--- | :--- |
| `statement` | Chữ bao quanh lời. Tối đa 48 ký tự: `{text}` đúng một lần, `{artist}` tối đa một, `{fn}` tối đa hai, không có ngoặc nhọn nào khác, tối đa 32 ký tự trước `{text}`. Mặc định chỉ có lời. |
| `functions` | 1 đến 16 tên, mỗi tên 1 đến 12 chữ cái hoặc chữ số, điền vào `{fn}`; mặc định tên của app. |
| `comment` | Khung của dòng dịch: tối đa 16 ký tự, có `{text}` đúng một lần. |
| `numbers` | Số dòng, mặc định `false`. |
| `caret` | `bar` *(mặc định)* \| `block` \| `underline` \| `{ "image": "assets/…" }` |
| `pictures` | Tối đa 6 ảnh, vẽ sau một số câu. Ảnh này và ảnh con trỏ mỗi cạnh tối đa 96 px. |
| `texture` | Thêm `ruled` (dòng kẻ) và `guides` (vạch thụt lề). |
| `colors.artist`, `function`, `code` | `SkinColor`: tên nghệ sĩ, `{fn}`, dấu ngoặc và số dòng. |

`align: "center"` và `gap` không đi cùng `type`.

**Cảnh đứng cạnh lời**

| Khoá | Luật & mặc định |
| :--- | :--- |
| `scene.rest`, `scene.played` | Bắt buộc: `assets/<tên>.png` hoặc `.webp`, ảnh tĩnh, hai ảnh cùng cỡ điểm ảnh. |
| `scene.tileHeight` | Bắt buộc: `240..480` dp. Tỉ lệ ảnh phải là `168 : tileHeight` (lệch tối đa 2 % hoặc 1 điểm ảnh). |
| `scene.restTint` | `SkinColor`, mặc định `onSurfaceVariant`. |

Có `scene` thì bên cạnh chỉ được có `align`, `font`, `colors.primary` (cả trong `dark`) và `"reveal": "sweep"`.

**Màu phải đọc được**

Màu được kiểm trên mọi nền nó đứng lên: từng màu nền và các bậc ở giữa, hoạ tiết, và câu đang hát. Chữ lời và `comment` cần 4.5:1, các màu khác 3:1 (`primary` trên nền trơn, với `bounce` thì cả trên câu đang hát). Chữ trong `activeWord` cần 4.5:1 trên nền bo, hoặc trên nền của lời, kể cả phần chưa hát tới; gạch dưới cần 3:1. `tools/check.py` từ chối màu không đọc được; app thì tự thay hoặc bỏ. Màu theo vai của theme chỉ app kiểm được. App cũng giữ câu bị mờ ở mức từ 3:1 trở lên.

**Skin hiện ở đâu**

- Ở màn lời và trang Lời dưới Đang phát. Không hiện ở lời trên bìa, dưới bìa, dưới tên.
- Trang Lời dưới Đang phát luôn căn trái, kể cả khi khai `align: "center"`; trang này không vẽ `activeLine`, và không vẽ `pictures` ở câu đang hát.
- Lời không có giờ chỉ còn nền, màu, hoạ tiết; câu kiểu code hiện đủ.
- Skin không đổi được cỡ chữ, việc tự về dòng đang hát, giữ màn hình sáng, bật tắt dịch và phiên âm, mức mờ người dùng chọn (trừ khi skin ẩn hẳn câu).

**Thêm khoá mới về sau.** App cũ bỏ qua khoá lạ. Skin vẫn ổn khi thiếu khoá mới thì giữ `"schema": 1`; hiện `tools/check.py` chỉ nhận `1`. Skin vô nghĩa khi thiếu, hoặc mang loại ảnh mới, sẽ phải ghi `"schema": 2` để app cũ báo cần bản mới.

**Mẫu ngắn**

| Skin | `lyrics` |
| :--- | :--- |
| Danh sách bây giờ | `{ "kind": "list" }` |
| Phụ đề phim (chỉ thấy câu đang hát) | `{ "kind": "list", "align": "center", "past": "hide", "upcoming": "hide", "activeLine": "none", "colors": { "background": "#000000", "text": "#fff3c4" } }` |
| Bóng nảy | `{ "kind": "list", "reveal": "bounce" }` |
| Viết code | `{ "kind": "list", "align": "start", "reveal": "type", "font": "jetbrainsMono", "statement": "{artist}.{fn}(\"{text}\");", "comment": "// {text}", "numbers": true, "activeLine": "band" }` |
| Nền bo trên chữ đang hát | `{ "kind": "list", "activeWord": { "color": "#0a1440", "mark": "pill", "markColor": "#ffd54a" } }` |
| Cảnh cạnh lời | `{ "kind": "list", "scene": { "rest": "assets/lyrics-rest.webp", "played": "assets/lyrics-played.webp", "tileHeight": 360 } }` |

#### `dialog`: khung thoại như trong game

Lời hiện trong khung thoại của game, có chân dung và cảnh phía sau. Mọi khoá đều tuỳ chọn. Ví dụ ngắn nhất:

```json
"lyrics": { "kind": "dialog" }
```

| Khoá | Luật & mặc định |
| :--- | :--- |
| `colors.background` | `#rrggbb`: khung, hàng và Nhật ký. Bắt buộc khi đã đặt bất kỳ màu nào. |
| `colors.text` | `#rrggbb`; mặc định đen hoặc trắng, màu nào đọc được. |
| `colors.primary`, `secondary` | `SkinColor`: ô tên, viền chân dung, dấu (`secondary` chưa được vẽ). Mặc định là màu chữ. |
| `dark` | Cho giao diện tối: `colors` (đè lên `colors`), `frame.image` (cần có `frame`), `scene[].image` theo thứ tự. |
| `corners` | `round` *(mặc định)* \| `square`: góc của ô tên, chân dung `square` và các ô câu cạnh khung. |
| `frame` | `image` (bắt buộc), `slice` `8..40` dp (mặc định `18`), `edge` `stretch` *(mặc định)* \| `repeat`, `inset` `0..16` dp (mặc định `9`): nền bắt đầu tô cách mép bao xa. |
| `mark` | Dấu cuối câu: `image` (bắt buộc), thêm `bob` `[dp 0..6, giây 1..8]` hoặc `spin: true`; không có cả hai thì nhấp nháy. |
| `portrait` | `place` `inside` \| `above` *(mặc định)* \| `stand`, `shape` `square` *(mặc định)* \| `round` \| `arch` \| `soft`, `cells` `0` hoặc `8..48` (mặc định `16`, `0` là ảnh mịn), `duotone` `["#tối", "#sáng"]`, `hard`. Ảnh của ai do app chọn. |
| `scene` | 1 hoặc 2 lớp `{ "image", "drift": -8..8 dp/s, "pixelated": bool }`: ô 480 x 520 dp lặp ngang, đứng trên đáy vùng lời. Mặc định là bìa bài đang phát. |

Ảnh: khung vẽ **hai điểm ảnh một dp**, mỗi cạnh tối đa 384 px và phải lớn hơn `slice x 4` px, mảnh giữa không bao giờ được vẽ. Dấu mỗi cạnh tối đa 96 px, một lớp cảnh tối đa 1440 x 1560 (gấp ba ô; hình pixel cứ để nhỏ và đặt `pixelated`).

Chữ cần 4.5:1 trên nền khung và trên nền khung đặc 86 % phủ lên đen và trắng (hàng nằm trên cảnh); `primary` và `secondary` cần 3:1 trên nền khung. `tools/check.py` từ chối màu không đọc được.

Ảnh của `pixel`, `anime`, `scroll` và `puppet` xuất từ hình vẽ mockup bằng `tools/export_dialog.py`.

#### Vẽ cảnh cho lời

- Một ô ảnh rộng 168 dp, cao `tileHeight`; app lặp ô theo chiều dọc nên **mép trên và mép dưới phải khớp nhau**.
- Dải cảnh đứng ở mép phải màn hình. Phần chính nằm trong **88 dp sát mép ngoài**: dưới chữ app chỉ để lại **10 %** ảnh.
- **Không vẽ chữ trong ảnh**, vì ảnh có thể bị lật.
- `rest` chỉ tính độ mờ (đen kèm alpha) vì app tự tô màu. `played` mới có màu.
- Xuất ở cỡ gấp ba: `504 × tileHeight × 3` điểm ảnh.

## Giới hạn gói & tài nguyên

Mọi giới hạn dung lượng đều dùng **đơn vị nhị phân** (KiB = 1.024 byte, MiB = 1.048.576 byte):

- `skin.json`: ≤ 256 KiB (`262.144` byte), JSON UTF-8 hợp lệ, không lặp khoá và không chứa hằng phi chuẩn (`NaN`, `Infinity`).
- Tổng dung lượng giải nén ≤ 1 MiB (`1.048.576` byte); tệp `skin.zip` ≤ 1 MiB (`1.048.576` byte); tối đa 50 tệp trong gói zip ở ứng dụng Hilody.
- Ảnh tài nguyên (`assets/*.png|webp`): PNG hoặc WebP tĩnh (đuôi tệp khớp dữ liệu ảnh; không cho phép APNG hay WebP động), ≤ 512 KiB (`524.288` byte), mỗi cạnh `1..2048` px.
- Tệp Lottie (`assets/*.json`): ≤ 256 KiB (`262.144` byte), hợp lệ theo [`tools/lottie_rules.py`](../tools/lottie_rules.py).
- Không chứa tệp `.js` ở bất kỳ đâu trong gói và không có tệp thừa không được `skin.json` tham chiếu.
- Tài liệu chi tiết về cách dựng và giới hạn phía ứng dụng: [`docs/skins.md`](https://github.com/hilody/hilody/blob/dev/docs/skins.md) và [`docs/plugin-host-api.md#seekbar-plugins`](https://github.com/hilody/hilody/blob/dev/docs/plugin-host-api.md#seekbar-plugins) trong kho mã nguồn chính của Hilody (nhánh `dev`).

## Quy tắc ảnh preview

- **Tuỳ chọn ở ứng dụng Hilody**: Ảnh preview là tuỳ chọn trong `skin.json` khi bạn cài từ tệp `.zip` hoặc tự mở repository riêng — nếu skin không có preview (hoặc ảnh preview bị lỗi), Hilody vẫn cài và chạy bình thường, chỉ hiện ô trống giữ chỗ (placeholder) trong danh sách. Riêng trong kho chính thức `hilody-skins` này, `tools/check.py` yêu cầu có `preview` để mọi skin đăng tải đều hiển thị đầy đủ trên Cửa hàng skin và bảng thư viện README.
- **Hai theme sáng/tối hoặc ảnh dùng chung**: Trong `preview.seekbar`, có thể khai báo đủ cả hai theme (`{ "light": "preview/seekbar-light.webp", "dark": "preview/seekbar-dark.webp" }`) hoặc **một chuỗi đường dẫn duy nhất** (vd `"preview/seekbar.webp"`) nếu skin dùng chung một kiểu cho cả hai theme. Ảnh có thể đặt trong `preview/` (khuyến nghị) hoặc ngay thư mục gốc của skin.
- **Định dạng**: WebP hoặc PNG tĩnh (đuôi tệp khớp phần đầu tệp; không cho phép ảnh động).
- **Kích thước**: **Đúng `800 × 320` px** (tỉ lệ 5:2) cho `seekbar` và `lyrics` (và không vượt quá 2048 px mỗi cạnh).
- **Dung lượng**: **≤ 100 KiB (`102.400` byte)** mỗi ảnh (KiB nhị phân).
- **Nơi lưu ảnh**: Ảnh nằm ở cả hai nơi — bên trong `skin.zip` (để xem mục Skin đã cài khi mất mạng) và được `tools/build.py` tách riêng ra `dist/<id>/` (cho danh sách Cửa hàng mà không cần tải gói, cũng như bảng thư viện trong README). Với dạng một đường dẫn duy nhất, `tools/build.py` chỉ tách một tệp (`dist/<id>/seekbar.<đuôi>`) và gán cả `light` lẫn `dark` trong `skins.json` cùng trỏ tới tệp đó để ứng dụng luôn đọc một cấu trúc thống nhất.

### Ảnh xem trước

`preview.lyrics` theo cùng luật (`lyrics-light` / `lyrics-dark`). Trình vẽ dưới đây chưa vẽ phần lời.

Có hai cách tạo ảnh xem trước `800 × 320` vẽ trực tiếp bằng ứng dụng Hilody:

1. **Trong ứng dụng Hilody (cho tác giả skin):** mở màn **Xem thử** tệp `.zip` của skin (**Cửa hàng skin › `⋮` › Cài từ tệp .zip…**) rồi bấm nút **Xuất ảnh xem trước**. Ứng dụng xuất một tệp `.zip` chứa `preview/seekbar-light.png` và `preview/seekbar-dark.png`. Chép hai ảnh này vào thư mục skin (`src/seekbar/<id>/`), đổi đuôi đường dẫn trong `skin.json` sang `.png` nếu dùng PNG (mỗi ảnh phải ≤ 100 KiB), hoặc chuyển sang WebP (ví dụ `cwebp -q 90 -m 6 -metadata none`).
2. **`tools/render_previews.py` (cho kho này):** vẽ lại ảnh cho một vài skin (hoặc tất cả skin thanh tua nếu không truyền `id`) từ thư mục mã nguồn `hilody-community` cục bộ:
   ```bash
   nix shell 'nixpkgs#libwebp' -c python3 -I tools/render_previews.py \
     --app /duong/dan/hilody-community [id ...]
   ```
   Script đóng gói lại `dist/<id>/skin.zip`, gọi `tool/skin_preview/render.sh` qua `nix develop -c nice -n 19`, giữ đúng tên và đuôi tệp khai báo trong `preview.seekbar` (`.webp` chuyển bằng `cwebp -q 90 -m 6 -metadata none`, tự hạ chất lượng `90 → 80 → 70` nếu vượt 100 KiB; `.png` chép trực tiếp), giữ nguyên `version` trong `skin.json`, rồi chạy lại `tools/build.py` để cập nhật `dist/`, `skins.json` và bảng thư viện README. Với skin khai báo **một đường dẫn dùng chung** ở `preview.seekbar`, script ghi 1 tệp từ ảnh PNG **giao diện tối** (`seekbar-dark.png`). Thêm `--dry-run` (kèm `--out-dir <thư-mục>` nếu muốn giữ tệp tạm) để vẽ, chuyển đổi và kiểm tra dung lượng mà không ghi vào `src/` hay chạy lần đóng gói thứ hai.

## Kiểm tra, đóng gói & tự kiểm thử

Yêu cầu Python 3.10+ (chỉ dùng thư viện chuẩn):

```bash
python3 -I tools/check.py        # kiểm tra toàn bộ skin trong src/*/<id>/
python3 -I tools/build.py        # kiểm tra, đóng gói dist/<id>/skin.zip + preview, ghi skins.json và cập nhật bảng thư viện README
python3 -I tools/test_tools.py   # chạy bộ tự kiểm thử cho check.py, đóng gói tất định và độ khớp bảng thư viện README
```

Script chuyển đổi một lần từ `hilody-plugins` (giữ lại để đối chiếu, có thể chạy lại an toàn):

```bash
python3 -I tools/import_from_plugins.py /path/to/hilody-plugins
```

## Thử skin cục bộ trong Hilody

> Cửa hàng skin và tính năng cài skin từ tệp `.zip` sẽ có trong phiên bản Hilody kế tiếp.

Để tự kiểm tra skin trên máy trước khi mở pull request:

1. Đóng gói bằng lệnh `python3 -I tools/build.py` (hoặc tự nén `skin.json`, `preview/`, `assets/` thành tệp `.zip`).
2. Chép tệp `dist/<id>/skin.zip` sang điện thoại hoặc máy tính.
3. Mở Hilody, vào **Cài đặt › Giao diện › Thanh tua** → nút cửa hàng (**Cửa hàng skin**) → menu `⋮` → **Cài từ tệp .zip…**.
4. Chọn tệp `.zip` vừa tạo. Hilody sẽ mở màn **Xem thử** trực tiếp để bạn kiểm tra cả giao diện sáng/tối, bật/tắt bài có waveform, xem cảnh báo (nếu có), rồi bấm **Cài và dùng** để thử ngay trên màn Đang phát.

## Gửi skin mới (PR)

1. Fork kho này và tạo một nhánh mới từ `main`.
2. Thêm thư mục skin tại `src/seekbar/<id>/` gồm `skin.json`, `preview/` và `assets/` (nếu có).
   - Ghi `license` là `MIT` (skin trong kho này dùng MIT; đăng nơi khác thì bạn tự chọn) và đảm bảo bạn sở hữu hoặc có quyền phân phối mọi hình ảnh/tệp Lottie đi kèm.
3. Chạy đóng gói và tự kiểm thử để `dist/<id>/`, `skins.json`, `README.md` và `README.vi.md` đều khớp nhau:
   ```bash
   python3 -I tools/build.py
   python3 -I tools/test_tools.py
   ```
4. Bổ sung một dòng ngắn vào [`CHANGELOG.md`](../CHANGELOG.md) dưới mục `## [Unreleased]` nếu phù hợp.
5. Commit thay đổi và mở pull request vào nhánh `main`.

## Hạn chế hiện tại (Known Gaps)

- **Bộ kiểm thử quy tắc chuyên sâu**: `tools/test_tools.py` hiện phủ các kiểm tra cốt lõi về cấu trúc, preview, kiểm tra kiểu dữ liệu, tính tất định của bản đóng gói và độ đồng bộ bảng thư viện README. Việc chuyển toàn bộ bộ ca thử hostile cho thanh tua và bộ fixture/giới hạn Lottie từ `hilody-plugins` sẽ được làm ở đợt sau.
