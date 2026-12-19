variable "prefix" {
  description = "Name prefix for every resource. Vercel project names become <prefix>-api, <prefix>-web and so on."
  type        = string
  default     = "airtribe-prod"
}

variable "vercel_team" {
  description = "Vercel team slug or id. The provider reads VERCEL_API_TOKEN from the environment."
  type        = string
}

variable "upstash_email" {
  type = string
}

variable "upstash_api_key" {
  type      = string
  sensitive = true
}

variable "pitr_seconds" {
  description = "Neon point-in-time restore window. 7 days needs a paid Neon plan; the free plan allows much less."
  type        = number
  default     = 604800
}

variable "jwt_kid" {
  type    = string
  default = "prod-2026-12"
}

variable "vendor_env" {
  description = "Vendor keys for the API (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, GOOGLE_MAPS_API_KEY, BLOB_READ_WRITE_TOKEN, SENTRY_DSN). Leave a key out or empty to keep its fake adapter."
  type        = map(string)
  default     = {}
  sensitive   = true
}

variable "store_env" {
  description = "Single-brand web store settings (STORE_BRAND_ID, STORE_OUTLET_ID) until pilot brands have their own domains."
  type        = map(string)
  default     = {}
}
