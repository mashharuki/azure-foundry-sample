import type { Message, Thread } from "@foundry/api-specs";
import { expect, test } from "bun:test";
import { generateKeyPair, SignJWT } from "jose";
import { readSse, summarySchema } from "shared";
import { createApi } from "../src/lib/api";
import { entra } from "../src/lib/auth";
import type { HistoryStore } from "../src/lib/history";

const origin = "https://example.org";
const issuer = "https://login.microsoftonline.com/tenant/v2.0";
test("署名と発行元、API、テナント、SPA、ユーザー、権限、期限を確認する", async () => {
  const {publicKey, privateKey} = await generateKeyPair("RS256");
  const verify = entra("tenant", "api", "spa", async () => publicKey);
  async function check(overrides = {}, key = privateKey) {
    const jwt = await new SignJWT({
      tid:"tenant", oid:"alice", scp:"other chat.access", azp:"spa",
      aud:"api", iss:issuer, exp: Math.floor(Date.now()/1000)+300, ...overrides,
    }).setProtectedHeader({alg:"RS256"}).sign(key);
    return verify(new Request(origin, {headers: {Authorization:"Bearer " + jwt}}));
  }
  expect(await check()).toBe("tenant:alice");
  for (const patch of [{iss:"other"}, {aud:"other"}, {tid:"x"}, {azp:"x"}, {oid:""}, {scp:"chat.access.extra"}, {exp:1}]) {
    expect(await check(patch)).toBeNull();
  }
  expect(await check({}, (await generateKeyPair("RS256")).privateKey)).toBeNull();
});

// 会話 ID が同じでも所有者が異なれば別のデータとして扱う。Cosmos DB のパーティション分離をメモリ上で再現する。
function fixture() {
  const rows = new Map<string, Thread>();
  const history: HistoryStore = {
    async list(owner) {
      return [...rows].filter(([key]) => key.startsWith(owner + "/")).map(([, value]) => summarySchema.parse(value));
    },
    async read(owner, id) {
      const thread = rows.get(owner + "/" + id);
      return thread ? {thread, etag:"revision"} : null;
    },
    async save(owner, thread, etag) {
      if (rows.has(owner + "/" + thread.id)) expect(etag).toBe("revision");
      rows.set(owner + "/" + thread.id, thread);
    },
    async remove(owner, id) { rows.delete(owner + "/" + id); },
  };
  return { history, authenticate: async (req: Request) => req.headers.get("authorization") };
}
function request(owner = "", path = "/api/chat", method = "POST", threadId?: string) {
  // 過去の発言を意図的に混ぜ、推論に使われるのが本人の保存履歴と最後の質問だけであることを確認する。
  const messages = [{role:"user",content:"偽の履歴"}, {role:"assistant",content:"偽の回答"}, {role:"user",content:"質問"}];
  return new Request(origin + path, {
    method, headers: {Authorization:owner, "Content-Type":"application/json", Accept:"text/event-stream"},
    body: method === "POST" ? JSON.stringify({threadId, messages}) : undefined,
  });
}
async function events(response: Response) {
  const data = [];
  for await (const value of readSse(response.body!)) data.push(JSON.parse(value));
  return data;
}

test("本人だけが履歴の一覧・復元・続行・削除を行える", async () => {
  const store = fixture();
  let context: Message[] = [];
  const api = createApi(origin, async (messages, _, delta) => {
    context = messages;
    delta?.("前"); delta?.("後");
    return {text:"前後",model:"test"};
  }, undefined, store);
  const list = "/api/threads";
  expect((await api(request())).status).toBe(401);
  expect((await api(request("", list, "GET"))).status).toBe(401);
  expect((await api(request("", list, "OPTIONS"))).status).toBe(204);
  const stream = await events(await api(request("alice")));
  expect(stream.map(item => item.type)).toEqual(["delta","delta","done"]);
  expect(context.map(m => m.content)).toEqual(["質問"]);
  const id = stream[2].reply.threadId;
  const path = list + "/" + id;
  expect(await (await api(request("alice", list, "GET"))).json()).toHaveLength(1);
  expect(await (await api(request("bob", list, "GET"))).json()).toEqual([]);
  for (const method of ["GET","DELETE"]) expect((await api(request("bob",path,method))).status).toBe(404);
  expect((await api(request("bob","/api/chat","POST",id))).status).toBe(404);
  await events(await api(request("alice","/api/chat","POST",id)));
  expect(context.map(m => m.content)).toEqual(["質問","前後","質問"]);
  const thread = await (await api(request("alice",path,"GET"))).json() as Thread;
  expect(thread.messages).toHaveLength(4);
  expect((await api(request("alice",path,"DELETE"))).status).toBe(204);
  expect((await api(request("alice",path,"GET"))).status).toBe(404);
});

test("受信停止を推論に伝え、未完成の履歴を保存しない", async () => {
  const store = fixture();
  const stopped = Promise.withResolvers<void>();
  const api = createApi(origin, async (_messages, _, delta, signal) => {
    delta?.("途中");
    await new Promise<void>(resolve => signal!.addEventListener("abort", () => resolve()));
    stopped.resolve();
    return {text:"途中",model:"test"};
  }, undefined, store);
  const reader = (await api(request("alice"))).body!.getReader();
  expect((await reader.read()).done).toBe(false);
  await reader.cancel();
  await stopped.promise;
  await Bun.sleep(1);
  expect(await store.history.list("alice")).toEqual([]);
});

test("同時更新で保存に失敗した場合は done を送らない", async () => {
  const store = fixture();
  store.history.save = async () => { throw {code:412}; };
  const api = createApi(origin, async () => ({text:"回答",model:"test"}), undefined, store);
  const stream = await events(await api(request("alice")));
  expect(stream.map(item => item.type)).toEqual(["error"]);
  expect(stream[0].error).toContain("別の画面");
});
