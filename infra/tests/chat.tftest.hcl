# 実際の Azure 資格情報を使わず、初回と公開後の構成を検証する。
mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = { object_id = "00000000-0000-4000-8000-000000000003" }
  }
}
mock_provider "azuread" {}
mock_provider "github" {}
mock_provider "azurerm" { alias = "state" }

variables {
  subscription_id       = "00000000-0000-4000-8000-000000000001"
  tenant_id             = "00000000-0000-4000-8000-000000000002"
  api_tag               = ""
  github_subject        = ""
  github_deploy_enabled = false
}

# イメージ登録前の初回構築を再現する。公開サイトと state が同じ保存先になっていないことも確認する。
run "bootstrap" {
  command = plan
  assert {
    condition     = output.state_backend.use_azuread_auth && output.state_backend.container_name == "tfstate" && output.state_backend.storage_account_name != output.web_storage
    error_message = "state は公開サイトから分離してください。"
  }
  assert {
    condition     = length(github_actions_variable.chat) == 0 && length(azurerm_container_app.api) == 0 && length(azurerm_user_assigned_identity.github) == 0
    error_message = "初回は API と GitHub Actions の ID を作成しません。"
  }
  assert {
    condition     = !module.history.key_auth && module.history.partition == "/owner"
    error_message = "キー認証を無効にし owner で分割してください。"
  }
}

# GitHub の数値 ID を含む subject から登録先を取り出し、配信は明示的に有効にするまで停止しておく。
run "release" {
  command = plan
  variables {
    api_tag        = "test"
    client_ipv4    = "203.0.113.10"
    github_subject = "repo:example@123456/sora@456789:ref:refs/heads/main"
  }
  assert {
    condition     = github_actions_variable.chat["AZURE_DEPLOY_ENABLED"].value == "false" && github_actions_variable.chat["AZURE_CLIENT_ID"].repository == "sora" && local.github_owner == "example"
    error_message = "指定したリポジトリで CD を無効にして開始します。"
  }
  assert {
    condition     = length(azurerm_role_assignment.release) == 1 && azurerm_federated_identity_credential.main[0].subject == var.github_subject
    error_message = "指定した main ブランチにデプロイを許可してください。"
  }
}
