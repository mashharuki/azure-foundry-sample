import { CosmosClient } from "@azure/cosmos";
import type { TokenCredential } from "@azure/identity";
import type { Thread, ThreadSummary } from "@foundry/api-specs";
import { threadSchema, summarySchema } from "shared";

export type RecordVersion = { thread: Thread; etag: string };
// すべての操作に認証済みの owner を渡し、会話 ID 単独での読み書きを防ぐ。
export interface HistoryStore {
  list(owner: string): Promise<ThreadSummary[]>;
  read(owner: string, id: string): Promise<RecordVersion | null>;
  remove(owner: string, id: string): Promise<void>;
  save(owner: string, thread: Thread, etag?: string): Promise<void>;
}

export function cosmosHistory(endpoint: string, aadCredentials: TokenCredential): HistoryStore {
  // データベース名とコンテナ名は infra/modules/history/main.tf の定義と合わせる。
  const container = new CosmosClient({ endpoint, aadCredentials }).database("sora").container("threads");
  return {
    async list(owner) {
      // 検索先を本人のパーティションに絞り、一覧に必要な項目だけを読み取る。
      const query = {
        query: "SELECT c.id,c.title,c.updatedAt FROM c WHERE c.owner = @owner ORDER BY c.updatedAt DESC",
        parameters: [{name: "@owner", value: owner}],
      };
      const { resources } = await container.items.query(query, { partitionKey: owner }).fetchAll();
      return summarySchema.array().parse(resources);
    },
    async read(owner, id) {
      const { resource } = await container.item(id, owner).read();
      if (!resource) return null;
      // Cosmos DB の管理項目を公開用スキーマで落とし、更新に必要な ETag だけを別に保持する。
      return { thread: threadSchema.parse(resource), etag: resource._etag };
    },
    async remove(owner, id) {
      await container.item(id, owner).delete();
    },
    async save(owner, thread, etag) {
      const item = { ...threadSchema.parse(thread), owner };
      // 推論中に別のタブで更新されていれば IfMatch が失敗する。古い履歴での上書きを防ぎ、API 側で競合を通知する。
      if (etag) {
        await container.item(thread.id, owner).replace(item, {
          accessCondition: { type: "IfMatch", condition: etag },
        });
      } else {
        await container.items.create(item);
      }
    },
  };
}
