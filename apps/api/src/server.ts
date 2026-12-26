import { createApi, demo, inferAzure } from "./lib/api";

import { entra } from "./lib/auth";
import { credential } from "./lib/client";
import { cosmosHistory } from "./lib/history";

function required(name: string) {
  const value = Bun.env[name];
  if (!value) throw new Error(name + " が必要です。");
  return value;
}
const { CHAT_MODE, WEB_ORIGIN, PORT, HOST } = Bun.env;
if (CHAT_MODE !== "demo" && CHAT_MODE !== "azure") throw new Error("CHAT_MODE must be demo or azure");
const server = Bun.serve({
  hostname: HOST ?? "127.0.0.1",
  port: Number(PORT ?? 3000),
  idleTimeout: 60,
  // 添付と会話履歴が JSON のエスケープで膨らむ分も含めて制限する。
  maxRequestBodySize: 384_000,
  fetch: CHAT_MODE === "demo" ? createApi(WEB_ORIGIN ?? "http://127.0.0.1:5173", demo) :
    createApi(WEB_ORIGIN ?? "http://127.0.0.1:5173", inferAzure, undefined, {
      authenticate: entra(required("ENTRA_TENANT_ID"), required("ENTRA_API_ID"), required("ENTRA_SPA_ID")),
      history: cosmosHistory(required("COSMOS_ENDPOINT"), credential),
    }),
});
console.log("Chat API", server.url.href, CHAT_MODE);
