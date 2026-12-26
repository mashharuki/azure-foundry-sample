variable "resource_group" { type = string }
variable "subscription_id" { type = string }
variable "location" { type = string }
variable "principal_id" { type = string }

# Web 公開用のストレージとは別の専用アカウント。アクセスキーと匿名公開を禁止する。
resource "azurerm_storage_account" "state" {
  name                            = "soratf${substr(sha256(var.subscription_id), 0, 14)}"
  resource_group_name             = var.resource_group
  location                        = var.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  shared_access_key_enabled       = false
  allow_nested_items_to_be_public = false
  blob_properties {
    # 更新前の state を追跡できるようにする。保存先ごと削除すると過去のバージョンも利用できなくなる。
    versioning_enabled = true
  }
}

# storage_account_id を指定し、管理プレーンでコンテナを作成する。
resource "azurerm_storage_container" "state" {
  name                  = "tfstate"
  storage_account_id    = azurerm_storage_account.state.id
  container_access_type = "private"
}

# Terraform 実行者が state を読み書きし、更新中に Blob をロックできるようにする。
# Web アプリや GitHub の配信用 ID にはこの権限を付与しない。
resource "azurerm_role_assignment" "state" {
  scope                = azurerm_storage_container.state.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = var.principal_id
}

output "account" { value = azurerm_storage_account.state.name }
output "container" { value = azurerm_storage_container.state.name }
