import { web } from "@e2e-dev/web";

// 公開サイトにアクセスするため、デモテストの対象から分離して明示実行する。
declare const process: { env: { AZURE_WEB_URL?: string; LOCAL_SIGNIN_TEST?: string } };
// ログイン前の表示はローカルと公開サイトで同じテストを使う。ローカル実行時だけダミー設定のサーバーを起動する。
const local = process.env.LOCAL_SIGNIN_TEST === "1";
const url = local ? "http://127.0.0.1:5188" : process.env.AZURE_WEB_URL;
if (!url || !local && !/^https:\/\/[a-z0-9]+\.z\d+\.web\.core\.windows\.net\/?$/.test(url)) {
  throw new Error("Terraform の web_url を AZURE_WEB_URL に指定してください。");
}
export default {
  tests: "tests/azure.live.ts",
  targets: [{ name: "azure", engine: web(), app: {
    url,
    command: local ? { executable: "bun", args: ["run", "dev:signin"], log: ".e2e/logs/signin.log" } : undefined,
  } }],
};
