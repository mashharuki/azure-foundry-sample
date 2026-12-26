# Terraform が認証に使ったユーザーなどの情報を読み取り、後で推論権限の付与先に使う。
data "azurerm_client_config" "current" {}

locals {
  # サブドメインの重複を避けるため、サブスクリプション ID から毎回同じ12文字の接尾辞を作る。
  account_name = "foundry-sample-${substr(sha256(var.subscription_id), 0, 12)}"
}

# 検証用リソースを専用グループにまとめる。グループごと削除できるよう、共有リソースは入れない。
resource "azurerm_resource_group" "sample" {
  name     = "rg-foundry-sample"
  location = var.location
}

# Foundry の親リソース。AIServices と project_management_enabled でプロジェクトを作成できるようにする。
resource "azurerm_cognitive_account" "foundry" {
  name                       = local.account_name
  custom_subdomain_name      = local.account_name
  resource_group_name        = azurerm_resource_group.sample.name
  location                   = azurerm_resource_group.sample.location
  kind                       = "AIServices"
  sku_name                   = "S0"
  project_management_enabled = true
  # ローカル PC から公開エンドポイントに接続する。API キー認証は無効にし、Entra ID で認証する。
  local_auth_enabled            = false
  public_network_access_enabled = true

  # このリソース専用のマネージド ID を Azure が作成する。
  identity {
    type = "SystemAssigned"
  }
}

# Foundry 上で作業するためのプロジェクト。親の ID を参照するため、Terraform はアカウントを先に作成する。
resource "azurerm_cognitive_account_project" "sample" {
  name                 = "sample-project"
  cognitive_account_id = azurerm_cognitive_account.foundry.id
  location             = azurerm_cognitive_account.foundry.location

  # このリソース専用のマネージド ID を Azure が作成する。
  identity {
    type = "SystemAssigned"
  }
}

# モデルを親アカウントにデプロイする。
# ローカルアプリはプロジェクトを経由せず、このデプロイを呼び出す。
resource "azurerm_cognitive_deployment" "chat" {
  name                 = var.model.deployment
  cognitive_account_id = azurerm_cognitive_account.foundry.id
  model {
    format  = "OpenAI"
    name    = var.model.name
    version = var.model.version
  }
  sku {
    name     = var.model.sku
    capacity = var.model.capacity
  }
}

# Terraform の実行者に、この Foundry アカウントの範囲で推論を許可する。
# ローカルアプリも同じユーザーで az login して実行する。
resource "azurerm_role_assignment" "inference" {
  scope                = azurerm_cognitive_account.foundry.id
  role_definition_name = "Cognitive Services OpenAI User"
  principal_id         = data.azurerm_client_config.current.object_id
}
