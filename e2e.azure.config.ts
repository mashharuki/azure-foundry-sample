import { web } from "@e2e-dev/web";

// 課金が発生するため、デモテストの対象から分離して明示実行する。
declare const process: { env: { AZURE_WEB_URL?: string } };
const url = process.env.AZURE_WEB_URL;
if (!url || !/^https:\/\/[a-z0-9]+\.z\d+\.web\.core\.windows\.net\/?$/.test(url)) {
  throw new Error("Terraform の web_url を AZURE_WEB_URL に指定してください。");
}
export default {
  tests: "tests/azure.live.ts",
  targets: [{ name: "azure", engine: web(), app: { url } }],
};
