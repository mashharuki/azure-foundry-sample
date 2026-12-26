import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import type { Attachment, ChatRequest } from "@foundry/api-specs";

export type Options = Pick<ChatRequest, "attachment" | "agent">;
type Evidence = { source: string; text: string };

// 日本語は隣接する2文字、英数字は単語ごとに照合する。外部インデックスは不要。
function terms(text: string) {
  const tokens = new Set<string>();
  for (const word of text.normalize("NFKC").toLowerCase().match(/[a-z0-9]+|[一-龯ぁ-んァ-ヶー]+/g) ?? []) {
    if (/^[a-z0-9]/.test(word) || word.length === 1) tokens.add(word);
    else for (let i = 1; i < word.length; i++) tokens.add(word.slice(i-1, i+1));
  }
  return tokens;
}

// 500文字ずつ読み、隣の区間と80文字重ねる。境界をまたぐ語句も照合できるようにする。
export function search(file: Attachment, question: string): Evidence {
  const query = terms(question);
  const chunks = [];
  for (let start = 0; start < file.text.length; start += 420) {
    const text = file.text.slice(start, start + 500);
    const words = terms(text);
    const score = [...words].filter(word => query.has(word)).length;
    chunks.push({ text, score, number: chunks.length + 1 });
    if (start + 500 >= file.text.length) break;
  }
  const best = chunks.sort((a,b) => b.score - a.score);
  // 関連語の種類が多い順に最大3件を選ぶ。一致がない場合は先頭を使い、参照元にも明記する。
  const hits = best[0].score ? best.filter(chunk => chunk.score).slice(0, 3) : best.slice(0,1);
  return {
    source: file.name + " · " + (hits[0].score ? "抜粋 " + hits.map(c => c.number).join(", ") : "先頭部分（一致なし）"),
    text: hits.map(chunk => chunk.text).join("\n…\n"),
  };
}

const toolCall = z.object({
  id: z.string().min(1), type: z.literal("function"),
  function: z.object({ name: z.enum(["japan_time", "search_file"]), arguments: z.string().max(8192) }),
});
type Tool = { type: "function"; function: {name: string; description?: string; parameters: object} };
type Choose = (tools: Tool[]) => Promise<unknown>;

// セッションと添付は1リクエスト限定。任意の外部 MCP サーバーや URL は受け付けない。
export async function agent(file: Attachment | undefined, choose: Choose, signal?: AbortSignal) {
  const server = new McpServer({name:"sora-tools", version:"1.0.0"});
  const client = new Client({name:"sora-api", version:"1.0.0"});
  // API のメモリ内に対になる通信路を作る。別プロセスの起動やポートの公開は不要。
  const [left,right] = InMemoryTransport.createLinkedPair();
  const result = (value: Evidence) => ({content:[{type:"text" as const, text: JSON.stringify(value)}]});
  server.registerTool("japan_time", {description:"現在の日本日時を取得します。", inputSchema:{}},
    async () => result({source:"日本時間", text:new Date().toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})}));
  // 添付があるときだけ検索を登録する。検索対象は今回のリクエストで受け取ったファイルに限る。
  if (file) server.registerTool("search_file", {
    description:"添付資料を質問に関係するキーワードで検索します。", inputSchema:{query:z.string().trim().min(1).max(2000)},
  }, async ({query}) => result(search(file,query)));
  try {
    await server.connect(left);
    await client.connect(right);
    // MCP の入力スキーマを Foundry の関数定義に変換し、モデルが選べる候補と実装を一致させる。
    const { tools } = await client.listTools();
    const call = toolCall.parse(await choose(tools.map(t => ({
      type:"function", function:{name:t.name, description:t.description, parameters:t.inputSchema},
    }))));
    signal?.throwIfAborted();
    if (!tools.some(t => t.name === call.function.name)) throw new Error("未登録のツールです。");
    // モデルの出力も外部入力として扱う。想定外の引数は MCP に渡す前に拒否する。
    const schema = call.function.name === "japan_time" ? z.strictObject({}) : z.strictObject({query:z.string().trim().min(1).max(2000)});
    const args = schema.parse(JSON.parse(call.function.arguments));
    const response = await client.callTool({name:call.function.name, arguments:args}, undefined, {timeout:3000, signal});
    const item = z.array(z.object({type:z.literal("text"), text:z.string()})).parse(response.content)[0];
    if (response.isError || item?.type !== "text") throw new Error("ツール呼び出しに失敗しました。");
    const evidence = z.object({source:z.string(), text:z.string()}).parse(JSON.parse(item.text));
    return {call, evidence: {...evidence, source:"MCP · " + evidence.source}};
  } finally {
    // 推論が中断・失敗した場合も通信路の両端を閉じ、次の質問にセッションを持ち越さない。
    await Promise.allSettled([client.close(),server.close()]);
  }
}
