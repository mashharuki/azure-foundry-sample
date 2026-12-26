import { expect, test } from "bun:test";
import { chatRequestSchema, errorSchema, healthSchema, maxLength, maxMessages, replySchema } from "../src/index";

test("共有上限と OpenAPI の定義が一致する", async () => {
  const yaml = await Bun.file(import.meta.dir + "/../../api-specs/openapi.yaml").text();
  const spec = Bun.YAML.parse(yaml) as {
    components: { schemas: Record<string, { properties: Record<string, { maxItems?: number; maxLength?: number }> }> };
  };
  const { Message, ChatRequest, ChatReply } = spec.components.schemas;
  expect(Message!.properties.content!.maxLength).toBe(maxLength);
  expect(ChatRequest!.properties.messages!.maxItems).toBe(maxMessages);
  expect(ChatReply!.properties.text!.maxLength).toBe(maxLength);
});

test("最大5往復と最後の質問を受け取り、想定外のキーを取り除く", () => {
  const messages = Array.from({ length: maxMessages }, (_, i) => ({
    role: i % 2 ? "assistant" : "user", content: " 内容 ", extra: true,
  }));
  expect(chatRequestSchema.parse({messages}).messages.at(-1)).toEqual({role: "user", content: "内容"});
  expect(chatRequestSchema.safeParse({messages: [...messages, ...messages.slice(1, 3)]}).success).toBe(false);
});

test("空白のみ、文字数超過、アシスタントで終わる会話を拒否する", () => {
  const valid = {role: "user", content: "あ".repeat(maxLength)};
  expect(chatRequestSchema.safeParse({messages: [valid]}).success).toBe(true);
  for (const messages of [
    [{...valid, content: "   "}],
    [{...valid, content: valid.content + "あ"}],
    [valid, {role: "assistant", content: "回答"}],
  ]) expect(chatRequestSchema.safeParse({messages}).success).toBe(false);
});

test("不明なモードや欠損した応答を拒否する", () => {
  expect(healthSchema.safeParse({mode: "other"}).success).toBe(false);
  expect(replySchema.safeParse({text: "回答"}).success).toBe(false);
  expect(errorSchema.safeParse({error: " "}).success).toBe(false);
});

test("添付の種類・パス・バイト数・空の本文を検証する", () => {
  const valid = (name:string, text:string) => chatRequestSchema.safeParse({
    messages:[{role:"user",content:"質問"}],attachment:{name,text},
  }).success;
  expect(valid("案内.md","テスト")).toBe(true);
  expect(valid("案内.pdf","テスト")).toBe(false);
  expect(valid("../案内.txt","テスト")).toBe(false);
  expect(valid("案内.txt","桜".repeat(11000))).toBe(false);
  expect(valid("案内.txt","  ")).toBe(false);
});
