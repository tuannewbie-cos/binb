# BinB — Design System & Architecture Specification

Tài liệu chuẩn bắt buộc cho toàn bộ **9 giai đoạn** phát triển **BinB** (Kanban & Project Workspace). Mọi trang HTML, stylesheet CSS và module JS đều phải tuân thủ tuyệt đối các quy ước dưới đây.

---

## 1. Kiến trúc bắt buộc (MPA + Zero Build)

- **Mô hình:** Multi-Page Application (MPA) dùng thuần **HTML5**, **CSS3**, **Vanilla JS (ES6 Modules)**.
- **Backend / Auth:** **Firebase v10+ Modular SDK** (`10.12.2`) tải trực tiếp qua CDN (`https://www.gstatic.com/firebasejs/10.12.2/...`).
- **Cấm tuyệt đối:** Không sử dụng React, Vue, Svelte, Vite, Webpack, Tailwind CDN hay bất kỳ bundler / CSS framework bên ngoài nào.
- **Chế độ dự phòng (`DEMO_MODE`):** `js/firebase-config.js` tự động bật `DEMO_MODE = true` khi chưa điền API Key thật (hoặc khi mất kết nối), cho phép chạy và kiểm thử giao diện ngay lập tức.

### Cấu trúc thư mục chuẩn (cho cả 9 giai đoạn)

```text
binb/
├── design.md                # Chuẩn thiết kế & kiến trúc (tài liệu này)
├── index.html               # Giai đoạn 1: Trang giới thiệu tối giản
├── login.html               # Giai đoạn 2: Đăng nhập
├── register.html            # Giai đoạn 2: Đăng ký
├── projects.html            # Giai đoạn 3+: Danh sách dự án / Workspace
├── board.html               # Giai đoạn 4+: Bảng Kanban chi tiết
├── css/
│   ├── tokens.css           # Biến màu, khoảng cách, chuyển động (Light/Dark)
│   ├── base.css             # Reset, typography, controls, modal, toast, app-shell
│   └── <page>.css           # Style riêng cho từng trang (landing.css, auth.css, board.css...)
└── js/
    ├── theme.js             # Quản lý Light/Dark (no-FOUC, toggleTheme, shortcuts)
    ├── firebase-config.js   # Khởi tạo Firebase Auth/Firestore + DEMO_MODE
    └── <page>.js            # Logic ES6 Module riêng cho từng trang
```

---

## 2. Phong cách thị giác (Visual Philosophy)

- **Bố cục không gian làm việc kiểu Gemini:**
  - Sidebar trái đặt trên nền trang tương phản nhẹ (`--ux-page`), tách biệt rõ ràng với khung nội dung chính đặt trên bề mặt sạch (`--ux-surface`).
  - Phân tách không gian bằng **đường kẻ hairline `1px`** (`--ux-line`) và độ chênh nhẹ giữa các tầng bề mặt (`--ux-page` → `--ux-surface` → `--ux-surface-2`).
- **Bảng màu Monochrome độ tương phản cao:**
  - **Light Mode:** Nền trang `#F4F2EE` (warm stone), bề mặt chính `#FFFFFF`, mực chính `#16151B`, đường kẻ `1px` đen mờ.
  - **Dark Mode:** Nền trang `#07080D` (deep obsidian), bề mặt chính `#13141C`, mực chính `#F4F0E8`, đường kẻ `1px` trắng mờ.
  - **Accent chính:** Monochrome đảo ngược độ tương phản cao (`#16151B` trên Light, `#F4F0E8` trên Dark).
  - Màu ngữ nghĩa (`--ux-mint`, `--ux-warn`, `--ux-danger`) **chỉ dùng tiết chế** cho chấm trạng thái, cảnh báo, lỗi hoặc toast — không tô nền rực cả mảng lớn.
- **Cấm tuyệt đối về mặt thị giác:**
  - Không dùng đường kẻ màu tím, viền neon hay glow.
  - Không dùng gradient lòe loẹt / mesh gradient.
  - Không dùng bóng đổ dày kiểu Web 2.0 (chỉ cho phép shadow siêu mảnh cho popover/modal/toast nếu cần tách lớp).
  - Không gắn badge kiểu `"AI-powered"`, `"Beta AI"`, `"Smart"`, hay icon ngôi sao lấp lánh trang trí.

---

## 3. Hệ thống Token màu & chuyển động (`css/tokens.css`)

| Token | Light (`data-theme="light"`) | Dark (`data-theme="dark"`) | Vai trò |
| :--- | :--- | :--- | :--- |
| `--ux-page` | `#F4F2EE` | `#07080D` | Nền trang gốc, nền sidebar |
| `--ux-surface` | `#FFFFFF` | `#13141C` | Bề mặt nội dung chính, card, modal |
| `--ux-surface-2` | `#ECE9E2` | `#1A1C26` | Nền cột Kanban, nút phụ, hover state |
| `--ux-surface-3` | `#E2DFD7` | `#232634` | Active state, chip, thanh chọn |
| `--ux-ink` | `#16151B` | `#F4F0E8` | Văn bản chính, tiêu đề |
| `--ux-ink-2` | `#55535D` | `#A4A6B4` | Văn bản phụ, nhãn cột, metadata |
| `--ux-ink-3` | `#86838F` | `#6E7182` | Placeholder, timestamp, icon mờ |
| `--ux-line` | `rgba(22, 21, 27, 0.12)` | `rgba(244, 240, 232, 0.12)` | Đường phân cách hairline `1px` |
| `--ux-line-2` | `rgba(22, 21, 27, 0.24)` | `rgba(244, 240, 232, 0.24)` | Viền input khi hover, viền nhấn |
| `--ux-accent` | `#16151B` | `#F4F0E8` | Nút chính, focus ring, điểm nhấn |
| `--ux-accent-ink` | `#FFFFFF` | `#07080D` | Chữ/icon trên nền `--ux-accent` |
| `--ux-mint` | `#157A54` | `#3DD598` | Trạng thái hoàn thành / thành công |
| `--ux-warn` | `#A66314` | `#EAB354` | Cảnh báo / ưu tiên trung bình |
| `--ux-danger` | `#B92B27` | `#F26D6D` | Lỗi / xóa / quá hạn |
| `--ux-ease` | `cubic-bezier(0.22, 1, 0.36, 1)` | *(như Light)* | Chuyển động mượt chuẩn UI |
| `--ux-spring` | `cubic-bezier(0.34, 1.4, 0.64, 1)` | *(như Light)* | Vi tương tác (toggle, toast, modal) |

---

## 4. Kiểu chữ (Typography)

- **Font stack bắt buộc:**
  ```css
  font-family: "Inter", "Pretendard Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  ```
- **Hỗ trợ tiếng Việt:** Tải `Inter` (subset tiếng Việt qua Google Fonts với `display=swap`), kết hợp `Pretendard Variable` để hiển thị dấu tiếng Việt sắc nét.
- **Tracking mặc định:** `letter-spacing: -0.015em` trên `body` và các tiêu đề (tiêu đề hero có thể nén nhẹ tới `-0.03em`).
- **Độ nét chữ:** `-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility;`.
- **Số liệu & bộ đếm:** Luôn bật `font-variant-numeric: tabular-nums` cho số lượng thẻ, ngày tháng, ID công việc (`BB-104`).
- **Thang kích thước:**
  - Hero H1: `clamp(2rem, 4.4vw, 3.25rem)`, `line-height: 1.08`, `font-weight: 600`
  - Page Title H2: `1.375rem` (22px), `line-height: 1.25`, `font-weight: 600`
  - Section / Column Title: `0.8125rem` (13px), `font-weight: 600`
  - Body: `0.9375rem` (15px) hoặc `0.875rem` (14px), `line-height: 1.5`
  - Meta / Caption: `0.75rem` (12px), `line-height: 1.4`

---

## 5. Quy tắc Anti-AI-Slop (Bắt buộc)

Mọi trang trong BinB phải tuân thủ nguyên tắc tối giản tuyệt đối:

1. **KHÔNG viết văn mẫu quảng cáo** (ví dụ: *"Giải pháp toàn diện giúp nâng tầm hiệu suất làm việc nhóm thời đại số..."*).
2. **KHÔNG có footer nhiều cột**, bản quyền dài dòng, hay danh sách link giả.
3. **KHÔNG thêm dòng chữ mô tả/giải thích thừa** bên dưới nút bấm, dưới tiêu đề hero hoặc ở cuối trang (ví dụ: *"Miễn phí mãi mãi, không cần thẻ tín dụng"*).
4. **KHÔNG tạo khối "3 tính năng nổi bật"** hay card marketing rỗng nội dung.
5. **Chỉ giữ đúng 3 thứ:** Tiêu đề ngắn gọn (tối đa 6–8 chữ ở trang chủ), hành động chính rõ ràng, và không gian làm việc sạch sẽ.
6. **Ngôn ngữ giao diện:** Tiếng Việt tự nhiên, ngắn gọn, trực tiếp (VD: `Đăng nhập`, `Đăng ký`, `Bắt đầu ngay`, `Vào dự án`, `Tạo thẻ`). Thuật ngữ Kanban chuẩn (`To Do`, `In Progress`, `Done`) được giữ nguyên khi phù hợp ngữ cảnh.

---

## 6. Chuyển đổi Light / Dark Mode & No-FOUC

- **Thuộc tính chuẩn:** `<html data-theme="light">` hoặc `<html data-theme="dark">`.
- **Lưu trữ:** `localStorage` với khóa `binb-theme`. Nếu chưa có giá trị lưu, lấy theo `prefers-color-scheme` (mặc định `light`).
- **Chống chớp trắng (No-FOUC):** Mọi file `.html` phải đặt đoạn inline script siêu ngắn trong `<head>` ngay trước các thẻ `<link rel="stylesheet">` để gán `data-theme` đồng bộ trước lần render đầu tiên:
  ```html
  <script>
    (function () {
      try {
        var t = localStorage.getItem('binb-theme');
        if (t !== 'light' && t !== 'dark') {
          t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        }
        document.documentElement.setAttribute('data-theme', t);
        document.documentElement.style.colorScheme = t;
      } catch (e) {}
    })();
  </script>
  ```
- **API trong `js/theme.js`:**
  - `initTheme()`: Khởi tạo và đồng bộ trạng thái theme.
  - `toggleTheme()`: Đảo qua lại giữa `light` và `dark`, lưu `localStorage`, phát sự kiện `binb:themechange`.
  - `setTheme(theme)`: Đặt trực tiếp `'light'` hoặc `'dark'`.
  - `getTheme()`: Trả về theme hiện tại.
- **Cách kích hoạt cho người dùng:**
  - Nút bấm `[data-theme-toggle]` trên Header (trang công khai) hoặc trong menu Avatar (các trang workspace).
  - Phím tắt toàn cục: `Ctrl+Shift+L` (Windows/Linux), `Cmd+Shift+L` hoặc `Cmd+R` (macOS, tự bỏ qua khi con trỏ đang ở trong ô nhập liệu; dùng `Cmd+Shift+R` để tải lại trang).

---

## 7. Bố cục Workspace chuẩn (`css/base.css`)

Tất cả các trang sau khi đăng nhập (từ Giai đoạn 3 trở đi) sử dụng chung bộ class sau:

- `.app-shell`: Khung `100dvh` dạng flex ngang trên nền `--ux-page`.
- `.app-sidebar`: Cột trái cố định `252px`, nền `--ux-page`, viền phải `1px solid var(--ux-line)`, chứa logo, danh sách dự án và menu tài khoản ở đáy.
- `.app-main`: Cột phải chiếm toàn bộ không gian còn lại, nền `--ux-surface`, tổ chức theo trục dọc.
- `.app-topbar`: Thanh trên cùng cao `56px`, viền dưới `1px solid var(--ux-line)`, chứa tiêu đề/breadcrumb bên trái và các hành động nhanh + nút avatar bên phải.

---

## 8. Thành phần UI dùng chung (`css/base.css`)

- **Nút bấm:** `.btn`, `.btn-primary` (nền `--ux-accent`, chữ `--ux-accent-ink`), `.btn-secondary` (nền `--ux-surface`, viền `1px solid var(--ux-line-2)`), `.btn-ghost`, `.btn-danger`, `.btn-icon`, kích thước `.btn-sm` / mặc định / `.btn-lg`.
- **Biểu mẫu:** `.field`, `.field-label`, `.input`, `.textarea`, `.select` với viền hairline `1px` và focus ring monochrome.
- **Modal:** `.modal-backdrop` + `.modal` (`1px solid var(--ux-line)`, nền `--ux-surface`), mở bằng class `.is-open`.
- **Toast:** `.toast-region` góc dưới phải + `.toast` (`.toast-success`, `.toast-warn`, `.toast-danger`) chỉ dùng chấm màu ngữ nghĩa nhỏ, không tô nền gắt.
