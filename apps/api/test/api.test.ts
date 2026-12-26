import { expect, test } from "bun:test";
import { createApi, demo } from "../src/api";
import { InferenceError } from "../src/client";

const origin = "https://sample.z11.web.core.windows.net";
const message = { role: "user", content: "Azure" };
function post(messages: unknown, source = origin) {
  return new Request("https://example.org/api/chat", {
    method: "POST", headers: { origin: source, "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  });
}

test("静的サイトからの preflight と質問を受け付ける", async () => {
  const api = createApi(origin, demo);
  const request = post([message]);
  const cors = await api(new Request(request.url, { method: "OPTIONS", headers: {origin} }));
  expect(cors.status).toBe(204);
  expect(cors.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  const result = await api(request);
  expect((await result.json()).text).toContain("Blob Storage");
});

test("別オリジン、権限の偽装、長すぎる履歴を推論前に拒否する", async () => {
  let calls = 0;
  const api = createApi(origin, async () => { calls++; return {text: "", model: ""}; });
  expect((await api(post([message], "https://other.example"))).status).toBe(403);
  for (const input of [[], null, [{...message, role: "system"}], [message,message],
    [{...message, content: "a".repeat(2001)}], Array(13).fill(message)]) {
    expect((await api(post(input))).status).toBe(400);
  }
  expect(calls).toBe(0);
});

test("上流の利用制限をクライアントに通知する", async () => {
  const api = createApi(origin, async () => { throw new InferenceError(429); });
  expect((await api(post([message]))).status).toBe(429);
});
