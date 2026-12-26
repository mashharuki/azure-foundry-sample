variable "resource_group" { type = string }
variable "subscription_id" { type = string }
variable "location" { type = string }
variable "principals" { type = map(string) }

# 履歴専用のサーバーレス Cosmos DB。キー認証は無効化し、データ用 RBAC を使う。
resource "azurerm_cosmosdb_account" "history" {
  name                         = "sora-history-${substr(sha256(var.subscription_id), 0, 14)}"
  location                     = var.location
  resource_group_name          = var.resource_group
  offer_type                   = "Standard"
  kind                         = "GlobalDocumentDB"
  local_authentication_enabled = false
  # 要求量に応じて利用するため、データベースやコンテナには固定のスループットを指定しない。
  capabilities { name = "EnableServerless" }
  consistency_policy { consistency_level = "Session" }
  geo_location {
    location          = var.location
    failover_priority = 0
  }
}

# API の cosmosHistory が参照する sora データベースと threads コンテナを用意する。
resource "azurerm_cosmosdb_sql_database" "history" {
  name                = "sora"
  resource_group_name = var.resource_group
  account_name        = azurerm_cosmosdb_account.history.name
}

# 検証済みのテナント ID とユーザー ID を連結した owner で履歴を分ける。
resource "azurerm_cosmosdb_sql_container" "threads" {
  name                  = "threads"
  resource_group_name   = var.resource_group
  account_name          = azurerm_cosmosdb_account.history.name
  database_name         = azurerm_cosmosdb_sql_database.history.name
  partition_key_paths   = ["/owner"]
  partition_key_version = 2
}

# Cosmos DB Built-in Data Contributor を API とローカル開発者に限定する。
# 権限の範囲を会話コンテナに絞る。利用者ごとの分離は API が検証済みの owner を使って行う。
resource "azurerm_cosmosdb_sql_role_assignment" "history" {
  for_each            = var.principals
  resource_group_name = var.resource_group
  account_name        = azurerm_cosmosdb_account.history.name
  role_definition_id  = "${azurerm_cosmosdb_account.history.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  scope               = "${azurerm_cosmosdb_account.history.id}/dbs/${azurerm_cosmosdb_sql_database.history.name}/colls/${azurerm_cosmosdb_sql_container.threads.name}"
  principal_id        = each.value
}

output "endpoint" { value = azurerm_cosmosdb_account.history.endpoint }
# 認証方式とパーティションキーは、ルートのモックテストで構成の意図を検証するために公開する。
output "key_auth" { value = azurerm_cosmosdb_account.history.local_authentication_enabled }
output "partition" { value = one(azurerm_cosmosdb_sql_container.threads.partition_key_paths) }
