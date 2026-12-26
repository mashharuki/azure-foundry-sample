import type { paths } from "./generated";
export type { paths, components, operations } from "./generated";

type Chat = paths["/api/chat"]["post"];
export type ChatRequest = Chat["requestBody"]["content"]["application/json"];
export type Message = ChatRequest["messages"][number];
export type Reply = Chat["responses"][200]["content"]["application/json"];
export type ApiError = Chat["responses"][400]["content"]["application/json"];
export type Health = paths["/health"]["get"]["responses"][200]["content"]["application/json"];
export const chatPath = "/api/chat" satisfies keyof paths;
export const healthPath = "/health" satisfies keyof paths;
export const maxLength = 2000;
export const maxMessages = 11;

// 過去5往復と今回の質問だけを許可し、ツール指定やシステム指示の混入を防ぐ。
export function parseMessages(value: unknown): Message[] | null {
  if (!Array.isArray(value) || value.length % 2 !== 1 || value.length > maxMessages) return null;
  const messages: Message[] = [];
  for (const [i, message] of value.entries()) {
    const role = i % 2 === 0 ? "user" : "assistant";
    if (message?.role !== role || typeof message.content !== "string" ||
        !message.content.trim() || message.content.length > maxLength) return null;
    messages.push({ role, content: message.content.trim() });
  }
  return messages;
}
