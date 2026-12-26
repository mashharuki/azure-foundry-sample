import { chatPath, type ChatRequest, type Reply } from "@foundry/api-specs";
import { errorSchema, eventSchema, readSse } from "shared";
import type { Session } from "./auth";

const api = import.meta.env.VITE_API_URL ?? "";
export class ApiError extends Error {}

export async function request(path: string, session?: Session, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (session) {
    const token = await session.token().catch(() => { throw new ApiError("ログインし直してください。"); });
    headers.set("Authorization", "Bearer " + token);
  }
  const response = await fetch(api + path, {
    signal: AbortSignal.timeout(60000), ...init, headers, redirect: "error", cache: "no-store",
  });
  if (!response.ok) {
    const failure = errorSchema.safeParse(await response.json().catch(() => null));
    throw new ApiError(failure.success ? failure.data.error : "API リクエストに失敗しました。");
  }
  return response;
}

export async function streamReply(body: ChatRequest, session: Session | undefined,
    signal: AbortSignal, update: (text: string) => void): Promise<Reply> {
  const response = await request(chatPath, session, {
    method: "POST", headers: {"Content-Type":"application/json", Accept:"text/event-stream"},
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  });
  if (response.body) {
    for await (const value of readSse(response.body)) {
      const event = eventSchema.parse(JSON.parse(value));
      if (event.type === "delta") update(event.text);
      else if (event.type === "done") return event.reply;
      else throw new ApiError(event.error);
    }
  }
  throw new ApiError("回答の受信が途中で切れました。もう一度お試しください。");
}
