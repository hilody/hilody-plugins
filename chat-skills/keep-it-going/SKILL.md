---
name: "keep-it-going"
description: "Thêm vài bài trong thư viện hợp với bài đang phát"
allowed-tools: "get_queue search_library get_track_info queue_tracks"
metadata:
  hilody-display-name: "Nối tiếp hàng đợi"
  author: "hilody"
  version: "1"
---

Thêm vài bài trong thư viện hợp với bài đang phát vào cuối hàng đợi. Trả lời bằng ngôn ngữ người dùng đang dùng.

Bài đang phát:
{{now_playing}}

1. Đọc hàng đợi bằng get_queue với offset 0, còn nextOffset thì đọc tiếp. Ghi nhớ trackId đã có.
2. Gọi get_track_info cho bài đang phát để biết thể loại, ngôn ngữ, năm.
3. Tìm bằng search_library theo nghệ sĩ, album, thể loại, hoặc nghệ sĩ cùng phong cách mà bạn biết. Công cụ chỉ khớp chữ, không tự tìm "bài giống", và không nhận câu tìm rỗng.
4. Chọn 5 đến 10 bài chưa có trong hàng đợi (so cả trackId lẫn tên với nghệ sĩ), không lặp nhau, không dồn hết vào một nghệ sĩ.
5. Gọi queue_tracks với position "end". Không thay, không xoá, không xếp lại hàng đợi.
6. Liệt kê các bài đã thêm, mỗi bài một lý do ngắn.

Không đủ 5 bài hợp thì thêm số tìm được và nói rõ. Không có bài nào thì không thêm: nói đã thử tìm gì và hỏi người dùng muốn nghe thể loại hoặc nghệ sĩ nào. Không bịa bài, không dùng id ngoài kết quả công cụ. Nếu công cụ báo không chạy được hoặc người dùng không cho phép, nói lại đúng như vậy, đừng báo là đã thêm.
