# Production (T56)

Terraform for production: a Neon Postgres 16 project in Mumbai with point-in-time restore, an Upstash Redis
database in `ap-south-1`, and four Vercel projects (`<prefix>-api`, `-web`, `-admin`, `-console`) with their
production environment variables. Staging keeps using the Git-connected Vercel projects.

Production projects are not linked to Git. They change only through **Deploy production** in GitHub Actions.

## Apply (owner, once)

```sh
cd infra/production
export VERCEL_API_TOKEN=...   NEON_API_KEY=...
cat > prod.tfvars <<'TF'
vercel_team     = "<team slug>"
upstash_email   = "<upstash account email>"
upstash_api_key = "<upstash api key>"
# vendor_env = { RAZORPAY_KEY_ID = "...", RAZORPAY_KEY_SECRET = "...", RAZORPAY_WEBHOOK_SECRET = "...", GOOGLE_MAPS_API_KEY = "...", BLOB_READ_WRITE_TOKEN = "..." }
# store_env  = { STORE_BRAND_ID = "...", STORE_OUTLET_ID = "..." }
TF
terraform init && terraform apply -var-file=prod.tfvars
```

State is local and holds secrets: keep `terraform.tfstate` and `prod.tfvars` off git (`.gitignore` covers both)
and move state to an HCP Terraform workspace before anyone else applies.

## Wire up GitHub (owner, once)

Create the GitHub environment `production` (Settings, Environments) and add yourself as a required reviewer.
Then, from this folder, with `gh` signed in:

```sh
E="--env production"
terraform output -raw migration_database_url | gh secret set PROD_MIGRATION_DATABASE_URL $E
terraform output -raw app_user_password      | gh secret set PROD_APP_USER_PASSWORD $E
terraform output -raw app_platform_password  | gh secret set PROD_APP_PLATFORM_PASSWORD $E
openssl rand -base64 32                      | gh secret set BACKUP_PASSPHRASE $E   # also store it in your password manager
gh secret set VERCEL_TOKEN $E                                                        # paste a Vercel token
gh variable set VERCEL_ORG_ID $E --body "<team id>"
gh variable set PROD_API_ORIGIN $E --body "$(terraform output -raw api_origin)"
for a in api web admin console; do
  gh variable set "PROD_PROJECT_${a^^}" $E --body "$(terraform output -json vercel_project_ids | jq -r .$a)"
done
```

The worker container gets its env file from `terraform output -raw worker_env > worker.env` (see `docs/deploy.md`).

## Release

Actions, **Deploy production**, Run workflow, pick the ref. It backs up the database, runs migrations, deploys the
API, then web, admin and console, and checks `/v1/health`. Migrations must stay backward compatible with the
running API for the minutes between the two steps (add columns, backfill, then drop in a later release).

Rollback of code: in Vercel, Promote the previous production deployment of each project. Rollback of data: see
"Restore production data" in `docs/runbooks.md`.

## Backups

- Neon point-in-time restore for `pitr_seconds` (7 days by default; needs a paid Neon plan).
- **Backup production database** runs nightly at 03:00 IST and before every release: a `pg_dump` checked with
  `pg_restore --list`, encrypted with `BACKUP_PASSPHRASE`, kept 30 days as a workflow artifact.
