# Azure + Terraform + Microsoft Foundry

ローカルの TypeScript CLI から Foundry に質問を1件送り、回答を標準出力、モデル名と合計トークン数を標準エラーに表示します。以下のコマンドはリポジトリ直下で Bash または zsh を使って実行します。

## 構築済みの環境で試す

Azure CLI で構築時と同じユーザーにログインし、`app/.env` がある状態で実行します。別の端末では依存関係を `bun install --cwd app --frozen-lockfile` でインストールし、下記の手順で設定を用意してください。

```sh
bun run --cwd app start "Terraform の役割を一文で教えてください"
```

質問を省略すると桜について尋ねます。1回の起動につき推論は1回、出力上限は128トークン、HTTP タイムアウトは30秒です。会話履歴は保存しません。シェルの履歴にも残り得るため機密情報は入力しないでください。

## 構成と費用

- `infra/` は専用リソースグループ、Foundry アカウント、プロジェクト、モデルデプロイ、実行ユーザーへの Cognitive Services OpenAI User ロール割り当てを管理します。権限の範囲はこのアカウントです。
- `app/` は Bun の TypeScript 直接実行と組み込み fetch を使います。Azure Identity の AzureCliCredential でトークンを取得し、アカウントの [Chat Completions v1](https://learn.microsoft.com/en-us/azure/ai-foundry/openai/latest) を呼びます。プロジェクト URL は使用しません。ローカル接続用の公開ネットワークアクセスは有効、キー認証は無効です。
- Japan East の `gpt-4.1-mini`（2025-04-14）、GlobalStandard、容量 1 が既定です。[Global Standard](https://learn.microsoft.com/en-us/azure/ai-foundry/openai/how-to/deployment-types) はトークン従量課金で、日本国外で処理される可能性があります。容量は料金上限ではありません。[料金表](https://azure.microsoft.com/pricing/details/cognitive-services/openai-service/) を確認してください。

## 新規構築

Bun、Azure CLI、Terraform 1.9 以上 2.0 未満を用意します。検証には Terraform 1.11.3、AzureRM 4.81.0、Bun 1.3.13 を使用。対象サブスクリプションでリソースグループと Foundry の作成、プロバイダー登録、ロール割り当ての権限が必要です。

```sh
az login
az account list -o table
az account set --subscription "<検証用サブスクリプションID>"
az account show --query '{subscription:id,tenant:tenantId,name:name}'
az provider register --namespace Microsoft.CognitiveServices --wait
az cognitiveservices usage list -l japaneast --query "[?name.value=='OpenAI.GlobalStandard.gpt4.1-mini'].[currentValue,limit]" -o table
```

使用量が上限未満で、モデルの新規デプロイが可能なことを確認します。変更する場合は `infra/variables.tf` の変数 `location` と `model` を参照し、下記の変数ファイルに上書き値を追加してください。

```sh
printf 'subscription_id = "%s"\ntenant_id = "%s"\n' "$(az account show --query id -o tsv)" "$(az account show --query tenantId -o tsv)" > infra/terraform.tfvars
terraform -chdir=infra init
terraform -chdir=infra workspace show
terraform -chdir=infra fmt -check -recursive
terraform -chdir=infra validate
terraform -chdir=infra plan -out=sample.tfplan
```

ローカル state、default workspace を使用します。新規作成5件と対象の権限を確認してから適用します。state、plan、実値の設定ファイルは共有せず、削除完了まで state を安全に保管してください。

```sh
terraform -chdir=infra apply -parallelism=1 sample.tfplan
bun install --cwd app --frozen-lockfile
```

## 接続設定と検証

Terraform の出力から `app/.env` を作ります。別端末で state がない場合は構築者が出力した同じ2項目を設定します。既存の環境変数があればそちらが優先されます。

```sh
endpoint=$(terraform -chdir=infra output -raw endpoint) &&
deployment=$(terraform -chdir=infra output -raw deployment) &&
printf 'AZURE_OPENAI_ENDPOINT=%s\nAZURE_OPENAI_DEPLOYMENT=%s\n' "$endpoint" "$deployment" > app/.env

bun run --cwd app typecheck
bun test --cwd app
bun run --cwd app start
```

型チェックとモックテストは Azure への接続不要です。最後のコマンドのみ実モデルを呼びます。桜について空でない回答とモデル名、使用量が表示されれば成功です。403 はロールの反映を待ってログイン先を確認し、404 はデプロイ名、429 は利用枠を確認してください。

## 後片付け

構築に使ったアカウント、サブスクリプション、state と workspace を確認します。専用グループに管理外のリソースがないこと、削除計画が今回の分だけであることを確認してから適用してください。

```sh
az resource list -g rg-foundry-sample -o table
terraform -chdir=infra plan -destroy -out=destroy.tfplan
terraform -chdir=infra apply destroy.tfplan
terraform -chdir=infra state list
az group exists --name rg-foundry-sample
```

グループが存在しないこと（false）と Azure Cost Management での継続課金の有無を確認します。Foundry アカウントは論理削除されるため、同名での再作成には復元や保持期間の経過が必要になる場合があります。サブスクリプション共通のプロバイダー登録は残します。
