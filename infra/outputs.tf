# apps/api/.env の AZURE_OPENAI_ENDPOINT に渡すベース URL。
# API のパスは apps/api/src/client.ts で追加する。
output "endpoint" {
  value = "https://${azurerm_cognitive_account.foundry.custom_subdomain_name}.openai.azure.com"
}

# apps/api/.env の AZURE_OPENAI_DEPLOYMENT に渡す名前。
# API リクエストの model 欄に指定する。
output "deployment" {
  value = azurerm_cognitive_deployment.chat.name
}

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
output "api_url" {
  value = one([for app in azurerm_container_app.api : "https://${app.ingress[0].fqdn}"])
}
