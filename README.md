# BinB — Không gian quản lý dự án & bảng Kanban

Ứng dụng web **Multi-Page Application (MPA)** thuần **HTML5, CSS3, Vanilla JS (ES6 Modules)** và **Firebase v10.12.2 Modular SDK** qua CDN (không dùng framework, không bundler). Thiết kế monochrome độ tương phản cao theo [design.md](design.md), hỗ trợ Light/Dark mode không chớp trắng (`Ctrl+Shift+L` / `Cmd+R`).

---

## 1. Cấu trúc 9 trang

| Trang | Chức năng chính |
| :--- | :--- |
| `index.html` | Trang khởi đầu tối giản, xem trước bảng Kanban 3 cột, tự đổi CTA sang `Vào dự án` khi đã đăng nhập. |
| `login.html` | Đăng nhập với 3 phương thức (Email, Facebook, Mail Trường Thủy Lợi `@tlu.edu.vn`) theo hiệu ứng Prompt `#402`. |
| `register.html` | Đăng ký tài khoản mới, tự gắn nhãn `Sinh viên TLU`, chọn vai trò và lưu hồ sơ vào `users/{uid}`. |
| `projects.html` | Danh sách dự án real-time (`onSnapshot`), tạo/xóa dự án, tạo nhanh dự án mẫu kèm 5 công việc. |
| `board.html` | Bảng Kanban 3 cột (`To Do`, `In Progress`, `Done`) dùng thuần HTML5 Drag & Drop, tìm kiếm, lọc ưu tiên, mời thành viên. |
| `task-detail.html` | Chi tiết công việc 2 cột (65/35), checklist tiến độ `%`, bình luận real-time, đổi nhanh trạng thái và xóa. |
| `task-form.html` | Biểu mẫu 2 chế độ: Tạo công việc mới (`?projectId=...`) và Chỉnh sửa công việc (`?projectId=...&taskId=...`). |
| `my-tasks.html` | Tổng hợp việc được giao trên mọi dự án (truy vấn an toàn không cần Composite Index), đổi trạng thái tại chỗ. |
| `profile.html` | Tải ảnh đại diện miễn phí trên Spark plan (Canvas cắt vuông `256×256` WebP/JPEG `< 40KB` lưu Firestore), sửa hồ sơ & thống kê cá nhân. |

Thư mục nền tảng dùng chung:
- `css/`: `tokens.css`, `base.css`, `avatar-menu.css`, `landing.css`, `auth.css`, `projects.css`, `board.css`, `task-detail.css`, `task-form.css`, `my-tasks.css`, `profile.css`.
- `js/`: `theme.js`, `firebase-config.js`, `auth-guard.js`, `shell.js` và script riêng cho từng trang.

---

## 2. Chạy cục bộ với VS Code Live Server

Do ứng dụng dùng **ES6 Modules** (`<script type="module">`), cần chạy qua HTTP server thay vì mở trực tiếp `file://`:

1. Mở thư mục `binb` bằng **VS Code**.
2. Cài extension **Live Server** (`ritwickdey.LiveServer`).
3. Nhấp chuột phải vào `index.html` → chọn **Open with Live Server** (mặc định mở tại `http://127.0.0.1:5500/index.html`).

Hoặc chạy nhanh bằng Python trên terminal:
```bash
python3 -m http.server 5500
```

> **Chế độ xem thử (`DEMO_MODE`):** Khi chưa dán API Key thật vào `js/firebase-config.js`, `DEMO_MODE` tự động bật và lưu dữ liệu vào `localStorage` để chạy thử đủ 9 trang ngay lập tức.

---

## 3. Cấu hình Firebase (`js/firebase-config.js`)

1. Truy cập [Firebase Console](https://console.firebase.google.com/) → tạo dự án mới (gói **Spark miễn phí**, không cần bật Billing hay Firebase Storage).
2. Vào **Project settings** → **General** → **Your apps** → nhấn biểu tượng **Web (`</>`)** để đăng ký ứng dụng và lấy đối tượng `firebaseConfig`.
3. Mở `js/firebase-config.js` và thay các giá trị `YOUR_...` bằng thông số thật của bạn:

```js
export const firebaseConfig = {
  apiKey: 'AIzaSy...',
  authDomain: 'your-project.firebaseapp.com',
  projectId: 'your-project',
  storageBucket: 'your-project.appspot.com',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abcdef123456',
};
```

Ngay khi thay giá trị thật, `DEMO_MODE` sẽ tự động chuyển về `false`.

---

## 4. Bật Authentication trên Firebase Console

Vào **Build → Authentication → Sign-in method**:

1. **Email/Password:** Bật **Enable** → nhấn **Save**.
2. **Facebook:**
   - Tạo ứng dụng tại [Meta for Developers](https://developers.facebook.com/) (sản phẩm **Facebook Login for Business / Consumer**).
   - Sao chép **App ID** và **App Secret** dán vào mục **Facebook** trên Firebase Console.
   - Sao chép **OAuth redirect URI** từ Firebase Console dán vào mục **Valid OAuth Redirect URIs** trên Meta Developers.
3. **Google (tùy chọn cho nút đăng nhập nhanh `@tlu.edu.vn`):** Bật **Google** và chọn email hỗ trợ.
4. Vào **Authentication → Settings → Authorized domains**: thêm `localhost` và `127.0.0.1` (nếu chưa có).

---

## 5. Firestore Security Rules cơ bản

Vào **Build → Firestore Database → Create database** (Production mode), sau đó dán bộ quy tắc sau vào tab **Rules**:

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isSignedIn() {
      return request.auth != null;
    }

    function userEmail() {
      return request.auth.token.email != null
        ? request.auth.token.email.lower()
        : '';
    }

    function isProjectMember(projectData) {
      return projectData.ownerId == request.auth.uid
        || (userEmail() != '' && userEmail() in projectData.memberEmails);
    }

    // Hồ sơ người dùng: thành viên đã đăng nhập đọc được tên/avatar; chỉ chính chủ mới sửa
    match /users/{uid} {
      allow read: if isSignedIn();
      allow create, update: if isSignedIn() && request.auth.uid == uid;
      allow delete: if false;
    }

    // Dự án & subcollections (tasks, comments)
    match /projects/{projectId} {
      allow read: if isSignedIn() && isProjectMember(resource.data);
      allow create: if isSignedIn() && request.resource.data.ownerId == request.auth.uid;
      allow update: if isSignedIn() && isProjectMember(resource.data);
      allow delete: if isSignedIn() && resource.data.ownerId == request.auth.uid;

      match /tasks/{taskId} {
        allow read, write: if isSignedIn()
          && isProjectMember(get(/databases/$(database)/documents/projects/$(projectId)).data);

        match /comments/{commentId} {
          allow read, create: if isSignedIn()
            && isProjectMember(get(/databases/$(database)/documents/projects/$(projectId)).data);
          allow delete: if isSignedIn() && (
            resource.data.authorUid == request.auth.uid ||
            get(/databases/$(database)/documents/projects/$(projectId)).data.ownerId == request.auth.uid
          );
        }
      }
    }
  }
}
```
