# shared

画面と API の両方で使う Zod スキーマ、会話の上限、入力エラー文言をまとめます。型は [OpenAPI 定義](../api-specs/openapi.yaml) から生成したものを参照します。ここには Azure の認証情報やサーバー専用の依存関係を置きません。

仕様変更時はルートで `bun run api:generate`、`bun run typecheck`、`bun test` を実行します。
