import { CosmosClient } from "@azure/cosmos";
import type { TokenCredential } from "@azure/identity";
import type { Thread, ThreadSummary } from "@foundry/api-specs";
import { threadSchema, summarySchema } from "shared";

export type RecordVersion = { thread: Thread; etag: string };
export interface HistoryStore {
  list(owner: string): Promise<ThreadSummary[]>;
  read(owner: string, id: string): Promise<RecordVersion | null>;
  remove(owner: string, id: string): Promise<void>;
  save(owner: string, thread: Thread, etag?: string): Promise<void>;
}

export function cosmosHistory(endpoint: string, aadCredentials: TokenCredential): HistoryStore {
  const container = new CosmosClient({ endpoint, aadCredentials }).database("sora").container("threads");
  return {
    async list(owner) {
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
      return { thread: threadSchema.parse(resource), etag: resource._etag };
    },
    async remove(owner, id) {
      await container.item(id, owner).delete();
    },
    async save(owner, thread, etag) {
      const item = { ...threadSchema.parse(thread), owner };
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
