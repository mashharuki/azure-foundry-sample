# 実際の Azure 資格情報を使わず、初回と公開後の構成を検証する。
mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = { object_id = "00000000-0000-4000-8000-000000000003" }
  }
}
mock_provider "azuread" {}

variables {
  subscription_id = "00000000-0000-4000-8000-000000000001"
  tenant_id       = "00000000-0000-4000-8000-000000000002"
  api_tag         = ""
  github_subject  = ""
}

run "bootstrap" {
  command = plan
  assert {
    condition     = length(azurerm_container_app.api) == 0 && length(azurerm_user_assigned_identity.github) == 0
    error_message = "初回は API と GitHub Actions の ID を作成しません。"
  }
  assert {
    condition     = !azurerm_cosmosdb_account.history.local_authentication_enabled && one(azurerm_cosmosdb_sql_container.threads.partition_key_paths) == "/owner"
    error_message = "キー認証を無効にし owner で分割してください。"
  }
}

run "release" {
  command = plan
  variables {
    api_tag        = "test"
    client_ipv4    = "203.0.113.10"
    github_subject = "repo:example@123456/sora@456789:ref:refs/heads/main"
  }
  assert {
    condition     = length(azurerm_role_assignment.release) == 1 && azurerm_federated_identity_credential.main[0].subject == var.github_subject
    error_message = "指定した main ブランチにデプロイを許可してください。"
  }
}
