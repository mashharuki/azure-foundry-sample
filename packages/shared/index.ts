import { z } from "zod";
import type { ApiError, ChatRequest, Health, Message, Reply } from "@foundry/api-specs";

export const maxLength = 2000;
export const maxMessages = 11;
export const invalidQuestion = `質問は1〜${maxLength}文字で入力してください。`;

// OpenAPI で定義した型と、通信時に実行する検証を対応させる。
const text = z.string().max(maxLength).trim().min(1);
export const messageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: text,
}) satisfies z.ZodType<Message>;

// 複数ターンを許可しつつ、最後の発言は必ずユーザーの質問にする。
export const chatRequestSchema = z.object({
  model: z.string().min(1).optional(),
  messages: z.array(messageSchema).min(1).max(maxMessages).refine(messages =>
    messages.length % 2 === 1 &&
    messages.every((message, i) => message.role === (i % 2 ? "assistant" : "user"))
  ),
}) satisfies z.ZodType<ChatRequest>;

export const replySchema = z.object({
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
