resource "aws_db_instance" "main" {
  identifier                   = "b2b-pricing-${var.env}"
  engine                       = "postgres"
  engine_version               = "17"
  instance_class               = "db.t4g.small"
  allocated_storage            = 20
  max_allocated_storage        = 100
  db_name                      = "pricing"
  username                     = "app"
  manage_master_user_password  = true
  db_subnet_group_name         = module.vpc.database_subnet_group_name
  vpc_security_group_ids       = [aws_security_group.db.id]
  multi_az                     = var.env == "prod"
  storage_encrypted            = true
  backup_retention_period      = 7
  deletion_protection          = var.env == "prod"
  skip_final_snapshot          = var.env != "prod"
  performance_insights_enabled = true
}

# Shopify app credentials and the metrics token. Values are set outside Terraform
# (aws secretsmanager put-secret-value), never committed.
resource "aws_secretsmanager_secret" "app" {
  name = "b2b-pricing/${var.env}/app"
}
