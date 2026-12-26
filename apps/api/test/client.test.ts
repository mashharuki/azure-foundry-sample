import { test } from "bun:test";
import assert from "node:assert/strict";
import { chat } from "../src/lib/client.ts";

const env = {
  AZURE_OPENAI_ENDPOINT: "https://sample.openai.azure.com",
  AZURE_OPENAI_DEPLOYMENT: "sample-chat",
};
const credential = {
  getToken: async () => ({ token: "mock", expiresOnTimestamp: Date.now() + 60000 }),
};

test("デプロイ名と Entra トークンで1回だけ呼び出す", async () => {
  let count = 0;
  const result = await chat([{role: "user", content: "桜"}], env, credential, async (url, options) => {
    count++;
    assert.equal(url, "https://sample.openai.azure.com/openai/v1/chat/completions");
    assert.equal(new Headers(options?.headers).get("Authorization"), "Bearer mock");
    const body = JSON.parse(String(options?.body));
    assert.equal(body.model, "sample-chat");
    assert.equal(body.max_completion_tokens, 512);
    assert.ok(options?.signal);
    return Response.json({ choices: [{ message: { content: " 花 " } }] });
  });
  assert.equal(result.text, "花");
  assert.equal(count, 1);
});

test("設定不足と外部ドメインを認証前に拒否する", async () => {
  for (const config of [{}, { ...env, AZURE_OPENAI_ENDPOINT: "https://example.org" }]) {
    await assert.rejects(chat([{role: "user", content: "桜"}], config, credential, async () => assert.fail()), /ENDPOINT/);
  }
});

test("認証失敗時に内部エラーを表示しない", async () => {
  const failed = { getToken: async () => { throw new Error("private"); } };
  await assert.rejects(chat([{role: "user", content: "桜"}], env, failed, async () => assert.fail()), /認証/);
});

for (const status of [401, 403, 404, 429]) {
  test(`HTTP ${status} を通知する`, async () => {
    await assert.rejects(chat([{role: "user", content: "桜"}], env, credential, async () => new Response(null, { status })),
      {status});
  });
}

test("タイムアウト時は再試行しない", async () => {
  let count = 0;
  await assert.rejects(chat([{role: "user", content: "桜"}], env, credential, async () => {
    count++;
    throw new DOMException("timeout", "TimeoutError");
  }), { name: "TimeoutError" });
  assert.equal(count, 1);
});

test("空の応答を成功扱いしない", async () => {
  await assert.rejects(chat([{role: "user", content: "桜"}], env, credential, async () => Response.json({ choices: [] })),
    /テキスト応答/);
});

test("Foundry の UTF-8 と CRLF が分割されても差分を復元し、途中切断を拒否する", async () => {
  const parts: string[] = [];
  const data = ["桜","の花"].map(content => "data: " + JSON.stringify({
    model:"test", choices:[{delta:{content}}],
  }) + "\r\n\r\n").join("");
  const run = (suffix: string) => chat([{role:"user",content:"花"}], env, credential, async (_, options) => {
    assert.equal(JSON.parse(String(options.body)).stream, true);
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(data + suffix)) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }));
  }, part => parts.push(part));
  assert.deepEqual(await run("data: [DONE]\n\n"), {text:"桜の花",model:"test"});
  assert.deepEqual(parts, ["桜","の花"]);
  await assert.rejects(run(""), /切断/);
});
