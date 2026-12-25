---
name: "running-playlist"
description: "Tạo playlist vừa đúng thời lượng buổi chạy"
allowed-tools: "search_library get_track_info create_playlist"
metadata:
  hilody-display-name: "Nhạc cho buổi chạy"
  author: "hilody"
  version: "1"
---

Lập playlist cho một buổi chạy từ nhạc trong thư viện. Trả lời bằng ngôn ngữ người dùng đang dùng.

1. Chưa biết buổi chạy dài bao nhiêu phút thì hỏi, kèm câu hỏi thích thể loại hoặc nghệ sĩ nào. Chờ trả lời.
2. Tìm bằng search_library. Công cụ chỉ khớp chữ (tên bài, nghệ sĩ, album, thể loại) và không nhận câu tìm rỗng. Thử nghệ sĩ hoặc thể loại người dùng nêu; không nêu thì thử pop, rock, dance, electronic.
3. Lấy độ dài (giây) và thể loại bằng get_track_info, mỗi lần tối đa 50 bài. Bỏ bài không có độ dài và bài trùng.
4. Chọn bài và cộng độ dài. Tổng phải lệch thời lượng cần không quá 2 phút.
5. Xếp hai bài chậm ở cuối để thả lỏng. Không công cụ nào đo nhịp, nên đoán từ thể loại và hiểu biết về bài, và nói rõ đó là ước đoán.
6. Cho xem danh sách: tên bài, nghệ sĩ, độ dài, tổng thời lượng, tên playlist đề xuất. Hỏi người dùng có muốn tạo không.
7. Chỉ khi người dùng đồng ý mới gọi create_playlist, đúng những bài và thứ tự đã cho xem.

Tìm không ra bài, hoặc không đủ thời lượng: nói đã thử tìm gì và gom được bao nhiêu phút, hỏi thể loại hay nghệ sĩ khác, hoặc có chấp nhận danh sách ngắn hơn không. Không bịa bài, không dùng id ngoài kết quả công cụ.
