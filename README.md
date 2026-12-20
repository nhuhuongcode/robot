# Robot RuView: trang cấu hình và firmware phát hành

Trang web: **https://nhuhuongcode.github.io/robot/**

Repo này chỉ chứa phần công khai của dự án Robot RuView:

| Đường dẫn | Nội dung |
|---|---|
| `index.html` | Trang giới thiệu và (sắp tới) trang cấu hình robot qua Web Bluetooth |
| `firmware/manifest.json` | Danh sách bản firmware theo từng board: phiên bản, đường dẫn, SHA-256, kích thước |
| `firmware/<board>/<version>/firmware.bin` | File firmware để robot tự cập nhật qua WiFi (OTA) |

Mã nguồn firmware nằm ở một repo riêng.

## Định dạng `firmware/manifest.json`

```json
{
  "schema": 1,
  "updated": "2026-12-20",
  "boards": {
    "esp32": {
      "label": "ESP32-WROOM-32 DevKit",
      "latest": "0.6.0",
      "versions": [
        {
          "version": "0.6.0",
          "file": "firmware/esp32/0.6.0/firmware.bin",
          "sha256": "<64 ký tự hex>",
          "size": 1314897,
          "date": "2026-12-20",
          "notes": "Cấu hình qua Bluetooth, cấp WiFi, OTA"
        }
      ]
    }
  }
}
```

Robot báo board của mình qua lệnh `hello` (`"board": "esp32"`). Trang chọn đúng mục trong `boards`, gửi `ota.start` với URL đầy đủ của `file` và `sha256`. Robot chỉ chạy bản mới khi SHA-256 khớp.

## Yêu cầu trình duyệt

Kết nối robot dùng Web Bluetooth: Chrome hoặc Edge trên máy tính (Windows, macOS) và Android. Safari trên iPhone/iPad chưa hỗ trợ.
