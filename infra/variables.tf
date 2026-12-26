# terraform.tfvars で構築先を指定する。
# subscription_id はリソースの作成先、tenant_id は認証先の Entra テナント。
variable "subscription_id" {
  type = string
}

# テナントID は Azure CLI のログイン先と同じである必要がある。
# Terraform はこのテナントに対して認証し、リソースを作成する。
variable "tenant_id" {
  type = string
}

# リージョンを変えるときは、下のモデルと SKU が使えるか、利用枠が残っているかを確認する。
variable "location" {
  type    = string
  default = "japaneast"
}

# name と version で Azure が提供するモデルを選ぶ。deployment はアプリが呼び出す名前。
# 例：gpt-4.1-mini を sample-chat という名前で公開する。
variable "model" {
  type = object({
    name       = string
    version    = string
    deployment = string
    sku        = string
    capacity   = number
  })
  default = {
    name       = "gpt-4.1-mini"
    version    = "2025-04-14"
    deployment = "sample-chat"
    # GlobalStandard は従量課金で、推論が日本国外で処理される場合がある。
    # capacity は処理能力の割り当て量。料金の上限は設定しない。
    sku      = "GlobalStandard"
    capacity = 1
  }
}

# 初回は空にしてレジストリを先に作成する。イメージ登録後にタグを設定する。
# 運用中に空へ戻すと API が削除対象になる。CD 配信後は次の適用前に配信したコミット SHA に合わせる。
variable "api_tag" {
  type    = string
  default = ""
}

# 公開 API を利用できるクライアントのグローバル IPv4 アドレス（1台分）。
variable "client_ipv4" {
  type    = string
  default = ""
  validation {
    condition     = var.client_ipv4 == "" || can(cidrnetmask("${var.client_ipv4}/32"))
    error_message = "IPv4 アドレスのみを指定してください。"
  }
}

# 同名のアカウントが論理削除中なら、構築前に別の接頭辞を選ぶ。
variable "foundry_prefix" {
  type    = string
  default = "foundry-sample"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{0,48}[a-z0-9]$", var.foundry_prefix))
    error_message = "英小文字で始まり英数字で終わる、2〜50文字の接頭辞を指定してください。"
  }
}

# 信頼するリポジトリの main ブランチだけを指定する。未指定なら CD 用の ID と権限は作らない。
# 所有者とリポジトリ名は Actions 変数の登録先にも使う。削除が終わるまで構築時の値を維持する。
variable "github_subject" {
  type    = string
  default = ""
  validation {
    condition     = var.github_subject == "" || can(regex("^repo:[a-zA-Z0-9_.-]+(@[0-9]+)?/[a-zA-Z0-9_.-]+(@[0-9]+)?:ref:refs/heads/main$", var.github_subject))
    error_message = "GitHub OIDC の main ブランチ用 subject を指定してください。"
  }
}

# main への push での配信は明示的に有効化する。
variable "github_deploy_enabled" {
  type    = bool
  default = false
}
