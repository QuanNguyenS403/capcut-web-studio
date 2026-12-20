---
description: Quy trình tự động kiểm tra, commit lên nhánh main và push origin/main sau mỗi lần chỉnh sửa trong dự án CapCut Web Studio.
---

# Quy Định Git & Deploy Sau Chỉnh Sửa (d:\Capcut)

- Sau mỗi lần hoàn tất chỉnh sửa mã nguồn hoặc cấu hình trong `d:\Capcut` (không áp dụng nếu người dùng yêu cầu giữ thay đổi ở local hoặc chỉ phân tích không sửa code):
  1. **Xác minh trước khi commit:** Chạy kiểm tra liên quan (`tsc --noEmit`, `vitest`, `server.test.mjs`, `vite build` tùy phạm vi sửa) và đảm bảo tất cả đều pass (0 lỗi).
  2. **Chỉ commit tệp sạch:** Kiểm tra `git status`; chỉ stage các tệp thuộc phạm vi thay đổi. Tuyệt đối không commit file bí mật (`.env`), dữ liệu người dùng (`data/`), log tạm hoặc artifact rác.
  3. **Commit lên `main` & push:** Đảm bảo đang ở nhánh `main`, tạo commit với thông điệp rõ ràng mô tả thay đổi, rồi chạy `git push origin main` để đồng bộ với remote và kích hoạt deploy.
  4. **Báo cáo ngắn gọn:** Ghi rõ mã commit (`SHA`) và trạng thái push trong câu trả lời cuối.
