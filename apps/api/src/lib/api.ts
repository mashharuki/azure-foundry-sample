import { agent, search, type Options } from "./tools";
import { chatPath, healthPath, threadsPath, type Message, type Reply, type StreamEvent } from "@foundry/api-specs";
import { chatRequestSchema, errorSchema, healthSchema, invalidQuestion, maxLength, maxMessages, replySchema } from "shared";
import { chat, InferenceError } from "./client";
import type { HistoryStore } from "./history";


// 画面に公開する名前と推論先のデプロイ名を分ける。デモ用の選択肢は Azure に送らない。
const defaultModels = { "gpt-4.1-mini": Bun.env.AZURE_OPENAI_DEPLOYMENT ?? "sample-chat" };
const demoModels = { "gpt-4.1-mini": "demo", "gpt-oss-120b": "demo-oss" };

export async function inferAzure(messages: Message[], deployment: string, delta?: Delta, signal?: AbortSignal, options?: Options) {
  return chat(messages, {
    AZURE_OPENAI_ENDPOINT: Bun.env.AZURE_OPENAI_ENDPOINT,
    AZURE_OPENAI_DEPLOYMENT: deployment,
  }, undefined, undefined, delta, signal, options);
}

// デモは添付の有無でツールを選ぶ。資料検索と MCP 通信は本番と同じ実装を通す。
export async function demo(messages: Message[], deployment = "demo", _delta?: Delta, signal?: AbortSignal, options: Options = {}): Promise<Reply> {
  const question = messages.at(-1)!.content;
  const model = deployment === "demo-oss" ? "gpt-oss-120b (デモ)" : "gpt-4.1-mini (デモ)";
  if (options.agent || options.attachment) {
    const evidence = options.agent ? (await agent(options.attachment, async () => ({
      id:"demo", type:"function", function: options.attachment
        ? {name:"search_file", arguments:JSON.stringify({query:question})}
        : {name:"japan_time", arguments:"{}"},
    }),signal)).evidence : search(options.attachment!,question);
    return {model, source:evidence.source, text:"デモの取得結果\n\n" + evidence.text.slice(0, 400)};
  }
  const text = /Terraform/i.test(question) ? "Terraform は、クラウドの構成をコードで管理するツールです。plan で変更内容を確認し、apply で反映します。"
    : /React|Vite/i.test(question) ? "### React と Vite の役割\n\n- **React** で画面を組み立てます。\n- **Vite** で静的ファイルにビルドします。\n\n---\n\nブラウザが API に質問を送ります。"
    : /Azure|Foundry/i.test(question) ? "Azure では Blob Storage が画面を配信し、Container Apps の API がマネージド ID で Microsoft Foundry を呼び出します。"
    : `「${question.slice(0, 60)}」を受け取りました。これはデモの${(messages.length + 1) / 2}回目の返信です。Azure、React、Terraform の例を試せます。`;
  return {
    text: deployment === "demo-oss" ? "### 要点まとめ\n\n" + text : text,
    model,
  };
}

type Delta = (text: string) => void;
type Infer = (messages: Message[], deployment: string, delta?: Delta, signal?: AbortSignal, options?: Options) => Promise<Reply>;
type Storage = { authenticate: (req: Request) => Promise<string | null>; history: HistoryStore };

// JSON と SSE で同じ案内を返し、上流の例外本文や内部の接続先はブラウザに公開しない。
function failure(error: unknown): [string, number] {
  const code = (error as { code?: number })?.code;
  if (code === 412 || code === 409) return ["別の画面で更新されました。履歴を開き直してください。", 409];
  if (code === 404) return ["会話が見つかりません。", 404];
  if (error instanceof InferenceError && error.status === 429) return ["利用制限に達しました。少し待ってください。", 429];
  if (error instanceof Error && error.name === "TimeoutError") return ["応答がタイムアウトしました。", 504];
  return ["回答の取得または履歴の保存に失敗しました。", 502];
}

export function createApi(
  origin: string, infer: Infer,
  deployments: Record<string, string> = infer === demo ? demoModels : defaultModels,
  storage?: Storage,
) {
  if (infer === inferAzure && !storage) throw new Error("Azure 認証の設定が必須です。");
  const models = Object.keys(deployments);
  if (!models.length) throw new Error("モデルが未設定です。");
  return async (req: Request) => {
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Cache-Control": "no-store",
    };
    const json = (data: unknown, status = 200) => Response.json(data, { status, headers });
    const error = (message: string, status: number) => json(errorSchema.parse({error: message}), status);
    const empty = () => new Response(null, { status: 204, headers });
    const path = new URL(req.url).pathname;
    // 画面はログイン前に動作モードを確認する。ここでは推論も履歴の読み込みも行わない。
    if (path === healthPath && req.method === "GET") return json(healthSchema.parse({models, mode: infer === demo ? "demo" : "azure"}));
    const source = req.headers.get("origin");
    if (source && source !== origin) return new Response(null, {status: 403});
    // CORS の事前確認にはトークンが付かない。実際の操作はこの後で認証する。
    if (req.method === "OPTIONS") return empty();
    const owner = storage ? await storage.authenticate(req) : "";
    if (storage && !owner) return error("ログインし直してください。", 401);
    try {
      if (storage && owner && path === threadsPath && req.method === "GET") return json(await storage.history.list(owner));
      const id = /^\/api\/threads\/([a-f0-9-]{36})$/i.exec(path)?.[1];
      if (storage && owner && id) {
        const item = await storage.history.read(owner, id);
        if (!item) return error("会話が見つかりません。", 404);
        if (req.method === "GET") return json(item.thread);
        if (req.method !== "DELETE") return error("GET / DELETE only", 405);
        await storage.history.remove(owner, id);
        return empty();
      }
      if (path !== chatPath) return error("Not found", 404);
      if (req.method !== "POST") return error("POST only", 405);
      if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return error("JSON only", 415);
      const request = chatRequestSchema.safeParse(await req.json().catch(() => null));
      if (!request.success) return error(request.error.issues.some(issue => issue.path[0] === "attachment") ? "添付は32 KiB以内の .txt または .md にしてください。" : invalidQuestion, 400);
      const { threadId, attachment, agent: useAgent, messages, model = models[0] } = request.data;
      if (!Object.hasOwn(deployments, model)) return error("選択できないモデルです。", 400);
      // 本人の領域にない会話 ID には一律で 404 を返し、他の利用者の会話が存在するかどうかを知らせない。
      const previous = storage && owner && threadId ? await storage.history.read(owner, threadId) : null;
      if (threadId && !previous) return error("会話が見つかりません。", 404);
      const question = messages.at(-1)!;
      const history = [...(previous?.thread.messages ?? []), question];
      // 99往復と今回の質問で199件。これから生成する回答を含めて1会話100往復まで保存する。
      if (history.length > 199) return error("新しいチャットを開始してください。", 400);
      // Azure ではブラウザから受け取った過去の発言を信用せず、本人の保存済み履歴を使用する。
      const context = storage ? history.slice(-maxMessages).map(({role,content}) => ({role,content})) : messages;
      const abort = new AbortController();
      // 接続の切断とストリームの読み取り中止のどちらでも、実行中の推論に停止を通知する。
      const signal = AbortSignal.any([req.signal, abort.signal]);
      async function run(delta?: Delta): Promise<Reply> {
        const result = await infer(context, deployments[model], delta, signal, {attachment, agent:useAgent});
        const reply = replySchema.parse({text: result.text.slice(0,maxLength), model: result.model, ...(result.source && {source:result.source})});
        // 固定応答でも途中経過と停止操作を試せるよう、デモだけ短い間隔で分割送信する。
        if (delta && infer === demo) {
          for (const part of reply.text.match(/.{1,5}/gsu) ?? []) {
            signal.throwIfAborted();
            delta(part);
            await Bun.sleep(45);
          }
        }
        signal.throwIfAborted();
        if (!storage || !owner) return reply;
        const id = threadId ?? crypto.randomUUID();
        // 質問と回答を1つの会話にまとめ、保存が成功してから確定した会話 ID を返す。
        await storage.history.save(owner, {
          id, title: previous?.thread.title ?? question.content.slice(0,64),
          updatedAt: new Date().toISOString(),
          messages: [...history, {role:"assistant",content:reply.text,model:reply.model,source:reply.source}],
        }, previous?.etag);
        return { ...reply, threadId: id };
      }
      // 通常は JSON で一括返却する。逐次配信を希望するクライアントは Accept で SSE を指定する。
      if (!req.headers.get("accept")?.includes("text/event-stream")) return json(await run());
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          // SSE は空行でイベントを区切る。本文中の改行は JSON にエスケープして境界を保つ。
          const send = (event: StreamEvent) => {
            if (!signal.aborted) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          };
          // 配信開始後は HTTP ステータスを変更できないため、途中の失敗もイベントで知らせる。
          void run(text => send({type:"delta",text}))
            .then(reply => send({type:"done",reply}))
            .catch(err => send({type:"error",error:failure(err)[0]}))
            .finally(() => { if (!abort.signal.aborted) controller.close(); });
        },
        cancel() { abort.abort(); },
      });
      return new Response(stream, {headers: {...headers, "Content-Type":"text/event-stream; charset=utf-8", "X-Accel-Buffering":"no"}});
    } catch (err) {
      return error(...failure(err));
    }
  };
}
