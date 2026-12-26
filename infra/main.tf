# Terraform が認証に使ったユーザーなどの情報を読み取り、後で推論権限の付与先に使う。
data "azurerm_client_config" "current" {}

locals {
  # サブドメインの重複を避けるため、サブスクリプション ID から毎回同じ12文字の接尾辞を作る。
  account_name = "${var.foundry_prefix}-${substr(sha256(var.subscription_id), 0, 12)}"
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
  # 同じアカウントに対する並行作成は Azure で競合するため、モデルの作成後に実行する。
  depends_on = [azurerm_cognitive_deployment.chat]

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

# Vite の成果物を $web に配置する。ブラウザから匿名で取得できる公開ファイルだけを置く。
resource "azurerm_storage_account" "web" {
  name                            = "sora${substr(sha256(var.subscription_id), 0, 14)}"
  resource_group_name             = azurerm_resource_group.sample.name
  location                        = var.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  allow_nested_items_to_be_public = false
}

resource "azurerm_storage_account_static_website" "web" {
  storage_account_id = azurerm_storage_account.web.id
  index_document     = "index.html"
}

# デプロイ担当者が Azure CLI の認証で静的ファイルを更新する。
resource "azurerm_role_assignment" "upload" {
  scope                = azurerm_storage_account.web.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = data.azurerm_client_config.current.object_id
}

resource "azurerm_container_registry" "api" {
  name                = "sora${substr(sha256(var.subscription_id), 0, 14)}"
  resource_group_name = azurerm_resource_group.sample.name
  location            = var.location
  sku                 = "Basic"
  admin_enabled       = false
}

# API は専用 ID でレジストリからイメージを取得し、Foundry を呼ぶ。
resource "azurerm_user_assigned_identity" "api" {
  name                = "id-sora-api"
  location            = var.location
  resource_group_name = azurerm_resource_group.sample.name
}

resource "azurerm_role_assignment" "pull" {
  scope                = azurerm_container_registry.api.id
  role_definition_name = "AcrPull"
  principal_id         = azurerm_user_assigned_identity.api.principal_id
  principal_type       = "ServicePrincipal"
}

resource "azurerm_role_assignment" "api_inference" {
  scope                = azurerm_cognitive_account.foundry.id
  role_definition_name = "Cognitive Services OpenAI User"
  principal_id         = azurerm_user_assigned_identity.api.principal_id
  principal_type       = "ServicePrincipal"
}

resource "azurerm_container_app_environment" "api" {
  # Azure が既定で追加する従量課金プロファイルを構成にも明記する。
  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }
  name                = "cae-sora"
  location            = var.location
  resource_group_name = azurerm_resource_group.sample.name
}

resource "azurerm_container_app" "api" {
  count                        = var.api_tag == "" ? 0 : 1
  name                         = "sora-api"
  resource_group_name          = azurerm_resource_group.sample.name
  container_app_environment_id = azurerm_container_app_environment.api.id
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"
  depends_on = [azurerm_role_assignment.pull, azurerm_role_assignment.api_inference,
  azurerm_cognitive_deployment.chat, azurerm_storage_account_static_website.web]

  lifecycle {
    precondition {
      condition     = var.client_ipv4 != ""
      error_message = "API の公開前に client_ipv4 を設定してください。"
    }
  }
  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.api.id]
  }
  registry {
    server   = azurerm_container_registry.api.login_server
    identity = azurerm_user_assigned_identity.api.id
  }
  ingress {
    external_enabled = true
    target_port      = 3000
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
    ip_security_restriction {
      name             = "client"
      action           = "Allow"
      ip_address_range = "${var.client_ipv4}/32"
    }
  }
  template {
    min_replicas = 0
    max_replicas = 1
    container {
      name   = "api"
      image  = "${azurerm_container_registry.api.login_server}/chat-api:${var.api_tag}"
      cpu    = 0.25
      memory = "0.5Gi"
      env {
        name  = "AZURE_CLIENT_ID"
        value = azurerm_user_assigned_identity.api.client_id
      }
      env {
        name  = "AZURE_OPENAI_ENDPOINT"
        value = "https://${local.account_name}.openai.azure.com"
      }
      env {
        name  = "AZURE_OPENAI_DEPLOYMENT"
        value = azurerm_cognitive_deployment.chat.name
      }
      env {
        name  = "WEB_ORIGIN"
        value = trimsuffix(azurerm_storage_account.web.primary_web_endpoint, "/")
      }
    }
  }
}
