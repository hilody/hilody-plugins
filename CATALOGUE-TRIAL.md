# Thử nghiệm danh mục nhạc và điền tag

Các gói trong đợt thử nghiệm này chỉ dành cho nhánh phát triển. Chưa có xác nhận quyền phân phối hay dùng dữ liệu trong sản phẩm thương mại. Việc máy chủ trả HTTP 200 chỉ xác nhận yêu cầu hoạt động vào lúc thử.

## Mã tham khảo

Đã đối chiếu SHA-256 bốn gói với [registry Mornye](https://github.com/mornyeapp/Mornye-Extension/blob/main/registry-unified.json) và đọc tĩnh `index.js` trong từng gói. Bảng dưới ghi các hành vi dùng để thiết kế mã riêng cho Hilody.

| Gói Mornye | Phần tham khảo |
| --- | --- |
| deezer 1.3.15 | Tìm riêng theo loại, tra chi tiết bản thu và danh sách bài của album, nghệ sĩ, playlist |
| melon-music 2.0.7 | Tra bảng bài hát, ghép thời lượng từ JSON theo ID, xếp hạng theo thời gian |
| genie-music 2.0.7 | Phân biệt bảng bài hát với các bảng gợi ý, lấy thời lượng trên trang chi tiết và phân trang TOP 200 |
| jiosaavn 1.0.10 | Tìm bài với API v4, đọc nghệ sĩ theo vai trò trong album |

Đã xem thêm [JioSaavnModule.kt của Mochy](https://github.com/realidkroo/Mochy-Music/blob/main/modules/jiosaavn/src/main/kotlin/com/mochyy/mochymusic/module/jiosaavn/JioSaavnModule.kt) về trường nghệ sĩ chính và đơn vị giây. Hilody đã có nguồn JioSaavn phát nhạc nên chỉ thêm plugin metadata. Các gói mới không lấy token, gửi cookie vị trí, tải âm thanh hay trả URL bản nghe thử.

## Yêu cầu GET đã thử

| Dịch vụ | Đường dẫn và giới hạn trong plugin |
| --- | --- |
| Deezer | `api.deezer.com/search`, `/search/{album,artist,playlist}`, `/track/{id}`, `/chart/0/{tracks,albums,artists}`, `/{album,artist,playlist}/{id}`, `/{album,playlist}/{id}/tracks`, `/artist/{id}/top`. Tìm chung gọi bốn lần, bộ lọc gọi một lần, 20 mục mỗi trang. Metadata tra chi tiết một bản thu khớp nhất trong tối đa 10 kết quả. |
| Melon | `www.melon.com/search/song/index.htm`, `/chart/index.htm`, `/chart/{day,week}/index.htm`, `/artist/song.htm`, `/album/detail.htm`, `/song/detail.htm`. Dùng thêm `m2.melon.com/m6/v1/song/info.json` và `/m6/v1/album/song/list.json`. Ba bảng xếp hạng trả 100 bài mỗi bảng. Lần thử trang nghệ sĩ đầu tiên bị timeout, khi dùng gzip đọc được 50 bài. Không dùng trang tìm ảnh trên web di động vì máy chủ đóng kết nối. |
| Genie | `www.genie.co.kr/search/searchMain`, `/chart/top200`, `/detail/{songInfo,artistInfo,albumInfo}`. Trang đầu của bảng thời gian thực, ngày và tuần trả 50 bài. Đã thử trang hai của bảng thời gian thực. Plugin giới hạn bốn trang. Metadata có thể gọi thêm trang bài hát và album cho ứng viên đầu tiên. |
| JioSaavn | `www.jiosaavn.com/api.php` với `__call=search.getResults`, API v4, ngữ cảnh web, 10 kết quả. Có thể trả kết quả gần đúng cho cả từ khoá vô nghĩa. Cần xem lại ứng viên trước khi lưu. Đã thử ảnh 500 px tại `c.saavncdn.com`. |

Với Melon và Genie, các nhóm album và nghệ sĩ được lấy từ liên kết của bài hát trong bảng kết quả đầu tiên. Các nhóm này không bao phủ toàn bộ danh mục. Chỉ tra bổ sung thời lượng cho bài đứng đầu để giảm số lần gọi. Các mục còn lại có thể thiếu thời lượng, nhất là bảng xếp hạng. HTML có thể thay đổi. Lỗi truy vấn chính được tách khỏi kết quả rỗng. Nếu bước bổ sung lỗi, plugin giữ thông tin tìm kiếm đã có.

Không thấy hạn mức số yêu cầu trong các phản hồi tìm kiếm đã thử. Plugin không tự thử lại, báo `rateLimited` cho 429/503 và dùng `Retry-After` khi có số giây. Mỗi lượt gọi tối đa bốn yêu cầu. Không đặt khoá, cookie hoặc thông tin tài khoản trong mã hay test.

## Điều kiện sử dụng và phát hành

- [Deezer](https://developers.deezer.com/termsofuse) yêu cầu phê duyệt nhà phát triển và có giới hạn sử dụng thương mại.
- [JioSaavn](https://corporate.saavn.com/terms/) hạn chế truy cập tự động và giao diện không chính thức. Cần thoả thuận với dịch vụ trước khi triển khai.
- [Melon](https://info.melon.com/terms/web/terms1_1.html) và [Genie](https://www.genie.co.kr/guide/userAgreement) hạn chế sao chép, phân phối hoặc khai thác thương mại dữ liệu khi chưa có chấp thuận. [Melon robots.txt](https://www.melon.com/robots.txt) và [Genie robots.txt](https://www.genie.co.kr/robots.txt) cũng giới hạn robot ở các trang đã khảo sát. Không chạy thu thập hàng loạt.

## Kiểm tra

Các plugin có test riêng ở `tools/checks/metadata/check_<slug>.js` và `tools/checks/streaming/check_<slug>.js`. Dữ liệu kiểm thử được rút gọn. Kiểm API thật dùng Node và bộ đọc kết quả của repo. Chưa kiểm trên điện thoại, tài khoản đăng nhập hoặc toàn bộ vùng địa lý.

Sau `python3 tools/build.py`, phải khôi phục cờ `browse-only` ở hai danh mục như README hướng dẫn. `node tools/check.js` còn vướng yêu cầu `script.stream` của công cụ kiểm gói cũ. Không thêm script phát nhạc cho nguồn chỉ xem.
