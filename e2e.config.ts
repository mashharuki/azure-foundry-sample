import { web } from "@e2e-dev/web";

const app = {
  // コピー操作の検証に必要な書き込み権限だけをテスト用ブラウザに付与する。
  permissions: { "clipboard-write": "grant" as const },
  url: "http://127.0.0.1:5187",
  // 開発中のブラウザと干渉しないよう、デモ専用のポートで API と画面を起動する。
  command: { executable: "bun", args: ["run", "dev:e2e"], log: ".e2e/logs/app.log" },
};
export default {
  tests: "tests/**/*.e2e.ts",
  targets: [
    { name: "desktop", engine: web(), app },
    { name: "mobile", engine: web({ viewport: { width: 390, height: 844 } }), app },
  ],
};
