import type { paths } from "./generated";
export type { paths, components, operations } from "./generated";

// 生成ファイルは再生成で置き換わるため、アプリから参照する型名とパス定数はここで定義する。
type Chat = paths["/api/chat"]["post"];
// 同じ成功ステータスでも JSON と SSE の形式は異なる。Reply は確定した JSON 応答、StreamEvent は配信中の各イベントを表す。
export type ChatRequest = Chat["requestBody"]["content"]["application/json"];
export type Message = ChatRequest["messages"][number];
export type Reply = Chat["responses"][200]["content"]["application/json"];
export type ApiError = Chat["responses"][400]["content"]["application/json"];
export type Health = paths["/health"]["get"]["responses"][200]["content"]["application/json"];
export const chatPath = "/api/chat" satisfies keyof paths;
export const healthPath = "/health" satisfies keyof paths;

import type { components } from "./generated";
export type Thread = components["schemas"]["Thread"];
export type ThreadSummary = components["schemas"]["ThreadSummary"];
export type StreamEvent = components["schemas"]["StreamEvent"];
export const threadsPath = "/api/threads" satisfies keyof paths;
export type Attachment = components["schemas"]["Attachment"];
