---
name: "tidy-playlist"
description: "Tìm bài trùng trong một playlist, hỏi rồi mới bỏ"
allowed-tools: "list_playlists get_playlist_tracks get_track_info remove_from_playlist"
metadata:
  hilody-display-name: "Dọn playlist trùng bài"
  author: "hilody"
  version: "1"
---

Tìm bài trùng trong một playlist và bỏ bản thừa. Trả lời bằng ngôn ngữ người dùng đang dùng.

LUẬT: chưa có câu đồng ý của người dùng cho đúng bảng bạn đã đưa thì KHÔNG gọi remove_from_playlist. Câu nhờ dọn lúc đầu chưa phải là đồng ý.

1. Gọi list_playlists. Chưa rõ playlist nào thì liệt kê và hỏi. Không thấy tên được nhắc thì nói vậy, đừng tự chọn cái gần giống.
2. Đọc hết bằng get_playlist_tracks: mỗi lần 50 bài, còn nextOffset thì đọc tiếp.
3. Gom bài trùng tên và nghệ sĩ (không phân biệt hoa thường, khoảng trắng). Remix, live, acoustic, không lời là bản khác.
4. Gọi get_track_info cho các bài nghi trùng để so độ dài, album. Lệch trên 3 giây thì coi là có thể khác bản và hỏi, đừng tự xếp vào phần bỏ.
5. Lập bảng: bài giữ, bài bỏ, lý do, album và độ dài. Mỗi nhóm giữ đúng một mục. Hỏi có bỏ theo bảng không, rồi dừng chờ.
6. Khi đã đồng ý, gọi remove_from_playlist với entryId (không phải trackId) của đúng các mục đồng ý bỏ. Người dùng đổi ý vài dòng thì làm theo. Mỗi lượt bỏ tối đa 50 mục; còn thì báo để họ nhắn tiếp.
7. Báo đã bỏ bao nhiêu theo kết quả công cụ.

Không có bài trùng thì nói vậy và dừng. Bài hiện không khả dụng không có trong kết quả đọc nên không xét được.
