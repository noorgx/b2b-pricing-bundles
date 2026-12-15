resource "aws_ecs_cluster" "main" {
  name = "b2b-pricing-${var.env}"
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/b2b-pricing/${var.env}"
  retention_in_days = 30
}

data "aws_iam_policy_document" "assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "b2b-pricing-exec-${var.env}"
  assume_role_policy = data.aws_iam_policy_document.assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# Least privilege: the tasks may read only their own secrets.
resource "aws_iam_role_policy" "secrets" {
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = [aws_secretsmanager_secret.app.arn, aws_db_instance.main.master_user_secret[0].secret_arn]
    }]
  })
}

locals {
  db_secret = aws_db_instance.main.master_user_secret[0].secret_arn
  common_env = [
    { name = "NODE_ENV", value = "production" },
    { name = "SHOPIFY_APP_URL", value = var.app_url },
    { name = "SCOPES", value = "read_products,write_discounts,write_cart_transforms" },
    { name = "SHOPIFY_BILLING_LIVE", value = var.env == "prod" ? "1" : "0" },
    { name = "DB_HOST", value = aws_db_instance.main.address },
  ]
  common_secrets = [
    { name = "SHOPIFY_API_KEY", valueFrom = "${aws_secretsmanager_secret.app.arn}:SHOPIFY_API_KEY::" },
    { name = "SHOPIFY_API_SECRET", valueFrom = "${aws_secretsmanager_secret.app.arn}:SHOPIFY_API_SECRET::" },
    { name = "METRICS_TOKEN", valueFrom = "${aws_secretsmanager_secret.app.arn}:METRICS_TOKEN::" },
    { name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.app.arn}:DATABASE_URL::" },
  ]
  log = {
    logDriver = "awslogs"
    options = {
      awslogs-group         = aws_cloudwatch_log_group.app.name
      awslogs-region        = var.region
      awslogs-stream-prefix = "app"
    }
  }
}

resource "aws_ecs_task_definition" "web" {
  family                   = "b2b-web-${var.env}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  container_definitions = jsonencode([{
    name             = "web"
    image            = var.image
    portMappings     = [{ containerPort = 3000 }]
    environment      = local.common_env
    secrets          = local.common_secrets
    logConfiguration = local.log
    healthCheck = {
      command  = ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/healthz || exit 1"]
      interval = 15
      retries  = 3
    }
  }])
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "b2b-worker-${var.env}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  container_definitions = jsonencode([{
    name             = "worker"
    image            = var.image
    command          = ["node", "build/worker.mjs"]
    environment      = local.common_env
    secrets          = local.common_secrets
    logConfiguration = local.log
    stopTimeout      = 30
  }])
}

# Migrations run as a one-off task before each deploy (CI: aws ecs run-task).
resource "aws_ecs_task_definition" "migrate" {
  family                   = "b2b-migrate-${var.env}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn
  container_definitions = jsonencode([{
    name             = "migrate"
    image            = var.image
    command          = ["npx", "prisma", "migrate", "deploy"]
    secrets          = local.common_secrets
    logConfiguration = local.log
  }])
}

resource "aws_ecs_service" "web" {
  name                               = "web"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.web.arn
  desired_count                      = var.web_count
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets         = module.vpc.private_subnets
    security_groups = [aws_security_group.app.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.web.arn
    container_name   = "web"
    container_port   = 3000
  }
}

resource "aws_ecs_service" "worker" {
  name            = "worker"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count   = var.worker_count
  launch_type     = "FARGATE"
  network_configuration {
    subnets         = module.vpc.private_subnets
    security_groups = [aws_security_group.app.id]
  }
}

resource "aws_appautoscaling_target" "web" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.web.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.web_count
  max_capacity       = 8
}

resource "aws_appautoscaling_policy" "web_cpu" {
  name               = "web-cpu"
  service_namespace  = "ecs"
  resource_id        = aws_appautoscaling_target.web.resource_id
  scalable_dimension = aws_appautoscaling_target.web.scalable_dimension
  policy_type        = "TargetTrackingScaling"
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
