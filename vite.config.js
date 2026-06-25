import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 👉 Đổi "ten-repo-cua-ban" thành đúng tên repo GitHub của bạn (xem README.md, bước 5)
export default defineConfig({
  plugins: [react()],
  base: "/shopgips/",
});
