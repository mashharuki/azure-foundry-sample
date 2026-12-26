import { z } from "zod";
import type { Attachment, ApiError, ChatRequest, Health, Message, Reply, Thread, ThreadSummary, StreamEvent } from "@foundry/api-specs";

export const maxLength = 2000;
export const maxMessages = 11;
export const invalidQuestion = `質問は1〜${maxLength}文字で入力してください。`;

// OpenAPI で定義した型と、通信時に実行する検証を対応させる。
const text = z.string().max(maxLength).trim().min(1);
export const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: text,
}) satisfies z.ZodType<Message>;

// 日本語などは文字数と UTF-8 のバイト数が異なる。送信前と API の両方で同じ上限を使う。
export const maxFileBytes = 32 * 1024;
export const attachmentSchema = z.object({
  name: z.string().max(100).regex(/^[^/\\\x00-\x1f]+\.(txt|md)$/i),
  text: z.string().max(maxFileBytes).refine(value => Boolean(value.trim()) && !value.includes("\0") &&
    new TextEncoder().encode(value).length <= maxFileBytes),
}) satisfies z.ZodType<Attachment>;

// 複数ターンを許可しつつ、最後の発言は必ずユーザーの質問にする。
export const chatRequestSchema = z.object({
  agent: z.boolean().optional(),
  attachment: attachmentSchema.optional(),
  threadId: z.uuid().optional(),
  model: z.string().min(1).optional(),
  messages: z.array(messageSchema).min(1).max(maxMessages).refine(messages =>
    messages.length % 2 === 1 &&
    messages.every((message, i) => message.role === (i % 2 ? "assistant" : "user"))
  ),
}) satisfies z.ZodType<ChatRequest>;

export const replySchema = z.object({
  source: z.string().optional(),
  threadId: z.uuid().optional(),
  text,
  model: z.string().trim().min(1),
}) satisfies z.ZodType<Reply>;

export const healthSchema = z.object({
  models: z.array(z.string().min(1)).min(1).optional(),
  mode: z.enum(["demo", "azure"]),
}) satisfies z.ZodType<Health>;

export const errorSchema = z.object({
  error: z.string().trim().min(1),
}) satisfies z.ZodType<ApiError>;

export const summarySchema = z.object({
  id: z.uuid(), title: z.string(), updatedAt: z.iso.datetime(),
}) satisfies z.ZodType<ThreadSummary>;
export const threadSchema = summarySchema.extend({
  messages: z.array(messageSchema.extend({source: z.string().optional(), model: z.string().optional()})),
}) satisfies z.ZodType<Thread>;
// type を先に判定し、表示用の差分・確定した回答・エラーにそれぞれ必要な値を検証する。
export const eventSchema = z.discriminatedUnion("type", [
  z.object({type: z.literal("delta"), text: z.string()}),
  z.object({type: z.literal("done"), reply: replySchema}),
  z.object({type: z.literal("error"), error: z.string()}),
]) satisfies z.ZodType<StreamEvent>;

// TCP のチャンク境界と SSE のイベント境界は一致しない。UTF-8 と改行を復元してから分割する。
export async function* readSse(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const lines = buffer.slice(0, boundary.index).split(/\r?\n/);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        // 複数の data 行は改行でつなぐ。コメント行や空の通知は JSON として解析しない。
        const data = lines.filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart());
        if (data.length) yield data.join("\n");
      }
      if (done) return;
      // イベントの区切りが届かない場合に、未処理の文字列が際限なく増えるのを防ぐ。
      if (buffer.length > 262144) throw new Error("SSE event too large");
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
