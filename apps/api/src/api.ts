import { chatRequestSchema, errorSchema, healthSchema, invalidQuestion, maxLength, replySchema } from "shared";
import { chatPath, healthPath, type ApiError, type Health, type Message, type Reply } from "@foundry/api-specs";
import { chat, InferenceError } from "./client";


const defaultModels = { "gpt-4.1-mini": Bun.env.AZURE_OPENAI_DEPLOYMENT ?? "sample-chat" };
const demoModels = { "gpt-4.1-mini": "demo", "gpt-oss-120b": "demo-oss" };

async function inferAzure(messages: Message[], deployment: string) {
  return chat(messages, {
    AZURE_OPENAI_ENDPOINT: Bun.env.AZURE_OPENAI_ENDPOINT,
    AZURE_OPENAI_DEPLOYMENT: deployment,
  });
}

export async function demo(messages: Message[], deployment = "demo"): Promise<Reply> {
  const question = messages.at(-1)!.content;
  const text = /Terraform/i.test(question) ? "Terraform は、クラウドの構成をコードで管理するツールです。plan で変更内容を確認し、apply で反映します。"
    : /React|Vite/i.test(question) ? "### React と Vite の役割\n\n- **React** で画面を組み立てます。\n- **Vite** で静的ファイルにビルドします。\n\n---\n\nブラウザが API に質問を送ります。"
    : /Azure|Foundry/i.test(question) ? "Azure では Blob Storage が画面を配信し、Container Apps の API がマネージド ID で Microsoft Foundry を呼び出します。"
    : `「${question.slice(0, 60)}」を受け取りました。これはデモの${(messages.length + 1) / 2}回目の返信です。Azure、React、Terraform の例を試せます。`;
  return {
    text: deployment === "demo-oss" ? "### 要点まとめ\n\n" + text : text,
    model: deployment === "demo-oss" ? "gpt-oss-120b (デモ)" : "gpt-4.1-mini (デモ)",
  };
}

export function createApi(
  origin: string,
  infer: (messages: Message[], deployment: string) => Promise<Reply> = inferAzure,
  deployments: Record<string, string> = infer === demo ? demoModels : defaultModels,
) {
  const models = Object.keys(deployments);
  if (!models.length) throw new Error("モデルが未設定です。");
  return async (req: Request) => {
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
    };
    const json = (data: Reply | ApiError | Health, status = 200) => Response.json("error" in data ? errorSchema.parse(data) : data, { status, headers });
    const path = new URL(req.url).pathname;
    if (path === healthPath && req.method === "GET") return json(healthSchema.parse({ models, mode: infer === demo ? "demo" : "azure" }));
    if (path !== chatPath) return json({ error: "Not found" }, 404);
    const source = req.headers.get("origin");
    if (source && source !== origin) return new Response(null, { status: 403 });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "JSON only" }, 415);
    const body = await req.json().catch(() => null);
    const request = chatRequestSchema.safeParse(body);
    if (!request.success) return json({ error: invalidQuestion + "会話の順序も確認してください。" }, 400);
    const selected = request.data.model ?? models[0];
    if (!Object.hasOwn(deployments, selected)) return json({ error: "選択できないモデルです。" }, 400);
    try {
      const { text, model } = await infer(request.data.messages, deployments[selected]);
      return json(replySchema.parse({ text: text.slice(0, maxLength), model }));
    } catch (error) {
      if (error instanceof InferenceError && error.status === 429) return json({ error: "利用上限に達しました。少し待ってください。" }, 429);
      if (error instanceof Error && error.name === "TimeoutError") return json({ error: "応答がタイムアウトしました。" }, 504);
      return json({ error: "Foundry への接続に失敗しました。設定と権限を確認してください。" }, 502);
    }
  };
}
