import { AzureCliCredential } from "@azure/identity";

/**
 * チャットメソッド
 * @param prompt
 * @param env
 * @param credential
 * @param request
 * @returns
 */
export async function chat(
  prompt: string,
  env: Record<string, string | undefined> = Bun.env,
  credential: Pick<AzureCliCredential, "getToken"> = new AzureCliCredential(),
  request: (url: string, options: RequestInit) => Promise<Response> = fetch,
) {
  // 環境変数からエンドポイントとデプロイ名を取得する
  const endpoint = env.AZURE_OPENAI_ENDPOINT;
  const deployment = env.AZURE_OPENAI_DEPLOYMENT?.trim();

  if (!endpoint || !/^https:\/\/[a-z0-9-]+\.openai\.azure\.com$/i.test(endpoint) || !deployment) {
    throw new Error("AZURE_OPENAI_ENDPOINT と AZURE_OPENAI_DEPLOYMENT を確認してください。");
  }
  if (!prompt.trim() || prompt.length > 2000) {
    throw new Error("質問は1〜2000文字で入力してください。");
  }

  // 認証トークンを取得する
  const token = await credential.getToken("https://cognitiveservices.azure.com/.default")
    .catch(() => { throw new Error("Azure CLI の認証に失敗しました。az login を確認してください。"); });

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
      messages: [{ role: "user", content: prompt }],
      max_completion_tokens: 128,
    }),
  });

  if (!response.ok) {
    const hints: Record<number, string> = {
      401: "ログイン先を確認してください。",
      403: "推論ロールと反映状況を確認してください。",
      404: "エンドポイントとデプロイ名を確認してください。",
      429: "利用制限です。時間を置いて再実行してください。",
    };
    throw new Error(`Foundry HTTP ${response.status} ${hints[response.status] ?? ""}`);
  }
  // レスポンスを解析する
  const result = await response.json();
  const text = result?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new Error("テキスト応答がありません。");
  return { text: text.trim(), model: result.model, usage: result.usage };
}
