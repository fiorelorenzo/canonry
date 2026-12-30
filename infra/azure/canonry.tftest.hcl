# Plans against invented Azure answers: no account, no network.

mock_provider "azapi" {
  mock_resource "azapi_resource" {
    defaults = {
      id     = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.Web/sites/x"
      output = { properties = { defaultHostName = "x.azurewebsites.net", inboundIpAddress = "192.0.2.1", customDomainVerificationId = "ABC" } }
    }
  }
}

mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = {
      tenant_id       = "00000000-0000-0000-0000-000000000001"
      subscription_id = "00000000-0000-0000-0000-000000000000"
    }
  }
  mock_data "azurerm_service_plan" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.Web/serverFarms/rebase-plan", location = "swedencentral" }
  }
  mock_data "azurerm_subnet" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.Network/virtualNetworks/rebase-network/subnets/apps" }
  }
  mock_data "azurerm_log_analytics_workspace" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.OperationalInsights/workspaces/rebase-logs" }
  }
  mock_data "azurerm_monitor_action_group" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.Insights/actionGroups/rebase-alerts" }
  }
  mock_data "azurerm_postgresql_flexible_server" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.DBforPostgreSQL/flexibleServers/rebase-postgres", fqdn = "rebase-postgres.postgres.database.azure.com" }
  }
  mock_data "azurerm_user_assigned_identity" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.ManagedIdentity/userAssignedIdentities/rebase-ops", principal_id = "00000000-0000-0000-0000-000000000009" }
  }
  mock_data "azurerm_container_registry" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.ContainerRegistry/registries/rebase" }
  }
  mock_resource "azurerm_resource_group" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/x" }
  }
  mock_resource "azurerm_key_vault" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.KeyVault/vaults/x" }
  }
  mock_resource "azurerm_key_vault_secret" {
    defaults = { resource_versionless_id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.KeyVault/vaults/x/secrets/y", versionless_id = "https://x.vault.azure.net/secrets/y" }
  }
  mock_resource "azurerm_user_assigned_identity" {
    defaults = {
      id           = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.ManagedIdentity/userAssignedIdentities/x"
      principal_id = "00000000-0000-0000-0000-000000000002"
      client_id    = "00000000-0000-0000-0000-000000000003"
    }
  }
  mock_resource "azurerm_app_service_custom_hostname_binding" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.Web/sites/x/hostNameBindings/example.test" }
  }
  mock_resource "azurerm_app_service_managed_certificate" {
    defaults = { id = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rebase-platform/providers/Microsoft.Web/certificates/example.test" }
  }
}

variables {
  subscription_id = "00000000-0000-0000-0000-000000000000"
  registry_name   = "rebase"
  founders        = { one = "00000000-0000-0000-0000-000000000004" }
}

run "without_images_only_the_ground_exists" {
  assert {
    condition     = length(module.ground) == 4 && length(module.site) == 0
    error_message = "A site with no image must have its vault and identity and no Web App."
  }
}

run "two_web_apps_per_environment" {
  variables {
    images = {
      app-production     = "r.azurecr.io/web@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      app-preview        = "r.azurecr.io/web@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      landing-production = "r.azurecr.io/landing@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      landing-preview    = "r.azurecr.io/landing@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    }
  }

  assert {
    condition     = length(module.site) == 4
    error_message = "The app and the landing, in two environments."
  }
  assert {
    condition = alltrue([for name, containers in local.sites :
      containers.web.main && containers.web.port == 8080 && local.settings[name].PORT == "8080"
    ])
    error_message = "The main container listens on 8080 and is told to."
  }
  assert {
    condition = alltrue(flatten([for settings in values(local.settings) :
      [for setting in keys(settings) : !can(regex("KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL|STAFF", setting))]
    ]))
    error_message = "A secret is a vault reference, never a plain setting."
  }
  assert {
    condition     = output.db_create["app-preview"] != "" && strcontains(output.db_create["app-production"], "--extension vector") && !strcontains(output.db_create["landing-production"], "--extension")
    error_message = "The app's databases need their extensions, the landing's none."
  }
}
