import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  // GitHub Pages 的地址带仓库名，发布时由 BASE_PATH 传入
  base: process.env.BASE_PATH ?? "/",
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
  build: { chunkSizeWarningLimit: 700 },
  // 在设置页显示版本。发布机器用的是世界时，统一换成北京时间
  define: { __BUILD_TIME__: JSON.stringify(new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).slice(0, 16)) },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "旺旺记账本",
        short_name: "旺旺记账",
        description: "说一句话就能记账，账单只存在你的浏览器里",
        lang: "zh-CN",
        display: "standalone",
        background_color: "#fbf6f2",
        theme_color: "#c8201f",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png}"],
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
});
