# Robot RuView: trang cấu hình và firmware phát hành

Trang web: **https://nhuhuongcode.github.io/robot/**

Repo này chỉ chứa phần công khai của dự án Robot RuView. Mã nguồn firmware nằm ở một repo riêng; các file trang ở đây được chép sang từ thư mục `web/` của repo đó bằng `tools/publish_pages.py`.

| Đường dẫn | Nội dung |
|---|---|
| `index.html`, `css/`, `js/` | Trang giới thiệu và trang cấu hình robot qua Web Bluetooth |
| `js/robot.js` | Kết nối Bluetooth, ghép nối bằng mã 6 số, gửi lệnh JSON |
| `js/oled.js` | Mô phỏng màn OLED 128×64 của robot, vẽ cùng cách với `src/eyes.cpp` |
| `js/designer.js`, `js/faces.js` | Thiết kế mắt, bộ biểu cảm có sẵn, xuất/nhập file bộ biểu cảm |
| `js/app.js` | Giao diện: WiFi, thông số (cả node RuView), biểu cảm, trạng thái, cập nhật firmware, nạp qua USB |
| `vendor/esp-web-tools/` | [ESP Web Tools](https://github.com/esphome/esp-web-tools) 10.5.2 (Apache-2.0), chép nguyên từ gói npm: nạp firmware qua Web Serial |
| `firmware/manifest.json` | Danh sách bản firmware theo từng board: phiên bản, đường dẫn, SHA-256, kích thước |
| `firmware/<board>/<version>/` | `firmware.bin` để cập nhật qua WiFi (OTA), cùng bootloader, bảng phân vùng... để nạp qua USB. Thư mục bản node dùng `-r` thay cho `+r` (`0.8.12-r5`) |
| `firmware/web/<board>.json` | File cấu hình ESP Web Tools cho nút "Nạp qua USB" của từng board |
| `firmware/node-esp32s3/LICENSE-RuView.txt` | Giấy phép MIT của RuView, áp dụng cho firmware node |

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
          "notes": "Cấu hình qua Bluetooth, cấp WiFi cho bộ não và node, OTA",
          "parts": [
            {"file": "firmware/esp32/0.9.0/bootloader.bin", "offset": 4096, "sha256": "..."},
            {"file": "firmware/esp32/0.9.0/partitions.bin", "offset": 32768, "sha256": "..."},
            {"file": "firmware/esp32/0.9.0/boot_app0.bin", "offset": 57344, "sha256": "..."},
            {"file": "firmware/esp32/0.9.0/firmware.bin", "offset": 65536, "sha256": "..."}
          ]
        }
      ],
      "webflash": "web/esp32.json",
      "webflash_version": "0.9.0"
    },
    "node-esp32s3": {
      "label": "Node RuView (ESP32-S3)",
      "latest": "0.8.12+r5",
      "versions": [{"version": "0.8.12+r5", "file": "firmware/node-esp32s3/0.8.12-r5/firmware.bin", "...": "..."}]
    }
  }
}
```

Robot báo board của mình qua lệnh `hello` (`"board": "esp32"`). Trang chọn đúng mục trong `boards`, gửi `ota.start` với URL đầy đủ của `file` và `sha256`. Robot chỉ chạy bản mới khi SHA-256 khớp.

Firmware node nằm ở board `node-esp32s3`. Trang so phiên bản node đang chạy (bộ não đọc qua dây) với `latest`, rồi gửi `node.ota`; node tự tải `file` qua WiFi của nó và kiểm tra `sha256` trước khi chạy.

`parts` là mọi phần cần ghi khi nạp qua USB (bản cũ chỉ có `file` thì không có). `webflash` trỏ tới file ESP Web Tools của bản mới nhất có đủ `parts`.

## File bộ biểu cảm

Nút "Xuất file" trong thẻ Biểu cảm tạo một file JSON để mang bộ mắt sang robot khác:

```json
{"kind": "robot-ruview-faces", "version": 1, "name": "Robot-8899AA", "gap": 52,
 "faces": {"normal": {"left": {"w": 36, "h": 36, "r": 8, "dy": 0}, "right": {...},
                      "lid": "none", "overlay": "none", "gaze": "lively", "blink": "normal",
                      "pupil": "slit", "mouth": "cat", "fx": "none"}, ...}}
```

Khi nhập, giá trị ngoài giới hạn được kẹp lại (rộng 4–64, cao 2–60, bo góc 0–30, lệch dọc −20…20) và trang báo số giá trị đã sửa. Khoá lạ bị bỏ qua. `pupil`, `mouth`, `fx` và `blink: "wink"` cần firmware 0.10 trở lên; với robot cũ trang bỏ các phần đó và báo cần cập nhật firmware. Giá trị hợp lệ xem bảng `face` trong [CONFIG_PROTOCOL.md](../docs/CONFIG_PROTOCOL.md).

## Yêu cầu trình duyệt

Kết nối robot dùng Web Bluetooth: Chrome hoặc Edge trên máy tính (Windows, macOS) và Chrome trên Android. Safari trên iPhone/iPad chưa hỗ trợ.

Nạp qua cáp USB dùng Web Serial: chỉ Chrome hoặc Edge trên máy tính.

## Giấy phép

- Firmware node (`firmware/node-esp32s3/`) là [RuView](https://github.com/ruvnet/RuView) kèm các bản vá cho robot, phát hành theo giấy phép MIT của RuView (`LICENSE-RuView.txt`).
- `vendor/esp-web-tools/` là ESP Web Tools của ESPHome, giấy phép Apache-2.0 (`vendor/esp-web-tools/LICENSE`).

## Bảo mật

- Mã 6 số chỉ hiện trên màn robot, không đi qua sóng. Trang và robot trao đổi khoá ECDH P-256, rồi chứng minh với nhau là cùng biết mã (HKDF-SHA256 + HMAC). Trang kiểm tra lại câu trả lời của robot trước khi tin.
- Mật khẩu WiFi được mã hoá AES-256-GCM bằng khoá của phiên trước khi gửi.
- Trang không gửi cấu hình hay mật khẩu đi đâu ngoài robot, và không lưu mật khẩu. Trình duyệt chỉ lưu (localStorage) lựa chọn bật/tắt chế độ Nâng cao và các bộ biểu cảm bạn bấm "Lưu bộ hiện tại".
