# azure-foundry-sample の作業ガイド

Azure 上に Terraform で検証環境を作り、アプリから Microsoft Foundry を利用する。第三者が同じ手順で構築し、結果を確認し、課金対象を片付けられることを重視する。

## 作業の進め方

- リポジトリ全体に適用する。説明と手順は日本語で書き、製品名、コード識別子、コマンドは原表記を保つ。
- 最初に README、対象ディレクトリの指示、既存の設定と Git 差分を確認する。ユーザーの作業を保持し、変更は検証に必要な範囲に絞る。
- 実装前に「何を試すか」「どの入力で何を観測すれば成功か」を決める。例えば、合成データを1件送信し、指定したデプロイから空でない応答を取得できるかを調べる。
- Terraform は `infra/`、静的サイトは `apps/web/`、コンテナ API は `apps/api/`、共通パッケージは `packages/` に置く。既存構成があればそれに従う。言語や SDK は検証内容に合わせて選び、採用理由と実行バージョンを README に残す。
- まず最小構成で一往復を確認する。検索、エージェント、永続化、監視などは検証に必要なものだけ追加する。

## Azure と Terraform

- Azure リソースとロール割り当ては原則 Terraform で管理する。ポータルや CLI での事前作業が必要なら、理由、再現手順、削除方法を記録する。
- Terraform と provider のバージョン制約を明示し、各ルートモジュールの `.terraform.lock.hcl` を追跡する。AzureRM で対応できない機能に AzAPI を使う場合は、理由と API バージョンを明記する。
- 検証用リソースは専用リソースグループにまとめ、共有リソースと区別する。リージョン、SKU、モデルのバージョン、デプロイ名、容量は変更しやすくする。対象リージョンのモデル提供状況とクォータを事前に確認する。
- 実環境に接続する前に、対象テナント、サブスクリプション、backend、workspace を確認する。認証済みの既定値だけで対象を決めない。
- Azure への変更や有料 API の実行は依頼で認められた範囲に限る。適用前に plan の追加・変更・置換・削除、権限変更、公開範囲、主な課金要因を確認する。想定外の削除や共有環境への影響があれば適用を止めて報告する。
- 削除時は `terraform plan -destroy` で対象を照合する。削除後は残存リソースと継続課金の有無を確認し、未確認の項目を明示する。state を先に消さない。

## Microsoft Foundry と認証

- 利用する SDK と API に合わせて、プロジェクトのエンドポイント、推論用エンドポイント、モデル ID、デプロイ名を区別する。サンプル間で異なる世代の API を混在させない。プレビュー機能には利用理由と制約を添える。
- ローカルでは Azure CLI などの開発者資格情報、Azure 上ではマネージド ID による Microsoft Entra ID 認証を優先する。構築者とアプリの実行 ID を分け、必要な操作に絞って最小のスコープで権限を付与する。
- Terraform からアプリへ渡す非機密の出力と環境変数の対応を README に記載する。例示用ファイルにはダミー値を使う。
- 秘密情報、実値入りの `.env` や `.tfvars`、`.terraform/`、state とバックアップ、保存した plan はコミットしない。初回の生成前に `.gitignore` を整える。`sensitive` 指定後も state と plan は機密情報として扱う。
- テストには合成データを使う。認証ヘッダー、プロンプト全文、応答本文を既定でログに残さない。外部ツールを使う場合は、モデル出力を検証し、許可した操作と引数だけを実行する。

## 変更別の検証

**Terraform** の変更時は対象のルートモジュールごとに実行する。以下は新しい作業ディレクトリでの静的検証手順。

```sh
terraform fmt -check -recursive
terraform init -backend=false
terraform validate
```

初期化には provider やモジュールの取得が必要な場合がある。実環境の差分は対象 backend で通常の `terraform init` を行い、環境に対応する変数で `terraform plan` を実行して確認する。静的検証だけでデプロイ成功と判断しない。

**アプリ** は TypeScript と Bun を使い、依存関係を `bun.lock` で管理する。リポジトリ直下で `bun install --frozen-lockfile` を実行し、変更後は `bun run typecheck` と `bun test` で検証する。API 契約は `packages/api-specs/openapi.yaml` を変更して `bun run api:generate` で生成する。画面変更時は `bun run build` と `bun run test:e2e` を実行する。通常のテストは Foundry 呼び出しをモックし、正常応答、設定不足、認証失敗、レート制限、タイムアウトを変更範囲に応じて検証する。再試行回数と待ち時間に上限を設ける。

**実モデルでの検証** は通常のテストから分離する。リクエスト数と出力トークン数を制限し、応答の形式や必須項目で判定する。生成文の完全一致は求めない。モデルのバージョン、設定、判定結果、取得できた使用量を記録する。

**ドキュメントのみ** の変更時はリンク、パス、コマンドの実行場所、差分を確認する。Azure への接続は不要。

## 完了時

- 構築・利用方法が変わったら README に前提ツール、必要な権限、設定例、構築、起動、成功例、費用の発生条件、削除の手順を反映する。
- 変更内容、実行した検証と結果、未実施の検証と理由を報告する。実環境を使った場合は残したリソースと後片付けの状況も伝える。

## 参考資料

- [Terraform の validate](https://developer.hashicorp.com/terraform/cli/commands/validate) と [AzureRM Provider](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs) で手順と設定を確認する。実装時は採用バージョンに合わせる。
- [Microsoft Foundry 公式サンプル](https://github.com/microsoft-foundry/foundry-samples) と [Foundry Skills のシナリオとプロンプト例](https://learn.microsoft.com/en-us/azure/foundry/how-to/develop/foundry-skills-scenarios-example-prompts) を実装や検証ケースの参考にする。
- [Foundry Solution Templates](https://ai.azure.com/catalog/solutiontemplates) から構成を選ぶ際は、作成されるリソースと課金要因を確認する。
- [Udemy の Azure・Terraform 講座](https://www.udemy.com/course/hashicorp-terraform-azure-devops-iac/) は v0.14 対応の学習教材。[参考動画](https://www.youtube.com/watch?v=AqM5WLq2VtY&vl=ja) とともに、手順を採用する前に現行の公式資料と照合する。
