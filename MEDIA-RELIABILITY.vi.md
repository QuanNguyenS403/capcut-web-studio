# Kiểm tra nhập, lưu và xuất video

Mã nguồn [QuanNguyenS403/capcut-web-studio](https://github.com/QuanNguyenS403/capcut-web-studio) phục vụ [CapCut Web Studio trên Render](https://capcut-web-studio.onrender.com/). Bản đánh giá này lấy commit `b581144` làm mốc. Trang chủ trả HTTP 200. Tại thời điểm kiểm tra, `/api/health` báo PostgreSQL, S3, FFmpeg 5.1.9, tối đa 128 MB mỗi tệp và một tác vụ xuất đồng thời. Đây là thông tin cấu hình do ứng dụng trả về. Phép thử ghi dùng dữ liệu mẫu và máy chủ riêng.

## Các lỗi đã xử lý

| Tình huống | Nguyên nhân | Cách kiểm tra sau khi sửa |
| --- | --- | --- |
| Tệp có dấu hoặc emoji không đồng bộ được | HTTP header nhận trực tiếp tên Unicode | Nhập ảnh và video tên tiếng Việt. Kiểm tra tên gốc trong thư viện sau khi mở lại. |
| Mạng chậm khi tải video | Các phần đã nhận bị xóa trước khi ghi xong vào kho tệp. Yêu cầu gửi lại có thể không nhận được URL. | Gửi phần cuối hai lần và kiểm tra cùng một URL, một bản ghi và đúng số byte. |
| Ảnh, video hoặc nền bị mất sau khi tải lại trang | Liên kết tạm chỉ dùng được trong phiên hiện tại. Khi có dự án trên máy chủ, ứng dụng bỏ qua bản nháp cục bộ. | Ngắt mạng, nhập tệp, cắt clip, chờ lưu trên thiết bị, tải lại trang khi ứng dụng truy cập được rồi chọn Thử lại. Kiểm tra cả ảnh thu nhỏ và điểm cắt. |
| Lưu tự động bỏ sót hoặc ghi đè bản mới | Cập nhật tiến trình tải có thể hủy bộ hẹn giờ. Các yêu cầu ghi có thể hoàn tất sai thứ tự. | Chỉnh sửa trong lúc tải, chuyển dự án và quay lại. Thử lưu cùng phiên bản ở hai tab, kiểm tra cảnh báo xung đột. |
| Báo sai tình trạng tệp | Yêu cầu HEAD có thể nhận trang HTML thay cho trạng thái của tệp | Kiểm tra HEAD trên tệp có thật và tệp bị thiếu. Mất mạng tạm thời không được báo là mất tệp. |
| Chống rung không chạy | Hàm chuyển luồng S3 chưa được định nghĩa và một số bản FFmpeg thiếu tùy chọn fileformat | Phân tích video 24 hình/giây sau khi khởi động lại dịch vụ, kiểm tra số mẫu và chuyển động. |
| Một số tệp chưa xuất hiện khi nhập cả nhóm | Tệp được thêm vào dự án khi đến lượt xử lý | Chọn ít nhất năm tệp, kiểm tra đúng thứ tự và hoàn tác cả nhóm trong một lần. |
| Thiếu hình khi bắt đầu xuất | Trình ghi khởi động khi nguồn vẫn đang tải | Thử một ảnh nền trong clip ghép và một video. Kiểm tra hủy, báo tên nguồn lỗi và khung hình đầu. |
| Video dọc 2K hoặc 4K có viền, sai tỉ lệ | Máy chủ giới hạn chiều cao ở 2160 kể cả với khung dọc | Dùng ffprobe kiểm tra 1440 × 2560 và 2160 × 3840 có tỉ lệ hiển thị 9:16. |
| Xuất video mất tiếng | Nếu gửi WAV hoặc ghép tiếng thất bại, ứng dụng có thể trả bản WebM chỉ có hình | Thử MP4 kèm WAV và xác minh hai luồng bằng ffprobe. Khi WAV bị thiếu phải báo lỗi. |

## Điều kiện vận hành

- Dùng Node.js 22, pnpm 10.32.1 và FFmpeg có bộ lọc vidstab. Cài theo hai tệp khóa. Chạy `pnpm --dir app exec tsc --noEmit`, `pnpm test`, `pnpm test:server` và `pnpm build`.
- Máy chủ giữ trạng thái ghép tệp trong bộ nhớ của một tiến trình. Sau 30 phút không hoạt động, các phần tạm hết hạn. Nếu máy chủ khởi động lại giữa chừng, chọn Thử lại để gửi lại từ đầu. Khi mở rộng sang nhiều máy cần kho tạm và trạng thái ghép dùng chung.
- IndexedDB phụ thuộc dung lượng và chính sách của trình duyệt. Chờ đồng bộ hoàn tất trước khi xóa dữ liệu trang. Tệp đã mất từ phiên cũ cần liên kết lại bằng bản gốc. Dự án JSON không chứa bản sao tệp.
- Giới hạn 128 MB áp dụng cho từng đầu vào gửi cho máy chủ, bao gồm cả video dựng và WAV. Tăng giới hạn cần đo RAM, đĩa tạm, băng thông và thời gian xử lý trước. Không có thay đổi lược đồ SQL.
- ID workspace trong trình duyệt quyết định không gian làm việc. Việc dùng ID này chưa cung cấp xác thực tài khoản hoặc phân quyền nhiều người dùng. Tránh chia sẻ URL chứa tham số ws. Ưu tiên bổ sung xác thực, hạn mức theo tài khoản và kiểm tra khôi phục bản sao lưu trước khi mở rộng.

## Triển khai và đo chất lượng

1. Dùng dịch vụ thử nghiệm với cơ sở dữ liệu và bucket riêng. Kiểm tra Chrome máy tính, Safari iOS và Chrome Android với ảnh dọc, MP4 có tiếng, WebM, tệp lớn hơn 8 MB, tệp vượt hạn mức, mất mạng và hai tab cùng chỉnh sửa.
2. Kiểm tra xem trước, cắt, hoàn tác, thay nguồn, mở lại và xuất. Đo tỷ lệ nhập thành công theo định dạng, thời gian tới khung hình đầu, tỷ lệ khôi phục đúng điểm cắt, tỷ lệ xuất có đủ hình và tiếng. Chỉ ghi số liệu tổng hợp, tránh ghi tên tệp, nội dung và định danh workspace.
3. Trước khi gộp, xác nhận nhánh Render theo dõi và bản sao lưu có thể khôi phục. Theo dõi HTTP 409, 413, 5xx và độ trễ. Nếu lỗi tăng, quay về bản triển khai trước trên Render. Giữ nguyên kho dữ liệu và bản nháp.
4. Để đánh giá mục tiêu 90%, thống nhất trước tập tác vụ, thiết bị, tệp mẫu và tiêu chí đạt trên cả hai trình biên tập. Báo cáo tỷ lệ tác vụ đạt theo từng nhóm. Các bài kiểm thử mã nguồn không đo được mức tương đồng với CapCut.
