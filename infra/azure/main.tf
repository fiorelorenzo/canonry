# Canonry on the shared `rebase` platform: the app and the landing, production and preview.
# A Web App exists once `images` names its image. Until then only the ground under it does,
# which is what the first image push needs.

terraform {
  required_version = ">= 1.11"

  backend "azurerm" {
    key = "canonry.tfstate"
  }

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.16"
    }
    azapi = {
      source  = "azure/azapi"
      version = "~> 2.14"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }
}

provider "azurerm" {
  features {}
  subscription_id                 = var.subscription_id
  resource_provider_registrations = "none"
}

provider "azapi" {
  subscription_id = var.subscription_id
}

variable "subscription_id" {
  description = "Subscription everything lives in. Not a secret."
  type        = string
}

variable "registry_name" {
  description = "Container registry of the platform."
  type        = string
}

variable "founders" {
  description = "Object ids of the people who may read the vaults, name to id."
  type        = map(string)
}

variable "images" {
  description = <<-TEXT
    Site (`app-production`, `app-preview`, `landing-production`, `landing-preview`) to its
    image by digest. What a Web App is first created with: from then on the deploy moves
    the image and Terraform leaves it alone.
  TEXT
  type        = map(string)
  default     = {}
}

variable "live" {
  description = "Site to the names it answers on, with `managed` true once the DNS points here."
  type = map(object({
    hostnames = set(string)
    managed   = optional(bool, false)
  }))
  default = {}
}

variable "stopped" {
  description = "Sites whose Web App must not run, while their data is restored."
  type        = set(string)
  default     = []
}

locals {
  # What GitHub calls the repository in its OIDC tokens (`sub_claim_prefix`).
  subject_prefix = "repo:fiorelorenzo@29930922/canonry@1330266364"

  # `product` names the resource group, vault and site: at most 12 characters.
  environments = {
    app-production     = { kind = "app", product = "canonry", environment = "production", database = "canonry", connections = 8, url = "https://app.canonry.io" }
    app-preview        = { kind = "app", product = "canonry", environment = "preview", database = "canonry_preview", connections = 4, url = "https://preview.canonry.io" }
    landing-production = { kind = "landing", product = "canonry-site", environment = "production", database = "canonry_landing", connections = 5, url = "https://canonry.io" }
    landing-preview    = { kind = "landing", product = "canonry-site", environment = "preview", database = "canonry_landing_preview", connections = 3, url = "https://landing-preview.canonry.io" }
  }

  # pgvector is not trusted, so the database owner cannot create it.
  extensions = { app = " --extension vector --extension btree_gin", landing = "" }

  settings = {
    for name, e in local.environments : name => merge(
      {
        PORT   = "8080"
        ORIGIN = e.url
      },
      e.kind == "app" ? {
        MAIL_FROM = "Canonry <noreply@canonry.io>"
        # Only /home outlives a deploy, and both are paid artefacts or read again later.
        IMPORT_ROOT = "/home/imports"
        MEDIA_ROOT  = "/home/media"
      } : {},
      # The landing's preview sends no mail.
      name == "landing-production" ? { MAIL_FROM = "Canonry <noreply@canonry.io>" } : {},
    )
  }

  # Only what production has today. Vault secret names are these, lower case with dashes.
  secret_names = {
    app-production     = ["AI_GATEWAY_API_KEY", "BETTER_AUTH_SECRET", "ELEVENLABS_API_KEY", "REPLICATE_API_TOKEN", "RESEND_API_KEY", "STAFF_EMAILS"]
    app-preview        = ["AI_GATEWAY_API_KEY", "BETTER_AUTH_SECRET", "ELEVENLABS_API_KEY", "REPLICATE_API_TOKEN", "RESEND_API_KEY", "STAFF_EMAILS"]
    landing-production = ["RESEND_API_KEY"]
    landing-preview    = []
  }

  secrets = {
    for name, names in local.secret_names : name => merge(
      { DATABASE_URL = "database-url" },
      { for secret in names : secret => lower(replace(secret, "_", "-")) },
    )
  }

  sites = {
    for name, image in var.images : name => {
      web = {
        image = image
        port  = 8080
        main  = true
        env   = toset(concat(keys(local.settings[name]), keys(local.secrets[name])))
      }
    }
  }
}

module "platform" {
  source = "git::https://github.com/letsrebase/rebase.git//infra/azure/modules/platform-lookup?ref=09a267987f20e273d67cf641d4a5f7e0d38cbafb"
  name   = "rebase"
}

data "azurerm_container_registry" "this" {
  name                = var.registry_name
  resource_group_name = "rebase-registry"
}

module "ground" {
  for_each = local.environments
  source   = "git::https://github.com/letsrebase/rebase.git//infra/azure/modules/app?ref=09a267987f20e273d67cf641d4a5f7e0d38cbafb"

  product      = each.value.product
  environment  = each.value.environment
  platform     = module.platform.platform
  registry_id  = data.azurerm_container_registry.this.id
  vault_admins = var.founders
  github       = { subject_prefix = local.subject_prefix, environment = "${each.value.kind}-${each.value.environment}" }
}

module "database" {
  for_each = local.environments
  source   = "git::https://github.com/letsrebase/rebase.git//infra/azure/modules/database?ref=09a267987f20e273d67cf641d4a5f7e0d38cbafb"

  app      = module.ground[each.key].app
  platform = module.platform.platform
  name     = each.value.database
}

module "site" {
  for_each = local.sites
  source   = "git::https://github.com/letsrebase/rebase.git//infra/azure/modules/web-app?ref=09a267987f20e273d67cf641d4a5f7e0d38cbafb"

  app                  = module.ground[each.key].app
  platform             = module.platform.platform
  health_path          = "/healthz"
  enabled              = !contains(var.stopped, each.key)
  hostnames            = try(var.live[each.key].hostnames, [])
  managed_certificates = try(var.live[each.key].managed, false) ? var.live[each.key].hostnames : []
  settings             = local.settings[each.key]
  secrets              = local.secrets[each.key]
  containers           = each.value

  depends_on = [module.database]
}

output "github_variables" {
  description = "Variables of each GitHub Environment."
  value       = { for name, ground in module.ground : name => ground.github_variables }
}

output "db_create" {
  description = "Run once each in the maintenance shell."
  value       = { for name, database in module.database : name => "${database.db_create}${local.extensions[local.environments[name].kind]} --limit ${local.environments[name].connections}" }
}

output "names" {
  description = "Per Web App: CNAME target, A record target, and the value of its asuid TXT records."
  value = {
    for name, site in module.site : name => {
      cname = site.default_hostname
      a     = site.inbound_ip
      asuid = site.domain_verification_id
    }
  }
}
