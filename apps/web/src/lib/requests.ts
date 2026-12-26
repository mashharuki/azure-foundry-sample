import { chatPath, type ChatRequest, type Reply } from "@foundry/api-specs";
import { errorSchema, eventSchema, readSse } from "shared";
import type { Session } from "./auth";

// 開発時は相対パスを Vite が転送する。静的サイトではビルド時に指定した Container Apps の URL を使う。
const api = import.meta.env.VITE_API_URL ?? "";
export class ApiError extends Error {}

export async function request(path: string, session?: Session, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  // 認証済みの操作だけトークンを取得する。起動時のヘルスチェックとデモは匿名で呼び出せる。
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

// 質問の JSON と認証ヘッダーを POST で送るため、Fetch で SSE を読み取る。
// delta は表示用の差分で、保存結果を含む done を受け取るまで送信処理を完了させない。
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
  // 終端イベントを受け取らずに切断された場合、保存が完了したかどうかを画面側では確定できない。
  throw new ApiError("回答の受信が途中で切れました。もう一度お試しください。");
}
