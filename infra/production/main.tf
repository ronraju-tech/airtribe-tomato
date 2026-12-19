# Production (T56): Neon Postgres, Upstash Redis and four Vercel projects with their environment variables.
# Staging stays on the Git-connected Vercel projects; production projects have no Git link and are deployed
# only by .github/workflows/deploy-production.yml, after a backup and migrations.

terraform {
  required_version = ">= 1.6"
  required_providers {
    vercel  = { source = "vercel/vercel", version = ">= 4.8, < 5.0" }
    neon    = { source = "kislerdm/neon", version = ">= 0.6" }
    upstash = { source = "upstash/upstash", version = ">= 1.5" }
    random  = { source = "hashicorp/random", version = ">= 3.6" }
    tls     = { source = "hashicorp/tls", version = ">= 4.0" }
  }
  # shortcut: local state (it holds secrets, keep it off git). Move to an HCP Terraform workspace before a second person applies.
}

provider "vercel" {
  team = var.vercel_team
}

provider "upstash" {
  email   = var.upstash_email
  api_key = var.upstash_api_key
}

# ---------- Data ----------

resource "neon_project" "prod" {
  name                      = "${var.prefix}-prod"
  region_id                 = "aws-ap-south-1"
  pg_version                = 16
  history_retention_seconds = var.pitr_seconds
  default_branch_protected  = true
  branch {
    name          = "main"
    database_name = "airtribe"
    role_name     = "airtribe_owner"
  }
}

resource "upstash_redis_database" "prod" {
  database_name  = "${var.prefix}-prod"
  region         = "global"
  primary_region = "ap-south-1"
  tls            = true
  eviction       = false
}

# ---------- Secrets the apps share ----------

resource "random_password" "app_user" {
  length  = 32
  special = false
}

resource "random_password" "app_platform" {
  length  = 32
  special = false
}

resource "random_password" "secret" {
  for_each = toset(["OTP_SECRET", "QUOTE_SECRET", "METRICS_TOKEN", "SMS_WEBHOOK_SECRET"])
  length   = 48
  special  = false
}

resource "tls_private_key" "jwt" {
  algorithm = "RSA"
  rsa_bits  = 2048
}

locals {
  db       = neon_project.prod
  pooled   = "${local.db.database_host_pooler}/${local.db.database_name}?sslmode=require"
  direct   = "${local.db.database_host}/${local.db.database_name}?sslmode=require"
  redis    = "rediss://default:${upstash_redis_database.prod.password}@${upstash_redis_database.prod.endpoint}:${upstash_redis_database.prod.port}"
  api_host = "https://${var.prefix}-api.vercel.app"

  backend_env = merge(
    {
      NODE_ENV              = "production"
      MODE                  = "api"
      DATABASE_URL          = "postgres://app_user:${random_password.app_user.result}@${local.pooled}"
      DATABASE_URL_PLATFORM = "postgres://app_platform:${random_password.app_platform.result}@${local.pooled}"
      REDIS_URL             = local.redis
      JWT_PRIVATE_KEY       = tls_private_key.jwt.private_key_pem_pkcs8
      JWT_KID               = var.jwt_kid
    },
    { for k, v in random_password.secret : k => v.result },
    # Vendor keys left empty stay unset, so the backend keeps its fake adapter for that vendor.
    { for k, v in var.vendor_env : k => v if v != "" },
  )

  frontends = {
    web     = { framework = "nextjs", env = merge({ API_URL = local.api_host }, { for k, v in var.store_env : k => v if v != "" }) }
    admin   = { framework = "vite", env = {} }
    console = { framework = "vite", env = { VITE_API_ORIGIN = local.api_host } }
  }
}

# ---------- Vercel ----------

resource "vercel_project" "api" {
  name                         = "${var.prefix}-api"
  root_directory               = "apps/backend"
  preview_deployments_disabled = true
  resource_config              = { fluid = true }
}

resource "vercel_project_environment_variables" "api" {
  project_id = vercel_project.api.id
  variables  = [for k, v in local.backend_env : { key = k, value = v, target = ["production"], sensitive = true }]
}

resource "vercel_project" "front" {
  for_each                     = local.frontends
  name                         = "${var.prefix}-${each.key}"
  framework                    = each.value.framework
  root_directory               = "apps/${each.key}"
  preview_deployments_disabled = true
}

resource "vercel_project_environment_variables" "front" {
  for_each   = { for k, v in local.frontends : k => v if length(v.env) > 0 }
  project_id = vercel_project.front[each.key].id
  variables  = [for k, v in each.value.env : { key = k, value = v, target = ["production"], sensitive = false }]
}
