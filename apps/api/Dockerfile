FROM oven/bun:1.3.13
WORKDIR /service
# 依存関係の定義を先にコピーし、ソースだけの変更ではインストール済みのレイヤーを再利用する。
COPY package.json bun.lock ./
COPY packages/api-specs/package.json packages/api-specs/
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# ワークスペース全体のロックを使いながら、実行に必要な API 側の依存関係だけをインストールする。
RUN bun install --production --frozen-lockfile --filter @foundry/api
COPY packages/api-specs/src packages/api-specs/src
COPY packages/shared/src packages/shared/src
COPY apps/api/src apps/api/src
# コンテナの外から接続を受けられるように待ち受ける。Azure の接続情報は起動時に注入する。
ENV HOST=0.0.0.0 PORT=3000 CHAT_MODE=azure
USER bun
EXPOSE 3000
CMD ["bun", "apps/api/src/server.ts"]
