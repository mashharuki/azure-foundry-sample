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
  depends_on = [
    azurerm_cosmosdb_sql_role_assignment.history,
    azuread_application_pre_authorized.spa,
    azurerm_role_assignment.pull,
    azurerm_role_assignment.api_inference,
    azurerm_cognitive_deployment.chat,
    azurerm_storage_account_static_website.web,
  ]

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
      dynamic "env" {
        for_each = local.api_environment
        content {
          name  = env.key
          value = env.value
        }
      }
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

locals {
  # 同じスコープ ID を API と SPA の両方に登録する。
  chat_scope = uuidv5("url", "https://sora.example/chat.access")
  owners     = [data.azurerm_client_config.current.object_id]
  api_environment = {
    ENTRA_TENANT_ID = var.tenant_id
    ENTRA_API_ID    = azuread_application.api.client_id
    ENTRA_SPA_ID    = azuread_application.spa.client_id
    COSMOS_ENDPOINT = azurerm_cosmosdb_account.history.endpoint
  }
  github_enabled = var.github_subject != ""
}

# 単一テナント専用の API。v2 トークンの aud は API のクライアント ID になる。
resource "azuread_application" "api" {
  display_name     = "Sora Chat API"
  owners           = local.owners
  sign_in_audience = "AzureADMyOrg"
  api {
    requested_access_token_version = 2
    oauth2_permission_scope {
      id                         = local.chat_scope
      value                      = "chat.access"
      enabled                    = true
      type                       = "User"
      admin_consent_display_name = "Sora チャットの利用"
      admin_consent_description  = "本人として質問し、本人の会話履歴を管理します。"
      user_consent_display_name  = "Sora チャットの利用"
      user_consent_description   = "質問を送信し、自分の会話履歴を管理します。"
    }
  }
  # 作成後に判明する client_id を使うため URI は次のリソースで管理する。
  lifecycle { ignore_changes = [identifier_uris] }
}

resource "azuread_application_identifier_uri" "api" {
  application_id = azuread_application.api.id
  identifier_uri = "api://${azuread_application.api.client_id}"
}

# ブラウザは認可コード + PKCE を使用する。クライアントシークレットは不要。
resource "azuread_application" "spa" {
  display_name     = "Sora Chat Web"
  owners           = local.owners
  sign_in_audience = "AzureADMyOrg"
  single_page_application {
    redirect_uris = [azurerm_storage_account.web.primary_web_endpoint, "http://localhost:5173/"]
  }
  required_resource_access {
    resource_app_id = azuread_application.api.client_id
    resource_access {
      id   = local.chat_scope
      type = "Scope"
    }
  }
}

resource "azuread_service_principal" "chat" {
  for_each  = { api = azuread_application.api.client_id, spa = azuread_application.spa.client_id }
  client_id = each.value
  owners    = local.owners
}

resource "azuread_application_pre_authorized" "spa" {
  depends_on           = [azuread_application_identifier_uri.api, azuread_service_principal.chat]
  application_id       = azuread_application.api.id
  authorized_client_id = azuread_application.spa.client_id
  permission_ids       = [local.chat_scope]
}

# 履歴専用のサーバーレス Cosmos DB。キー認証は無効化し、データ用 RBAC を使う。
resource "azurerm_cosmosdb_account" "history" {
  name                         = "sora-history-${substr(sha256(var.subscription_id), 0, 14)}"
  location                     = var.location
  resource_group_name          = azurerm_resource_group.sample.name
  offer_type                   = "Standard"
  kind                         = "GlobalDocumentDB"
  local_authentication_enabled = false
  capabilities { name = "EnableServerless" }
  consistency_policy { consistency_level = "Session" }
  geo_location {
    location          = var.location
    failover_priority = 0
  }
}

resource "azurerm_cosmosdb_sql_database" "history" {
  name                = "sora"
  resource_group_name = azurerm_resource_group.sample.name
  account_name        = azurerm_cosmosdb_account.history.name
}

# 検証済みのテナント ID とユーザー ID を連結した owner で履歴を分ける。
resource "azurerm_cosmosdb_sql_container" "threads" {
  name                  = "threads"
  resource_group_name   = azurerm_resource_group.sample.name
  account_name          = azurerm_cosmosdb_account.history.name
  database_name         = azurerm_cosmosdb_sql_database.history.name
  partition_key_paths   = ["/owner"]
  partition_key_version = 2
}

# Cosmos DB Built-in Data Contributor を API とローカル開発者に限定する。
resource "azurerm_cosmosdb_sql_role_assignment" "history" {
  for_each            = { api = azurerm_user_assigned_identity.api.principal_id, developer = data.azurerm_client_config.current.object_id }
  resource_group_name = azurerm_resource_group.sample.name
  account_name        = azurerm_cosmosdb_account.history.name
  role_definition_id  = "${azurerm_cosmosdb_account.history.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  scope               = "${azurerm_cosmosdb_account.history.id}/dbs/${azurerm_cosmosdb_sql_database.history.name}/colls/${azurerm_cosmosdb_sql_container.threads.name}"
  principal_id        = each.value
}

# GitHub Actions 専用の ID。アプリ実行用の ID と分け、推論・履歴権限は付けない。
resource "azurerm_user_assigned_identity" "github" {
  count               = local.github_enabled ? 1 : 0
  name                = "id-sora-github"
  location            = var.location
  resource_group_name = azurerm_resource_group.sample.name
}

resource "azurerm_federated_identity_credential" "main" {
  count     = local.github_enabled ? 1 : 0
  name      = "github-main"
  parent_id = azurerm_user_assigned_identity.github[0].id
  issuer    = "https://token.actions.githubusercontent.com"
  audience  = ["api://AzureADTokenExchange"]
  subject   = var.github_subject
}

resource "azurerm_role_assignment" "publish" {
  for_each = local.github_enabled ? {
    AcrPush                         = azurerm_container_registry.api.id
    "Storage Blob Data Contributor" = azurerm_storage_account.web.id
  } : {}
  scope                = each.value
  role_definition_name = each.key
  principal_type       = "ServicePrincipal"
  principal_id         = azurerm_user_assigned_identity.github[0].principal_id
}

# 初回の API 作成は Terraform が行い、以降は Actions からイメージを更新できる。
resource "azurerm_role_assignment" "release" {
  count                = local.github_enabled && var.api_tag != "" ? 1 : 0
  scope                = azurerm_container_app.api[0].id
  role_definition_name = "Container Apps Contributor"
  principal_type       = "ServicePrincipal"
  principal_id         = azurerm_user_assigned_identity.github[0].principal_id
}
