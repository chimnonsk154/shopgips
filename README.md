# Studio Túi Sticker — Hướng dẫn đưa lên web thật

Code đã chạy thử và build thành công. Làm theo đúng thứ tự dưới đây là sẽ lên web được.

---

## Bước 1 — Tạo project Firebase (chỗ lưu mẫu túi/sticker)

1. Vào https://console.firebase.google.com → **Add project** → đặt tên tuỳ ý (vd `studio-tui-sticker`) → bỏ Google Analytics cũng được, không bắt buộc.
2. Trong project, vào menu trái **Build → Firestore Database** → **Create database** → chọn **Start in production mode** → chọn khu vực gần VN (vd `asia-southeast1`).
3. Vào tab **Rules** của Firestore, xoá hết và dán đoạn sau, rồi bấm **Publish**:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /bags/{id} {
      allow read: if true;
      allow write: if true;
    }
    match /stickers/{id} {
      allow read: if true;
      allow write: if true;
    }
  }
}
```

   ⚠️ **Lưu ý quan trọng**: rules này cho phép **ai cũng ghi được** vào database (không chỉ qua trang Quản lý shop có mật khẩu). Mật khẩu `shopgips` trong code chỉ là khoá ở giao diện, không phải bảo mật thật. Với 1 shop nhỏ thì rủi ro thấp, nhưng nếu sau này muốn chặt hơn, cần thêm Firebase Authentication — lúc đó nhắn lại mình hỗ trợ thêm.

4. Quay lại trang chủ project → bấm icon **</>  (Web)** để tạo Web App → đặt tên bất kỳ → **Register app**. Firebase sẽ hiện 1 đoạn `firebaseConfig` dạng:

```js
const firebaseConfig = {
  apiKey: "AIzaSy...",
  authDomain: "studio-tui-sticker.firebaseapp.com",
  projectId: "studio-tui-sticker",
  storageBucket: "studio-tui-sticker.appspot.com",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abcdef",
};
```

5. Mở file `src/firebase.js` trong project này, **dán đè** đúng 6 giá trị đó vào (giữ nguyên tên biến, chỉ thay giá trị).

---

## Bước 2 — Đưa code lên GitHub

1. Vào https://github.com → **New repository** → đặt tên, vd `studio-tui-sticker` → để **Public** → **Create repository** (không tick thêm README/license gì).
2. Ở máy bạn, mở Terminal tại thư mục project này (thư mục chứa file `package.json`) và chạy:

```bash
git init
git add .
git commit -m "Khoi tao Studio Tui Sticker"
git branch -M main
git remote add origin https://github.com/TEN-GITHUB-CUA-BAN/studio-tui-sticker.git
git push -u origin main
```

   (đổi `TEN-GITHUB-CUA-BAN` và tên repo cho đúng với repo bạn vừa tạo)

---

## Bước 3 — Sửa đường dẫn cho đúng tên repo

Mở file `vite.config.js`, sửa dòng:

```js
base: "/ten-repo-cua-ban/",
```

thành đúng tên repo bạn vừa tạo ở Bước 2, vd nếu repo tên `studio-tui-sticker` thì sửa thành:

```js
base: "/studio-tui-sticker/",
```

Sau khi sửa, lưu file, commit và push lại:

```bash
git add .
git commit -m "Sua duong dan GitHub Pages"
git push
```

---

## Bước 4 — Bật GitHub Pages

1. Vào repo trên GitHub → **Settings** → mục **Pages** (menu trái).
2. Ở **Source**, chọn **GitHub Actions** (không chọn "Deploy from a branch").
3. Vào tab **Actions** của repo, sẽ thấy workflow "Deploy to GitHub Pages" đang chạy (mỗi lần bạn push code, nó tự build và deploy lại — không cần làm gì thêm).
4. Chờ khoảng 1-2 phút, workflow chạy xong (dấu ✔ xanh) thì quay lại **Settings → Pages**, sẽ thấy link dạng:

```
https://TEN-GITHUB-CUA-BAN.github.io/studio-tui-sticker/
```

Đó là trang web thật của shop, gửi link này cho khách dùng được luôn.

---

## Sau khi đã lên web rồi

- Mỗi lần bạn sửa code và `git push`, trang sẽ tự build và cập nhật lại sau ~1-2 phút.
- Mẫu túi/sticker thêm qua trang **Quản lý shop** (mật khẩu `shopgips`) sẽ lưu vào Firebase, hiện cho **tất cả khách** xem được, không cần push code lại.
- Muốn đổi mật khẩu admin: mở `src/App.jsx`, tìm dòng `const SHOP_PASSWORD = "shopgips";`, đổi giá trị, rồi push lại.
- Ảnh túi/sticker nên dùng ảnh không quá nặng (dưới ~2-3MB trước khi tải lên) để tránh lỗi khi lưu vào Firestore.
