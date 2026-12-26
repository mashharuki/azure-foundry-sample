import { web } from "@e2e-dev/web";

const app = {
  permissions: { "clipboard-write": "grant" as const },
  url: "http://127.0.0.1:5187",
  command: { executable: "bun", args: ["run", "dev:e2e"], log: ".e2e/logs/app.log" },
};
export default {
  tests: "tests/**/*.e2e.ts",
  targets: [
    { name: "desktop", engine: web(), app },
    { name: "mobile", engine: web({ viewport: { width: 390, height: 844 } }), app },
  ],
};
