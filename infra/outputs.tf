# apps/api/.env の AZURE_OPENAI_ENDPOINT に渡すベース URL。
# API のパスは apps/api/src/lib/client.ts で追加する。
output "endpoint" {
  value = "https://${azurerm_cognitive_account.foundry.custom_subdomain_name}.openai.azure.com"
}

# apps/api/.env の AZURE_OPENAI_DEPLOYMENT に渡す名前。
# API リクエストの model 欄に指定する。
output "deployment" {
  value = azurerm_cognitive_deployment.chat.name
}

# Azure CLI のログインには短いレジストリ名、Docker のタグには完全なホスト名を使う。
output "registry" {
  value = azurerm_container_registry.api.name
}
output "registry_host" {
  value = azurerm_container_registry.api.login_server
}
output "web_storage" {
  value = azurerm_storage_account.web.name
}
output "web_url" {
  value = azurerm_storage_account.web.primary_web_endpoint
}
# 初回構築では API がまだ存在しない。one は空のリストに対して null を返すため、未作成でも参照できる。
output "api_url" {
  value = one([for app in azurerm_container_app.api : "https://${app.ingress[0].fqdn}"])
}

# ローカル API の環境変数と、静的サイトに埋め込む公開値を分離する。
output "api_environment" {
  value = merge(local.api_environment, {
    AZURE_OPENAI_ENDPOINT   = "https://${local.account_name}.openai.azure.com"
    AZURE_OPENAI_DEPLOYMENT = azurerm_cognitive_deployment.chat.name
  })
}

locals {
  # Vite はこれらの値をビルド時に公開ファイルへ埋め込む。トークンやシークレットを追加しない。
  web_environment = {
    VITE_ENTRA_TENANT_ID = var.tenant_id
    VITE_ENTRA_SPA_ID    = azuread_application.spa.client_id
    VITE_ENTRA_API_ID    = azuread_application.api.client_id
  }
}
output "web_environment" {
  value = local.web_environment
}

# CD で使う GitHub Actions Variables。トークンやパスワードは出力しない。
locals {
  # OIDC を使わない場合と API 作成前は空のマップを返し、GitHub の変数を作成しない。
  github_variables = local.github_enabled && var.api_tag != "" ? merge(local.web_environment, {
    AZURE_DEPLOY_ENABLED  = tostring(var.github_deploy_enabled)
    AZURE_CLIENT_ID       = azurerm_user_assigned_identity.github[0].client_id
    AZURE_TENANT_ID       = var.tenant_id
    AZURE_SUBSCRIPTION_ID = var.subscription_id
    AZURE_RESOURCE_GROUP  = azurerm_resource_group.sample.name
    ACR_NAME              = azurerm_container_registry.api.name
    ACR_HOST              = azurerm_container_registry.api.login_server
    API_APP               = azurerm_container_app.api[0].name
    VITE_API_URL          = "https://${azurerm_container_app.api[0].ingress[0].fqdn}"
    WEB_STORAGE           = azurerm_storage_account.web.name
  }) : {}
}

# backend ブロックからリソースを直接参照できないため、初回適用後に設定を生成する。
output "state_backend" {
  value = {
    storage_account_name = module.state.account
    container_name       = module.state.container
    key                  = "sora.tfstate"
    use_azuread_auth     = true
    use_cli              = true
    tenant_id            = var.tenant_id
    subscription_id      = var.subscription_id
  }
}

output "github_variables" {
  value = local.github_variables
}
