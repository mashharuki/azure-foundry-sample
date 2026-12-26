import { defineConfig } from "vite";

// API と画面のポートは別々に指定する。通常開発と E2E テストを同時に起動しても衝突しないようにする。
const backend = "http://127.0.0.1:" + (process.env.PORT || 3000);
export default defineConfig({
  server: {
    host: new URL(process.env.WEB_ORIGIN || "http://127.0.0.1:5173").hostname,
    port: Number(new URL(process.env.WEB_ORIGIN || "http://127.0.0.1:5173").port),
    proxy: { "/api": backend, "/health": backend },
  },
  build: {
    rollupOptions: {
      output: {
        // 通信データの検証に使う Zod を独立したファイルに分け、画面だけの更新時にキャッシュを再利用しやすくする。
        manualChunks(id) {
          if (id.includes("/node_modules/zod/")) return "validation";
        },
      },
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
        warn(warning);
      },
    },
  },
});
