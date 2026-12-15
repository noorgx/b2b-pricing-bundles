-- CreateEnum
CREATE TYPE "Plan" AS ENUM ('NONE', 'STARTER', 'GROWTH');

-- CreateEnum
CREATE TYPE "RuleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "Eligibility" AS ENUM ('B2B_ONLY', 'TAGGED_CUSTOMERS', 'EVERYONE');

-- CreateEnum
CREATE TYPE "TargetKind" AS ENUM ('PRODUCT', 'COLLECTION');

-- CreateEnum
CREATE TYPE "BundleStatus" AS ENUM ('DRAFT', 'ACTIVE', 'BROKEN');

-- CreateEnum
CREATE TYPE "JobKind" AS ENUM ('RULE_SYNC', 'BUNDLE_SYNC', 'CART_TRANSFORM_ENSURE', 'VARIANT_DELETED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'DEAD');

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMPTZ(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMPTZ(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shop" (
    "domain" TEXT NOT NULL,
    "plan" "Plan" NOT NULL DEFAULT 'NONE',
    "installedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uninstalledAt" TIMESTAMPTZ(3),
    "cartTransformId" TEXT,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("domain")
);

-- CreateTable
CREATE TABLE "PricingRule" (
    "id" UUID NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "RuleStatus" NOT NULL DEFAULT 'DRAFT',
    "eligibility" "Eligibility" NOT NULL DEFAULT 'B2B_ONLY',
    "shopifyDiscountId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "PricingRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceTier" (
    "id" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "minQuantity" INTEGER NOT NULL,
    "percentOff" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "PriceTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleTarget" (
    "id" UUID NOT NULL,
    "ruleId" UUID NOT NULL,
    "kind" "TargetKind" NOT NULL,
    "gid" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "RuleTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleCustomerTag" (
    "ruleId" UUID NOT NULL,
    "tag" TEXT NOT NULL,

    CONSTRAINT "RuleCustomerTag_pkey" PRIMARY KEY ("ruleId","tag")
);

-- CreateTable
CREATE TABLE "Bundle" (
    "id" UUID NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "parentVariantId" TEXT NOT NULL,
    "percentOff" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "status" "BundleStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Bundle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BundleComponent" (
    "id" UUID NOT NULL,
    "bundleId" UUID NOT NULL,
    "variantId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "BundleComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncJob" (
    "id" UUID NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "kind" "JobKind" NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAfter" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "eventId" TEXT NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("eventId")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "shopDomain" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "detail" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Session_shop_idx" ON "Session"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "PricingRule_shopifyDiscountId_key" ON "PricingRule"("shopifyDiscountId");

-- CreateIndex
CREATE INDEX "PricingRule_shopDomain_deletedAt_idx" ON "PricingRule"("shopDomain", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PriceTier_ruleId_minQuantity_key" ON "PriceTier"("ruleId", "minQuantity");

-- CreateIndex
CREATE UNIQUE INDEX "RuleTarget_ruleId_gid_key" ON "RuleTarget"("ruleId", "gid");

-- CreateIndex
CREATE INDEX "Bundle_shopDomain_deletedAt_idx" ON "Bundle"("shopDomain", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Bundle_shopDomain_parentVariantId_key" ON "Bundle"("shopDomain", "parentVariantId");

-- CreateIndex
CREATE INDEX "BundleComponent_variantId_idx" ON "BundleComponent"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "BundleComponent_bundleId_variantId_key" ON "BundleComponent"("bundleId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "SyncJob_dedupeKey_key" ON "SyncJob"("dedupeKey");

-- CreateIndex
CREATE INDEX "SyncJob_status_runAfter_idx" ON "SyncJob"("status", "runAfter");

-- CreateIndex
CREATE INDEX "AuditLog_shopDomain_at_idx" ON "AuditLog"("shopDomain", "at");

-- AddForeignKey
ALTER TABLE "PricingRule" ADD CONSTRAINT "PricingRule_shopDomain_fkey" FOREIGN KEY ("shopDomain") REFERENCES "Shop"("domain") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriceTier" ADD CONSTRAINT "PriceTier_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "PricingRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleTarget" ADD CONSTRAINT "RuleTarget_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "PricingRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleCustomerTag" ADD CONSTRAINT "RuleCustomerTag_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "PricingRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bundle" ADD CONSTRAINT "Bundle_shopDomain_fkey" FOREIGN KEY ("shopDomain") REFERENCES "Shop"("domain") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BundleComponent" ADD CONSTRAINT "BundleComponent_bundleId_fkey" FOREIGN KEY ("bundleId") REFERENCES "Bundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncJob" ADD CONSTRAINT "SyncJob_shopDomain_fkey" FOREIGN KEY ("shopDomain") REFERENCES "Shop"("domain") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_shopDomain_fkey" FOREIGN KEY ("shopDomain") REFERENCES "Shop"("domain") ON DELETE CASCADE ON UPDATE CASCADE;

-- Business rules the database enforces, not only the app
ALTER TABLE "PriceTier" ADD CONSTRAINT "PriceTier_minQuantity_positive" CHECK ("minQuantity" >= 1);
ALTER TABLE "PriceTier" ADD CONSTRAINT "PriceTier_percentOff_range" CHECK ("percentOff" > 0 AND "percentOff" <= 100);
ALTER TABLE "Bundle" ADD CONSTRAINT "Bundle_percentOff_range" CHECK ("percentOff" >= 0 AND "percentOff" <= 100);
ALTER TABLE "BundleComponent" ADD CONSTRAINT "BundleComponent_quantity_range" CHECK ("quantity" BETWEEN 1 AND 2000);
ALTER TABLE "SyncJob" ADD CONSTRAINT "SyncJob_attempts_nonnegative" CHECK ("attempts" >= 0);
