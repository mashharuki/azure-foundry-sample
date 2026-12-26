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

import type { components } from "./generated";
export type Thread = components["schemas"]["Thread"];
export type ThreadSummary = components["schemas"]["ThreadSummary"];
export type StreamEvent = components["schemas"]["StreamEvent"];
export const threadsPath = "/api/threads" satisfies keyof paths;
export type Attachment = components["schemas"]["Attachment"];
