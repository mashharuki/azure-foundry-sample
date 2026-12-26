import { createApi, demo } from "./api";

const { CHAT_MODE, WEB_ORIGIN, PORT, HOST } = Bun.env;
if (CHAT_MODE !== "demo" && CHAT_MODE !== "azure") throw new Error("CHAT_MODE must be demo or azure");
const server = Bun.serve({
  hostname: HOST ?? "127.0.0.1",
  port: Number(PORT ?? 3000),
  idleTimeout: 60,
  maxRequestBodySize: 100_000,
  fetch: createApi(WEB_ORIGIN ?? "http://127.0.0.1:5173", CHAT_MODE === "demo" ? demo : undefined),
});
console.log("Chat API", server.url.href, CHAT_MODE);
