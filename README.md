# Auto Flow Pro

Auto Flow Pro là tiện ích mở rộng (Extension) tự động hóa quá trình tạo Ảnh và Video trên hệ thống Google Labs Flow AI. Tiện ích này giúp bạn xử lý hàng loạt nội dung (batch processing) dựa trên danh sách Prompt có sẵn, giúp tiết kiệm thời gian đáng kể.

## Tính năng nổi bật
- **Tạo Ảnh hàng loạt (Text-to-Image):** Đọc danh sách prompt (mỗi dòng một prompt) và tự động yêu cầu AI tạo ảnh.
- **Tạo Video hàng loạt (Image-to-Video):** Đẩy một loạt ảnh tham chiếu kết hợp với danh sách prompt để tự động sinh video.
- **Lưu trữ gọn gàng:** Tùy chọn lưu toàn bộ file tải xuống vào một thư mục con do bạn chỉ định (VD: `AutoFlow/`), tránh lẫn lộn với các file khác trong máy.

---

## Hướng dẫn cài đặt
1. Mở trình duyệt Chrome (hoặc các trình duyệt lõi Chromium) và truy cập vào trang quản lý tiện ích theo đường dẫn: `chrome://extensions/`
2. Bật chế độ **Developer mode** (Chế độ dành cho nhà phát triển) ở góc trên bên phải màn hình.
3. Nhấn vào nút **Load unpacked** (Tải tiện ích đã giải nén).
4. Tìm và chọn thư mục chứa mã nguồn của Tool (thư mục `AutoFlowSkool`). 
5. Tiện ích **Auto Flow Pro** sẽ xuất hiện trong danh sách. Hãy ghim tiện ích lên thanh công cụ (Toolbar) để dễ dàng thao tác.

---

## Hướng dẫn chạy (Sử dụng)

### Bước 1: Cấu hình thủ công các cài đặt mặc định trên giao diện web của Flow
Trước khi để Tool chạy tự động, bạn cần mở trang Google Labs Flow và thiết lập "bộ khung" cho tác phẩm của mình:
- Đảm bảo đã đăng nhập và đang ở giao diện công cụ Flow.
- Cấu hình **Chế độ**: Tạo Ảnh hoặc Tạo Video.
- Cấu hình **Tỉ lệ khung hình** mong muốn (16:9, 1:1, 9:16...).
- Cấu hình **Số ảnh/video tạo** trên một lần Submit.
- Cấu hình **Model** sinh ảnh/video bạn muốn sử dụng.

### Bước 2: Cấu hình các cài đặt trên giao diện Tool
1. Click vào icon tiện ích **Auto Flow Pro** để mở giao diện làm việc (Sidebar).
2. Tại mục **Chế độ hoạt động**, chọn đúng chức năng bạn cần:
   - *Tạo Ảnh (Text to Image)*
   - *Tạo Video (Image to Video)*
3. Cấp dữ liệu đầu vào:
   - Nếu là **Tạo Ảnh**: Bỏ trống ô tải file. Hãy dán danh sách Prompt của bạn vào hộp thoại **Danh sách Prompt** (Lưu ý: Mỗi dòng là một Prompt).
   - Nếu là **Tạo Video**: Bấm nút chọn nhiều file ảnh từ máy tính. Sau đó dán danh sách Prompt có số lượng dòng khớp với số ảnh đã chọn.
4. Tích chọn **Lưu vào thư mục riêng** và nhập tên thư mục (VD: `AutoFlow/`) nếu muốn.
5. Cài đặt **Thời gian chờ tối đa** (khuyến nghị giữ nguyên 90 giây).
6. Bấm **Thêm vào Hàng đợi**. Dữ liệu sẽ xuất hiện ở bảng phía dưới.
7. Bấm **▶ Bắt Đầu Auto**.

### Bước 3: Quan sát và Nhận kết quả
Từ lúc này, hệ thống sẽ tự động điều khiển trình duyệt:
1. Nhập văn bản vào khung Editor.
2. Click chọn nút **Tạo**.
3. Chờ đợi máy chủ xử lý xong (Cơ chế sẽ quét và theo dõi sự thay đổi của ảnh trên giao diện).
4. Mở menu mở rộng của bức ảnh/video và chọn tải xuống độ phân giải lớn nhất.
5. Lặp lại với các Prompt tiếp theo cho đến khi hoàn thành toàn bộ Hàng đợi.

---

## Lưu ý an toàn
- **Không đóng Tab Google Labs:** Hãy để Tab hoạt động ở trạng thái Active (Trang hiển thị chính) trong suốt quá trình Tool chạy để tránh việc trình duyệt đình chỉ (Suspend) Javascript của trang.
- Cơ chế của Tool có tích hợp **Fallback (Tải dự phòng)**. Trong trường hợp giao diện web của Google cập nhật che khuất nút Tải xuống, công cụ vẫn sẽ âm thầm trích xuất link ảnh gốc và ép trình duyệt tải file về máy tính cho bạn.
- Bạn có thể theo dõi toàn bộ trạng thái sống của Tool thông qua khung **Console Log** ở dưới cùng giao diện Sidebar.
