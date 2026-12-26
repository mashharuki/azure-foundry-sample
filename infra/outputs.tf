# app/.env の AZURE_OPENAI_ENDPOINT に渡すベース URL。
# API のパスは app/src/client.ts で追加する。
output "endpoint" {
  value = "https://${azurerm_cognitive_account.foundry.custom_subdomain_name}.openai.azure.com"
}

# app/.env の AZURE_OPENAI_DEPLOYMENT に渡す名前。
# API リクエストの model 欄に指定する。
output "deployment" {
  value = azurerm_cognitive_deployment.chat.name
}
