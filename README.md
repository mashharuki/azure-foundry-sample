# Sora · Microsoft Foundry チャット

React と [Astryx](https://astryx.atmeta.com/components) のチャット画面を Vite でビルドし、Azure Blob Storage の静的 Web サイトとして配信します。ブラウザから Azure Container Apps の Bun API を呼び、API がマネージド ID で Foundry に接続します。

Azure 版は Microsoft Entra ID でログインし、回答を Fetch + SSE で逐次表示します。会話はサーバーレスの Azure Cosmos DB に保存されます。GitHub Actions はテストとアプリの配信を担当し、Azure への接続には OIDC を使います。

以下の図は画面配信と推論の経路を示します。ブラウザと Entra ID、API と Cosmos DB、GitHub Actions からの配信は図の対象外です。

![システム構成図](docs/architecture.png)

[draw.io で編集する図](docs/architecture.drawio) · アイコンは draw.io の Azure ライブラリと [Devicon](https://devicon.dev/) を使用。

## ローカルで試す

Bun 1.3.13 を使い、リポジトリ直下で実行します。初期モードは固定応答で、Azure の認証や課金は発生しません。

```sh
bun install --frozen-lockfile
bun run dev
```

[画面を開く](http://127.0.0.1:5173) → 質問を入力して Enter → 新しいチャット → 履歴から元の会話に戻る。デモの履歴はタブ内のメモリにだけ保持し、再読み込みで消えます。API は 3000 番で動きます。

「React と Vite の役割は？」を選ぶと、回答の Markdown 表示を確認できます。回答中に停止ボタンを押すと質問が入力欄に戻ります。質問文は原文のまま表示します。回答では生の HTML や外部画像を読み込みません。

入力欄のモデル選択はデモ専用です。GPT-4.1 mini と GPT-OSS 120B の名前を使った固定応答で、モデルの性能比較はできません。会話を維持したまま次の質問から切り替わり、回答ごとに使用したデモ名が残ります。Azure 環境では既存の GPT-4.1 mini だけを使用します。

### コピー・資料検索・エージェントを試す

| 操作 | 確認できること |
| --- | --- |
| 回答中に停止し、再送して「コピー」を押す | 停止時は質問が戻り、完了後は Markdown 原文をコピーできます。自動コピーが許可されない場合は本文を手動でコピーできます。 |
| 「資料を添付」で [library.md](tests/fixtures/library.md) を選び「図書館の開館時間は？」と質問 | デモでは検索した抜粋、Azure では抜粋を渡して生成した回答を表示します。回答の下に参照元を表示します。 |
| 「エージェント」をオンにして添付なしで「今は何時？」と質問 | API 内の MCP サーバーが日本時間を返します。資料を添付すると検索ツールも利用できます。 |

**資料の扱い**　1回につき UTF-8 の .txt または .md を1つ、最大32 KiB まで選べます。ブラウザが本文とファイル名を投稿し、API は500文字単位で80文字重ねて分割します。日本語の隣接2文字と英数字の単語の一致数で最大3件を取り出すキーワード方式の RAG です。一致がなければ先頭を参考にし、その旨を表示します。資料を再検索するときはもう一度添付します。ファイル自体や検索インデックスは永続化しません。ファイル名や回答に引用された内容は Azure の会話履歴に残ります。

**推論と費用**　通常のチャットと資料検索は推論1回です。エージェントは Azure の Tool Calling でツールを1つ選び、結果から回答を生成するため最大2回の推論が発生します。デモでは添付の有無でツールを決めます。MCP TypeScript SDK 1.32.3 のインメモリ通信を使い、リクエスト単位でツール・引数を検証します。専用サーバーや検索サービスを追加しません。外部 URL や任意コマンドの実行はできません。

## 開発とテスト

- `apps/web` は React 19 と Vite 7 を使い、Astryx の ChatComposer、ChatMessage、Button を組み合わせます。
- `apps/api` は Bun の HTTP サーバーです。1回につき直近5往復と今回の質問を渡します。各メッセージは2000文字以内、出力は512トークンまで、推論タイムアウトは30秒です。
- [OpenAPI 定義](packages/api-specs/openapi.yaml) は ヘルスチェック、チャット、履歴一覧・取得・削除、CORS の事前確認を定義します。変更時は `bun run api:generate` を実行し、[生成型](packages/api-specs/src/generated.ts) もコミットします。画面と API が同じ型を参照します。
- [shared](packages/shared/) の Zod スキーマで送信前と受信後の値を検証します。会話の上限、発言順、応答形式も共有します。

```sh
bun run typecheck  # 生成型の鮮度と各アプリの型
bun test           # 外部通信なし
bun run build      # apps/web/dist
bunx e2e-web install chromium  # 初回のみ
bun run test:e2e
bun run test:signin  # ダミー設定でログイン前の画面を確認
terraform -chdir=infra init -backend=false
terraform -chdir=infra validate
terraform -chdir=infra test  # モックのみ
```

[e2e](https://e2e.com/) の Web エンジンで PC とスマホ幅の Chromium を検証します。Node.js 24 を利用。専用デモを 5187 番と 3017 番で自動起動し、モデル呼び出しなしで連続質問と履歴の復元を確認します。

### 認証・履歴・ストリーム

- ブラウザは MSAL Browser 4 のリダイレクト方式と PKCE を使います。API は jose 6 で署名、発行元、期限、対象 API、テナント、SPA、委任スコープ `chat.access` を確認します。公開の `GET /health` と OPTIONS を除き Azure 版は Bearer トークン必須です。
- `POST /api/chat` に `Accept: text/event-stream` を付けると、`delta` が届くたびに Markdown 表示が更新されます。保存成功後の `done` に回答と会話 ID が入ります。途中エラーは `error`、完了前の切断は失敗として扱います。従来の JSON 応答にも対応します。
- API は Cosmos SDK 4 で `sora/threads` に1会話1項目を保存します。パーティションキー `/owner` は検証済みトークンの `tid` と `oid` から作ります。続きは `threadId` と今回の質問を送り、API が本人の保存履歴から文脈を復元します。1会話100往復までで、同時更新は ETag で検出します。
- 履歴は `GET /api/threads`、`GET /api/threads/{id}`、`DELETE /api/threads/{id}` で操作します。ログアウト後も削除するまで残ります。API の実行 ID と Terraform 実行者は開発用に全ユーザー分の履歴を読み書きできます。検証には架空の会話を使ってください。

### Terraform のローカルファイル

VS Code でリポジトリのルートを開くと、[ワークスペース設定](.vscode/settings.json) により `infra/` のキャッシュ、保存した plan、state、変数ファイルはエクスプローラーで非表示になります。ファイルはディスクに残ります。`terraform.tfvars` はリポジトリ直下で `code infra/terraform.tfvars` を実行するか、「ファイルを開く」から直接編集できます。依存バージョンを固定する `.terraform.lock.hcl` と `tests/` は Git で管理します。

## Azure に展開する場合

Terraform 1.11.3、AzureRM 4.81.0、AzureAD 3.10、GitHub Provider 6.13、Bash、jq、shasum、Azure CLI、Docker を使用。専用のサブスクリプションでリソース作成、プロバイダー登録、ロール割り当て、ACR へのプッシュ権限が必要です。公開サイトには秘密情報を置かず、検証用 API は指定したグローバル IPv4 のみに制限します。Entra テナントでアプリ登録、サービスプリンシパル作成、スコープの事前承認が可能なアカウントを使います。許可 IP 内の同一テナントのユーザーがログインできます。

Japan East の GPT-4.1 mini（2025-04-14、GlobalStandard）が利用可能か確認してください。日本国外で推論される可能性があります。モデルのトークン、ストレージ・転送、レジストリ、Cosmos DB の要求ユニットと保存量、コンテナ実行に費用がかかります。API は 0〜1 レプリカです。停止中もレジストリなどは課金対象になり得ます。前回の Foundry が論理削除中の場合は、初回の plan 前に `infra/terraform.tfvars` に別の接頭辞（例 `foundry_prefix = "sora-chat"`）を指定できます。構築後に接頭辞を変えるとアカウントの置換が発生します。

### 1. 基盤を作成

```sh
az login
az account set --subscription "<検証用ID>"
az account show --query '{subscription:id,tenant:tenantId,name:name}'
for ns in Microsoft.CognitiveServices Microsoft.App Microsoft.ContainerRegistry Microsoft.Storage Microsoft.DocumentDB Microsoft.ManagedIdentity Microsoft.OperationalInsights; do
  az provider register -n "$ns" --wait
done
az cognitiveservices usage list -l japaneast --query "[?name.value=='OpenAI.GlobalStandard.gpt4.1-mini'].[currentValue,limit]" -o table
test -f infra/terraform.tfvars || printf 'subscription_id = "%s"\ntenant_id = "%s"\n' "$(az account show --query id -o tsv)" "$(az account show --query tenantId -o tsv)" > infra/terraform.tfvars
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

### state を専用ストレージに移す

初回はローカル state で構築します。[履歴](infra/modules/history/) と [state](infra/modules/state/) は同じルートの子モジュールです。state 用には非公開・共有キー無効の Standard LRS アカウントを作成します。Blob の保存量・バージョン・操作に料金が発生します。Terraform 実行者のデータ権限が反映された後、リポジトリ直下で実行します。

```sh
bun run infra:remote
terraform -chdir=infra state list
```

[AzureRM backend](https://developer.hashicorp.com/terraform/language/backend/azurerm) の設定を Terraform 出力から `infra/sora-backend.tf.json` に生成し、Azure CLI 認証で `tfstate/sora.tfstate` にコピーします。移行確認では新旧の保存先を確認してから `yes` を入力します。移行前後のリソースと出力を照合します。初期化後も同じ作業ディレクトリと default workspace を使い、別端末や CI から同時に変更しないでください。生成設定は Git 対象外です。新しい作業ディレクトリを使うときは、元の設定を安全に引き継いでから init してください。

ローカルから実モデルを試す場合は、構築したユーザーでログインし、以下を実行します。デモ用サーバーを先に停止してください。

```sh
# 既存の .env がある場合はバックアップし、必要な項目だけ更新してください。
terraform -chdir=infra output -json api_environment | jq -r 'to_entries[] | "\(.key)=\(.value)"' > apps/api/.env
terraform -chdir=infra output -json web_environment | jq -r 'to_entries[] | "\(.key)=\(.value)"' > apps/web/.env
bun run dev:azure
```

[localhost で開く](http://localhost:5173/) と Entra の登録済みリダイレクト先に一致します。API 用の出力には Foundry の接続先・デプロイ名、Cosmos DB の URL と Entra の3つの ID が入ります。Web 用は `VITE_ENTRA_TENANT_ID`、`VITE_ENTRA_SPA_ID`、`VITE_ENTRA_API_ID` の公開値だけです。ローカルでは Vite のプロキシを使うので `VITE_API_URL` は設定しません。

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
# 上記の web_environment を apps/web/.env に設定してからビルド
VITE_API_URL="$(terraform -chdir=infra output -raw api_url)" bun run build
az storage blob upload-batch --auth-mode login --account-name "$(terraform -chdir=infra output -raw web_storage)" -s apps/web/dist -d '$web' --overwrite
terraform -chdir=infra output -raw web_url
```

出力 URL から質問し、実モデル名と回答を確認します。接続できない場合は送信元 IP、静的サイトのオリジン、ロールの反映、モデルの利用枠を確認します。初回はコンテナの起動に時間がかかることがあります。

### 公開環境のブラウザ検証

公開サイトのログインボタンと、未認証時に入力欄が表示されないことを確認します。アクセス許可した IP から実行してください。

```sh
AZURE_WEB_URL="$(terraform -chdir=infra output -raw web_url)" bun run test:azure
```

実モデルの確認はブラウザで手動ログインし、架空の質問を1回送信します。回答が順に表示され、再読み込み後も「履歴」から復元でき、削除後に一覧から消えれば成功です。ログイン情報はテストに保存しません。

### GitHub Actions と OIDC

[ワークフロー](.github/workflows/chat.yml) は PR、main への push、手動実行で検証します。デプロイは初期状態で無効です。基盤の作成・削除は引き続きローカル Terraform で行い、Actions に state は渡しません。

1. 初回の API 作成まで完了し、main の変更権限を信頼できる人に限定します。リポジトリの [OIDC subject 形式](https://docs.github.com/en/actions/reference/security/oidc) に合わせて `infra/terraform.tfvars` に以下のいずれかを指定します。組織名、リポジトリ名、数値 ID は自分のものに置き換えます。

   ```hcl
   github_subject = "repo:OWNER@123456/REPO@456789:ref:refs/heads/main"
   # 従来形式の場合
   # github_subject = "repo:OWNER/REPO:ref:refs/heads/main"
   ```

2. GitHub の対象リポジトリに限って Actions Variables の読み書きが可能な認証情報を `GITHUB_TOKEN` として実行環境に設定します。tfvars には書きません。既存の同名変数がない検証専用リポジトリで使います。対象の変数名は [outputs.tf](infra/outputs.tf) の `github_variables` にあります。Terraform の plan でリポジトリ名、変数、ID、フェデレーション、ACR・Web・API の権限を確認してから適用します。
3. 初期値の `github_deploy_enabled = false` では CI のみです。true にして適用すると、以後 main の push または手動実行でテスト後に配信します。Actions は OIDC で Azure に接続します。Azure のクライアントシークレットは不要です。**配信後、次の Terraform 適用前に api_tag を配信したコミット SHA に合わせてください。** 古い値で適用すると旧版に戻ります。
4. ロールや変数を削除するまで、構築時の `github_subject` と同じ所有者とリポジトリを維持してください。公開後は許可 IP からログインと回答を確認します。

### 検証環境を一括削除

**リモート state を使った場合は、直接 terraform destroy すると保存先まで先に削除される可能性があります。** [削除スクリプト](scripts/state.sh) を使ってください。ほかのデプロイを停止し、専用グループに共有リソースがないこと、対象のテナント・サブスクリプションと GitHub の権限を確認します。構築時の tfvars と .terraform は残しておきます。

```sh
az account show --query '{subscription:id,tenant:tenantId,name:name}'
az resource list -g rg-foundry-sample -o table
bun run infra:destroy
```

リモート利用時は、最初に state をローカルへ戻すコピーの確認が表示されます。移行後の照合に成功すると Terraform の削除計画が出ます。ローカル運用時は移行を省略します。いずれも削除対象を確認してから `yes` を入力します。自動承認は行いません。

- **削除対象**　専用グループ、Foundry、モデル、プロジェクト、Container Apps、ACR とイメージ、静的サイト、履歴 DB、state 保存先、Entra アプリ、専用 ID と権限、設定した場合は OIDC 連携と Terraform 管理の Actions 変数です。
- **残るもの**　GitHub リポジトリ、ワークフローファイルと実行履歴、ローカルのバックアップ・設定、サブスクリプションのプロバイダー登録、サービス側の論理削除・保持対象です。Foundry は強制消去しません。
- **移行失敗時**　`infra/.state-transition` がある場合、再実行を停止します。別端末で変更せず、移行先・移行元のバックアップを保護し、権限と構成を確認してから `terraform -chdir=infra init -migrate-state` でコピーを再開してください。削除のためローカルへ戻す場合、元の接続設定は `infra/sora-backend.tf.json.tfstate.backup` に退避します。以下の照合結果が一致し、目的の backend に全リソースがあることを確認した場合だけマーカーを退避して再開してください。状態が不明なまま空の state で作り直さないでください。

```sh
# 移行失敗からの復旧時のみ
terraform -chdir=infra state pull | jq -esSc 'select(length == 1) | .[0] | select(.resources | length > 0) | {resources,outputs}' | shasum -a 256
cat infra/.state-transition
terraform -chdir=infra state list
```

削除完了後は `terraform -chdir=infra state list` が空、`az group exists --name rg-foundry-sample` が false であることを確認します。Azure Cost Management でも継続課金の有無を確認します。
