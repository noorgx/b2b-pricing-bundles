variable "region" {
  type    = string
  default = "us-east-1"
}
variable "env" {
  type    = string
  default = "prod"
}
variable "image" {
  description = "App image (web and worker), e.g. ghcr.io/noorgx/b2b-pricing-bundles:sha"
  type        = string
}
variable "app_url" {
  description = "Public HTTPS URL of the app, set as application_url in shopify.app.toml"
  type        = string
}
variable "certificate_arn" {
  description = "ACM certificate for the app domain"
  type        = string
}
variable "web_count" {
  type    = number
  default = 2
}
variable "worker_count" {
  type    = number
  default = 1
}
