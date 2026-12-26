# Sora · Microsoft Foundry チャット

React と [Astryx](https://astryx.atmeta.com/components) のチャット画面を Vite でビルドし、Azure Blob Storage の静的 Web サイトとして配信します。ブラウザから Azure Container Apps の Bun API を呼び、API がマネージド ID で Foundry に接続します。

![システム構成図](docs/architecture.png)

[draw.io で編集する図](docs/architecture.drawio) · アイコンは draw.io の Azure ライブラリと [Devicon](https://devicon.dev/) を使用。

## ローカルで試す

Bun 1.3.13 を使い、リポジトリ直下で実行します。初期モードは固定応答で、Azure の認証や課金は発生しません。

```sh
bun install --frozen-lockfile
bun run dev
```

[画面を開く](http://127.0.0.1:5173) → 質問を入力して Enter → 新しいチャット → 履歴から元の会話に戻る。履歴はタブ内のメモリにだけ保持し、再読み込みで消えます。API は 3000 番で動きます。

「React と Vite の役割は？」を選ぶと、回答の Markdown 表示を確認できます。質問文は原文のまま表示します。回答では生の HTML や外部画像を読み込みません。

入力欄のモデル選択はデモ専用です。GPT-4.1 mini と GPT-OSS 120B の名前を使った固定応答で、モデルの性能比較はできません。会話を維持したまま次の質問から切り替わり、回答ごとに使用したデモ名が残ります。Azure 環境では既存の GPT-4.1 mini だけを使用します。

## 開発とテスト

- `apps/web` は React 19 と Vite 7 を使い、Astryx の ChatComposer、ChatMessage、Button を組み合わせます。
- `apps/api` は Bun の HTTP サーバーです。1回につき直近5往復と今回の質問を渡します。各メッセージは2000文字以内、出力は512トークンまで、推論タイムアウトは30秒です。
- [OpenAPI 定義](packages/api-specs/openapi.yaml) は GET /health、POST /api/chat、OPTIONS /api/chat を定義します。変更時は `bun run api:generate` を実行し、[生成型](packages/api-specs/generated.ts) もコミットします。画面と API が同じ型を参照します。
- [shared](packages/shared/) の Zod スキーマで送信前と受信後の値を検証します。会話の上限、発言順、応答形式も共有します。

```sh
bun run typecheck  # 生成型の鮮度と各アプリの型
bun test           # 外部通信なし
bun run build      # apps/web/dist
bunx e2e-web install chromium  # 初回のみ
bun run test:e2e
```

[e2e](https://e2e.com/) の Web エンジンで PC とスマホ幅の Chromium を検証します。Node.js 24 を利用。専用デモを 5187 番と 3017 番で自動起動し、モデル呼び出しなしで連続質問と履歴の復元を確認します。

## Azure に展開する場合

Terraform 1.11.3、AzureRM 4.81.0、Azure CLI、Docker を使用。専用のサブスクリプションでリソース作成、プロバイダー登録、ロール割り当て、ACR へのプッシュ権限が必要です。公開サイトには秘密情報を置かず、検証用 API は指定したグローバル IPv4 のみに制限します。共有回線では同じ送信元 IP の人も利用できるので、一般公開前に利用者認証を追加してください。

Japan East の GPT-4.1 mini（2025-04-14、GlobalStandard）が利用可能か確認してください。日本国外で推論される可能性があります。モデルのトークン、ストレージ・転送、レジストリ、コンテナ実行に費用がかかります。API は 0〜1 レプリカです。停止中もレジストリなどは課金対象になり得ます。前回の Foundry が論理削除中の場合は、初回の plan 前に `infra/terraform.tfvars` に別の接頭辞（例 `foundry_prefix = "sora-chat"`）を指定できます。構築後に接頭辞を変えるとアカウントの置換が発生します。

### 1. 基盤を作成

```sh
az login
az account set --subscription "<検証用ID>"
az account show --query '{subscription:id,tenant:tenantId,name:name}'
for ns in Microsoft.CognitiveServices Microsoft.App Microsoft.ContainerRegistry Microsoft.Storage Microsoft.ManagedIdentity Microsoft.OperationalInsights; do
  az provider register -n "$ns" --wait
done
az cognitiveservices usage list -l japaneast --query "[?name.value=='OpenAI.GlobalStandard.gpt4.1-mini'].[currentValue,limit]" -o table
printf 'subscription_id = "%s"\ntenant_id = "%s"\n' "$(az account show --query id -o tsv)" "$(az account show --query tenantId -o tsv)" > infra/terraform.tfvars
terraform -chdir=infra init
terraform -chdir=infra workspace show
terraform -chdir=infra fmt -check -recursive
terraform -chdir=infra validate
terraform -chdir=infra plan -out=base.tfplan
```

初回は api_tag を空のままにします。変数ファイルが既にある場合は上書きせず内容を確認してください。ローカル state と default workspace を使い、対象と plan を確認後に適用します。state と plan は機密情報として保護します。

```sh
terraform -chdir=infra apply -parallelism=1 base.tfplan
```

ローカルから実モデルを試す場合は、構築したユーザーでログインし、以下を実行します。デモ用サーバーを先に停止してください。

```sh
printf 'AZURE_OPENAI_ENDPOINT=%s\nAZURE_OPENAI_DEPLOYMENT=%s\n' "$(terraform -chdir=infra output -raw endpoint)" "$(terraform -chdir=infra output -raw deployment)" > apps/api/.env
bun run dev:azure
```

### 2. API コンテナを登録

```sh
az acr login -n "$(terraform -chdir=infra output -raw registry)"
image="$(terraform -chdir=infra output -raw registry_host)/chat-api:v1"
docker build --platform linux/amd64 -f apps/api/Dockerfile -t "$image" .
docker push "$image"
```

次の2行を `infra/terraform.tfvars` に追記し、例示 IP をブラウザの送信元グローバル IPv4 に変更します。更新ごとに新しいタグを使います。

```hcl
api_tag     = "v1"
client_ipv4 = "203.0.113.10"
```

```sh
terraform -chdir=infra plan -out=api.tfplan
# 変更対象を確認後に実行
terraform -chdir=infra apply api.tfplan
```

### 3. 静的ファイルだけを配信

```sh
VITE_API_URL="$(terraform -chdir=infra output -raw api_url)" bun run build
az storage blob upload-batch --auth-mode login --account-name "$(terraform -chdir=infra output -raw web_storage)" -s apps/web/dist -d '$web' --overwrite
terraform -chdir=infra output -raw web_url
```

出力 URL から質問し、実モデル名と回答を確認します。接続できない場合は送信元 IP、静的サイトのオリジン、ロールの反映、モデルの利用枠を確認します。初回はコンテナの起動に時間がかかることがあります。

### 公開環境のブラウザ検証

次のテストは静的サイトを Chromium で開き、実モデルへの質問を1回送信します。従量課金が発生するため、通常のデモテストと分けています。アクセス許可した IP から実行してください。

```sh
AZURE_WEB_URL="$(terraform -chdir=infra output -raw web_url)" bun run test:azure
```

GPT-4.1 mini のモデル名とアシスタントの回答を確認し、スクリーンショットを `.e2e/` 配下に保存します。

### 削除

専用グループに共有リソースがないことを確認します。レジストリ内のイメージと静的ファイルも削除対象です。

```sh
az resource list -g rg-foundry-sample -o table
terraform -chdir=infra plan -destroy -out=destroy.tfplan
# 削除対象を確認後に実行
terraform -chdir=infra apply destroy.tfplan
terraform -chdir=infra state list
az group exists --name rg-foundry-sample
```

state が空、グループが false となることを確認し、Azure Cost Management で継続課金を確認します。Foundry は論理削除し、サブスクリプションのプロバイダー登録は残します。
