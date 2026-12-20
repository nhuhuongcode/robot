# Robot RuView: trang cấu hình và firmware phát hành

Trang web: **https://nhuhuongcode.github.io/robot/**

Repo này chỉ chứa phần công khai của dự án Robot RuView. Mã nguồn firmware nằm ở một repo riêng; các file trang ở đây được chép sang từ thư mục `web/` của repo đó bằng `tools/publish_pages.py`.

| Đường dẫn | Nội dung |
|---|---|
| `index.html`, `css/`, `js/` | Trang giới thiệu và trang cấu hình robot qua Web Bluetooth |
| `js/robot.js` | Kết nối Bluetooth, ghép nối bằng mã 6 số, gửi lệnh JSON |
| `js/oled.js` | Mô phỏng màn OLED 128×64 của robot, vẽ cùng cách với `src/eyes.cpp` |
| `js/designer.js`, `js/faces.js` | Thiết kế mắt, bộ biểu cảm có sẵn, xuất/nhập file bộ biểu cảm |
| `js/app.js` | Giao diện: WiFi, thông số, biểu cảm, trạng thái, cập nhật firmware |
| `firmware/manifest.json` | Danh sách bản firmware theo từng board: phiên bản, đường dẫn, SHA-256, kích thước |
| `firmware/<board>/<version>/firmware.bin` | File firmware để robot tự cập nhật qua WiFi (OTA) |

Trang không có danh sách thông số riêng. Sau khi ghép nối, trang đọc `schema` từ robot rồi dựng giao diện theo đó, nên firmware thêm thông số mới thì trang tự hiện mà không phải sửa.

## Định dạng `firmware/manifest.json`

```json
{
  "schema": 1,
  "updated": "2026-12-20",
  "boards": {
    "esp32": {
      "label": "ESP32-WROOM-32 DevKit",
      "latest": "0.7.0",
      "versions": [
        {
          "version": "0.7.0",
          "file": "firmware/esp32/0.7.0/firmware.bin",
          "sha256": "<64 ký tự hex>",
          "size": 1319061,
          "date": "2026-12-20",
          "notes": "Cấu hình qua Bluetooth, cấp WiFi cho bộ não và node, OTA"
        }
      ]
    }
  }
}
```

Robot báo board của mình qua lệnh `hello` (`"board": "esp32"`). Trang chọn đúng mục trong `boards`, gửi `ota.start` với URL đầy đủ của `file` và `sha256`. Robot chỉ chạy bản mới khi SHA-256 khớp.

## File bộ biểu cảm

Nút "Xuất file" trong thẻ Biểu cảm tạo một file JSON để mang bộ mắt sang robot khác:

```json
{"kind": "robot-ruview-faces", "version": 1, "name": "Robot-8899AA", "gap": 52,
 "faces": {"normal": {"left": {"w": 36, "h": 36, "r": 8, "dy": 0}, "right": {...},
                      "lid": "none", "overlay": "none", "gaze": "lively", "blink": "normal"}, ...}}
```

Khi nhập, giá trị ngoài giới hạn được kẹp lại (rộng 4–64, cao 2–60, bo góc 0–30, lệch dọc −20…20) và trang báo số giá trị đã sửa.

## Yêu cầu trình duyệt

Kết nối robot dùng Web Bluetooth: Chrome hoặc Edge trên máy tính (Windows, macOS) và Chrome trên Android. Safari trên iPhone/iPad chưa hỗ trợ.

## Bảo mật

- Mã 6 số chỉ hiện trên màn robot, không đi qua sóng. Trang và robot trao đổi khoá ECDH P-256, rồi chứng minh với nhau là cùng biết mã (HKDF-SHA256 + HMAC). Trang kiểm tra lại câu trả lời của robot trước khi tin.
- Mật khẩu WiFi được mã hoá AES-256-GCM bằng khoá của phiên trước khi gửi.
- Trang không gửi cấu hình hay mật khẩu đi đâu ngoài robot, và không lưu mật khẩu. Trình duyệt chỉ lưu (localStorage) lựa chọn bật/tắt chế độ Nâng cao và các bộ biểu cảm bạn bấm "Lưu bộ hiện tại".
