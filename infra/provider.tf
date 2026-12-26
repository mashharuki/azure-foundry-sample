# Terraform 設定ファイル
terraform {
  # Terraform 本体は 1.9 以上、2.0 未満を使用する。
  required_version = ">= 1.9, < 2.0"
  # Azure リソースを操作する AzureRM プロバイダーは 4.x 系を使う。
  # 実際に選ばれたバージョンは .terraform.lock.hcl に記録される。
  required_providers {
    # リポジトリ変数は GitHub、アプリ登録は AzureAD、Azure リソースは AzureRM が管理する。
    github = {
      source  = "integrations/github"
      version = "~> 6.0"
    }
    azuread = {
      source  = "hashicorp/azuread"
      version = "~> 3.0"
    }
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

# プロバイダーの設定
# variables.tf の入力変数を使い、Azure の操作対象と認証先を明示する。
provider "azurerm" {
  subscription_id = var.subscription_id
  tenant_id       = var.tenant_id
  # サブスクリプション全体への自動登録を避ける。Microsoft.CognitiveServices は README の手順で事前登録する。
  resource_provider_registrations = "none"
  features {
    cognitive_account {
      # destroy 時に論理削除されたアカウントを完全消去しない。同じ名前ですぐに再作成できない場合がある。
      purge_soft_delete_on_destroy = false
    }
  }
}

# アプリの登録先と Azure リソースの認証先がずれないよう、両プロバイダーに同じテナントを指定する。
provider "azuread" {
  tenant_id = var.tenant_id
}

# キーを無効化した state 用ストレージだけ、データ操作にも Entra ID を使う。
provider "azurerm" {
  alias                           = "state"
  storage_use_azuread             = true
  subscription_id                 = var.subscription_id
  tenant_id                       = var.tenant_id
  resource_provider_registrations = "none"
  features {}
}

# リポジトリ変数の管理時のみ、実行環境の GITHUB_TOKEN を利用する。
provider "github" {
  owner = local.github_enabled ? local.github_owner : null
}
