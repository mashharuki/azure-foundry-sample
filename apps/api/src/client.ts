import { AzureCliCredential, ManagedIdentityCredential } from "@azure/identity";
import type { Message } from "@foundry/api-specs";

export class InferenceError extends Error {
  readonly status: number;
  constructor(status: number) { super("Foundry inference failed"); this.status = status; }
}

const credential = Bun.env.AZURE_CLIENT_ID
  ? new ManagedIdentityCredential({ clientId: Bun.env.AZURE_CLIENT_ID })
  : new AzureCliCredential();

export async function chat(
  messages: Message[],
  env: Record<string, string | undefined> = Bun.env,
  auth: Pick<AzureCliCredential, "getToken"> = credential,
  request: (url: string, options: RequestInit) => Promise<Response> = fetch,
) {
  // 環境変数からエンドポイントとデプロイ名を取得する
  const endpoint = env.AZURE_OPENAI_ENDPOINT;
  const deployment = env.AZURE_OPENAI_DEPLOYMENT?.trim();

  if (!endpoint || !/^https:\/\/[a-z0-9-]+\.openai\.azure\.com$/i.test(endpoint) || !deployment) {
    throw new Error("AZURE_OPENAI_ENDPOINT と AZURE_OPENAI_DEPLOYMENT を確認してください。");
  }
  // 認証トークンを取得する
  const token = await auth.getToken("https://cognitiveservices.azure.com/.default")
    .catch(() => { throw new Error("Azure の認証に失敗しました。"); });

  // チャット API を呼び出す
  const response = await request(`${endpoint}/openai/v1/chat/completions`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: `Bearer ${token.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: deployment,
      messages,
      max_completion_tokens: 512,
    }),
  });

  if (!response.ok) throw new InferenceError(response.status);
  // レスポンスを解析する
  const result = await response.json();
  const text = result?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("テキスト応答がありません。");
  return { text: text.trim(), model: result.model, usage: result.usage };
}
