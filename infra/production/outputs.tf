# Values for GitHub environment secrets and the worker host. Read them with `terraform output -raw <name>`.

output "vercel_project_ids" {
  value = merge({ api = vercel_project.api.id }, { for k, p in vercel_project.front : k => p.id })
}

output "api_origin" {
  value = local.api_host
}

output "migration_database_url" {
  description = "Neon owner role, direct (not pooled). Used by migrations and backups."
  value       = local.db.connection_uri
  sensitive   = true
}

output "app_user_password" {
  value     = random_password.app_user.result
  sensitive = true
}

output "app_platform_password" {
  value     = random_password.app_platform.result
  sensitive = true
}

output "worker_env" {
  description = "Env file for the worker container (MODE=worker), on Neon's direct host."
  sensitive   = true
  value = join("\n", [for k, v in merge(local.backend_env, {
    MODE                  = "worker"
    DATABASE_URL          = "postgres://app_user:${random_password.app_user.result}@${local.direct}"
    DATABASE_URL_PLATFORM = "postgres://app_platform:${random_password.app_platform.result}@${local.direct}"
    # Docker env files cannot hold a multi-line PEM; the backend accepts the key with \n escapes.
    JWT_PRIVATE_KEY = replace(tls_private_key.jwt.private_key_pem_pkcs8, "\n", "\\n")
  }) : "${k}=${v}"])
}
