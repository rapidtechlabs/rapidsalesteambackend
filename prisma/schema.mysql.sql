-- =============================================================================
-- RapidTech Labs — Autonomous Global AI Sales Agent
-- MySQL 8.x Schema (matches backend/prisma/schema.prisma exactly)
-- Run with: mysql -u root -p < backend/prisma/schema.mysql.sql
-- =============================================================================

CREATE DATABASE IF NOT EXISTS `rapidtech_sales`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE `rapidtech_sales`;

-- 1. campaigns
CREATE TABLE IF NOT EXISTS `campaigns` (
  `id`                         CHAR(36) NOT NULL,
  `name`                       VARCHAR(160) NOT NULL,
  `description`                TEXT NULL,
  `status`                     ENUM('DRAFT','ACTIVE','PAUSED','COMPLETED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',

  `targetCountries`            JSON NOT NULL,
  `targetCities`               JSON NOT NULL,
  `targetIndustries`           JSON NOT NULL,
  `targetCompanySizes`         JSON NOT NULL,
  `targetKeywords`             JSON NOT NULL,
  `targetJobTitles`            JSON NOT NULL,
  `preferredOffer`             ENUM('RAPIDCARE','PAPERGEN','RAPIDCHAT_AI','CUSTOM_WEBSITE','AI_SAAS','CUSTOM_ERP','ECOMMERCE','WHATSAPP_API') NULL,

  `discoverySources`           JSON NOT NULL,
  `maxLeads`                   INTEGER NOT NULL DEFAULT 100,
  `apolloFilters`              JSON NULL,
  `lastDiscoveryAt`            DATETIME(3) NULL,

  `outreachChannels`           JSON NOT NULL,
  `modeOverride`               ENUM('AUTOPILOT','APPROVAL') NULL,
  `maxSequenceSteps`           INTEGER NOT NULL DEFAULT 3,
  `followupDays`               JSON NOT NULL,
  `businessHourStart`          INTEGER NOT NULL DEFAULT 9,
  `businessHourEnd`            INTEGER NOT NULL DEFAULT 17,
  `allowWeekends`              BOOLEAN NOT NULL DEFAULT false,
  `dailySendLimit`             INTEGER NOT NULL DEFAULT 60,
  `whatsappTemplatePrefix`     VARCHAR(64) NULL,

  `metricsDiscovered`          INTEGER NOT NULL DEFAULT 0,
  `metricsDeduplicatedSkipped` INTEGER NOT NULL DEFAULT 0,
  `metricsDndSkipped`          INTEGER NOT NULL DEFAULT 0,
  `metricsResearched`          INTEGER NOT NULL DEFAULT 0,
  `metricsDrafted`             INTEGER NOT NULL DEFAULT 0,
  `metricsContacted`           INTEGER NOT NULL DEFAULT 0,
  `metricsReplied`             INTEGER NOT NULL DEFAULT 0,
  `metricsInterested`          INTEGER NOT NULL DEFAULT 0,
  `metricsBooked`              INTEGER NOT NULL DEFAULT 0,
  `metricsUnsubscribed`        INTEGER NOT NULL DEFAULT 0,

  `createdBy`                  VARCHAR(100) NOT NULL DEFAULT 'admin',
  `createdAt`                  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`                  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  INDEX `campaigns_status_createdAt_idx` (`status`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 2. leads
CREATE TABLE IF NOT EXISTS `leads` (
  `id`                              CHAR(36) NOT NULL,
  `campaignId`                      CHAR(36) NOT NULL,
  `source`                          ENUM('APOLLO','GOOGLE_PLACES','MANUAL') NOT NULL,

  `apolloId`                        VARCHAR(191) NULL,
  `apolloOrganizationId`            VARCHAR(191) NULL,
  `googlePlaceId`                   VARCHAR(191) NULL,
  `dedupeHash`                      VARCHAR(64) NOT NULL,

  `companyName`                     VARCHAR(240) NOT NULL,
  `website`                         VARCHAR(500) NULL,
  `normalizedDomain`                VARCHAR(191) NULL,
  `industry`                        VARCHAR(160) NULL,
  `companySize`                     VARCHAR(32) NULL,
  `employeeCount`                   INTEGER NULL,
  `description`                     TEXT NULL,
  `rating`                          DOUBLE NULL,
  `reviewCount`                     INTEGER NULL,

  `contactFirstName`                VARCHAR(120) NULL,
  `contactLastName`                 VARCHAR(120) NULL,
  `contactFullName`                 VARCHAR(200) NULL,
  `contactTitle`                    VARCHAR(160) NULL,
  `contactEmail`                    VARCHAR(191) NULL,
  `contactEmailVerified`            BOOLEAN NOT NULL DEFAULT false,
  `contactEmailStatus`              VARCHAR(64) NULL,
  `contactPhoneRaw`                 VARCHAR(64) NULL,
  `contactPhoneE164`                VARCHAR(32) NULL,
  `contactWhatsapp`                 VARCHAR(32) NULL,
  `contactLinkedinUrl`              VARCHAR(500) NULL,

  `country`                         VARCHAR(100) NULL,
  `countryCode`                     CHAR(2) NULL,
  `state`                           VARCHAR(100) NULL,
  `city`                            VARCHAR(120) NULL,
  `address`                         VARCHAR(500) NULL,
  `timezone`                        VARCHAR(64) NOT NULL DEFAULT 'UTC',
  `language`                        ENUM('en','ar','es','de','fr','hi','mr','pt') NOT NULL DEFAULT 'en',
  `culturalTone`                    VARCHAR(500) NULL,
  `localeConfidence`                DOUBLE NOT NULL DEFAULT 0.5,

  `researchScrapedAt`               DATETIME(3) NULL,
  `researchScraperUsed`             VARCHAR(16) NULL,
  `researchWebsiteTitle`            VARCHAR(300) NULL,
  `researchBusinessModel`           TEXT NULL,
  `researchTechStackHints`          JSON NOT NULL,
  `researchTechGaps`                JSON NOT NULL,
  `researchPainPoints`              JSON NOT NULL,
  `researchPersonalizationHooks`    JSON NOT NULL,
  `researchSummary`                 TEXT NULL,
  `researchMatchedOffer`            ENUM('RAPIDCARE','PAPERGEN','RAPIDCHAT_AI','CUSTOM_WEBSITE','AI_SAAS','CUSTOM_ERP','ECOMMERCE','WHATSAPP_API') NULL,
  `researchMatchConfidence`         DOUBLE NULL,
  `researchMatchReason`             TEXT NULL,
  `researchRawSnippet`              LONGTEXT NULL,

  `status`                          ENUM('NEW','RESEARCHED','DRAFT_READY','QUEUED','CONTACTED','REPLIED','QUALIFIED','BOOKED','NOT_INTERESTED','UNSUBSCRIBED','DND_SKIPPED','BOUNCED') NOT NULL DEFAULT 'NEW',
  `activeChannels`                  JSON NOT NULL,
  `sequenceStep`                    INTEGER NOT NULL DEFAULT 0,
  `nextFollowupAt`                  DATETIME(3) NULL,
  `lastContactedAt`                 DATETIME(3) NULL,
  `lastRepliedAt`                   DATETIME(3) NULL,
  `assignedInboxId`                 VARCHAR(64) NULL,

  `complianceRegime`                ENUM('GDPR','CAN_SPAM','DPDP_IN','UAE_PDPL','AU_PRIVACY','GENERAL') NOT NULL DEFAULT 'GENERAL',
  `complianceRequiresOptOutLine`    BOOLEAN NOT NULL DEFAULT true,
  `complianceRequiresAddressFooter` BOOLEAN NOT NULL DEFAULT true,
  `complianceGdprLegitInterest`     BOOLEAN NOT NULL DEFAULT false,
  `complianceWhatsappOptIn`         ENUM('UNKNOWN','IMPLIED','EXPLICIT','REVOKED') NOT NULL DEFAULT 'UNKNOWN',
  `complianceDndCheckedAt`          DATETIME(3) NULL,
  `complianceUnsubscribedAt`        DATETIME(3) NULL,
  `unsubscribeToken`                VARCHAR(64) NOT NULL,

  `rawEnrichment`                   JSON NULL,
  `notes`                           TEXT NULL,
  `createdAt`                       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`                       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  UNIQUE INDEX `leads_apolloId_key` (`apolloId`),
  UNIQUE INDEX `leads_googlePlaceId_key` (`googlePlaceId`),
  UNIQUE INDEX `leads_dedupeHash_key` (`dedupeHash`),
  UNIQUE INDEX `leads_contactEmail_key` (`contactEmail`),
  UNIQUE INDEX `leads_contactPhoneE164_key` (`contactPhoneE164`),
  UNIQUE INDEX `leads_unsubscribeToken_key` (`unsubscribeToken`),
  INDEX `leads_normalizedDomain_idx` (`normalizedDomain`),
  INDEX `leads_campaignId_status_createdAt_idx` (`campaignId`, `status`, `createdAt`),
  INDEX `leads_timezone_status_nextFollowupAt_idx` (`timezone`, `status`, `nextFollowupAt`),
  INDEX `leads_countryCode_researchMatchedOffer_idx` (`countryCode`, `researchMatchedOffer`),
  CONSTRAINT `leads_campaignId_fkey`
    FOREIGN KEY (`campaignId`) REFERENCES `campaigns` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 3. message_logs
CREATE TABLE IF NOT EXISTS `message_logs` (
  `id`                        CHAR(36) NOT NULL,
  `leadId`                    CHAR(36) NOT NULL,
  `campaignId`                CHAR(36) NOT NULL,
  `channel`                   ENUM('EMAIL','WHATSAPP') NOT NULL,
  `direction`                 ENUM('OUTBOUND','INBOUND') NOT NULL,
  `sequenceStep`              INTEGER NOT NULL DEFAULT 0,
  `language`                  ENUM('en','ar','es','de','fr','hi','mr','pt') NOT NULL DEFAULT 'en',

  `subject`                   VARCHAR(300) NULL,
  `bodyText`                  LONGTEXT NOT NULL,
  `bodyHtml`                  LONGTEXT NULL,
  `whatsappTemplateName`      VARCHAR(120) NULL,
  `whatsappTemplateParams`    JSON NOT NULL,

  `senderInboxId`             VARCHAR(64) NULL,
  `senderEmail`               VARCHAR(191) NULL,
  `senderDomain`              VARCHAR(191) NULL,
  `recipientAddress`          VARCHAR(191) NOT NULL,
  `provider`                  ENUM('SMTP','RESEND','META_WHATSAPP','INBOUND_WEBHOOK','SYSTEM') NOT NULL,
  `providerMessageId`         VARCHAR(191) NULL,
  `inReplyToMessageId`        VARCHAR(191) NULL,
  `bullJobId`                 VARCHAR(191) NULL,

  `status`                    ENUM('DRAFT','PENDING_APPROVAL','APPROVED','SCHEDULED','SENT','DELIVERED','READ','FAILED','CANCELLED','REJECTED') NOT NULL DEFAULT 'DRAFT',
  `approvalRequired`          BOOLEAN NOT NULL DEFAULT true,
  `approvedBy`                VARCHAR(120) NULL,
  `approvedAt`                DATETIME(3) NULL,
  `scheduledFor`              DATETIME(3) NULL,
  `sentAt`                    DATETIME(3) NULL,
  `deliveredAt`               DATETIME(3) NULL,
  `readAt`                    DATETIME(3) NULL,
  `failedAt`                  DATETIME(3) NULL,
  `errorMessage`              TEXT NULL,
  `retryCount`                INTEGER NOT NULL DEFAULT 0,

  `complianceRegime`          ENUM('GDPR','CAN_SPAM','DPDP_IN','UAE_PDPL','AU_PRIVACY','GENERAL') NOT NULL DEFAULT 'GENERAL',
  `complianceOptOutIncluded`  BOOLEAN NOT NULL DEFAULT false,
  `complianceAddressIncluded` BOOLEAN NOT NULL DEFAULT false,
  `complianceDndClear`        BOOLEAN NOT NULL DEFAULT false,
  `complianceInBusinessHours` BOOLEAN NOT NULL DEFAULT false,
  `complianceTimezone`        VARCHAR(64) NOT NULL DEFAULT 'UTC',

  `aiMetadata`                JSON NULL,
  `createdAt`                 DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`                 DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  INDEX `message_logs_senderInboxId_direction_status_sentAt_idx` (`senderInboxId`, `direction`, `status`, `sentAt`),
  INDEX `message_logs_status_createdAt_idx` (`status`, `createdAt`),
  INDEX `message_logs_leadId_createdAt_idx` (`leadId`, `createdAt`),
  INDEX `message_logs_leadId_channel_direction_sequenceStep_idx` (`leadId`, `channel`, `direction`, `sequenceStep`),
  INDEX `message_logs_providerMessageId_idx` (`providerMessageId`),
  INDEX `message_logs_bullJobId_idx` (`bullJobId`),
  CONSTRAINT `message_logs_leadId_fkey`
    FOREIGN KEY (`leadId`) REFERENCES `leads` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `message_logs_campaignId_fkey`
    FOREIGN KEY (`campaignId`) REFERENCES `campaigns` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 4. conversation_states
CREATE TABLE IF NOT EXISTS `conversation_states` (
  `id`                   CHAR(36) NOT NULL,
  `leadId`               CHAR(36) NOT NULL,
  `campaignId`           CHAR(36) NOT NULL,
  `activeChannel`        ENUM('EMAIL','WHATSAPP') NOT NULL DEFAULT 'EMAIL',
  `language`             ENUM('en','ar','es','de','fr','hi','mr','pt') NOT NULL DEFAULT 'en',

  `history`              JSON NOT NULL,
  `currentIntent`        ENUM('INTERESTED','ASKING_QUESTION','OBJECTION','BOOK_CALL','NOT_INTERESTED','UNSUBSCRIBE','OUT_OF_OFFICE','UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
  `intentHistory`        JSON NOT NULL,
  `qualificationScore`   INTEGER NOT NULL DEFAULT 0,
  `proposedOffer`        ENUM('RAPIDCARE','PAPERGEN','RAPIDCHAT_AI','CUSTOM_WEBSITE','AI_SAAS','CUSTOM_ERP','ECOMMERCE','WHATSAPP_API') NULL,
  `estimatedBudgetRange` VARCHAR(120) NULL,
  `estimatedTimeline`    VARCHAR(120) NULL,
  `objectionsRaised`     JSON NOT NULL,
  `questionsAnswered`    JSON NOT NULL,

  `bookingLinkSent`      BOOLEAN NOT NULL DEFAULT false,
  `bookingLinkSentAt`    DATETIME(3) NULL,
  `callBooked`           BOOLEAN NOT NULL DEFAULT false,
  `escalatedToOwner`     BOOLEAN NOT NULL DEFAULT false,
  `escalatedAt`          DATETIME(3) NULL,
  `escalationReason`     VARCHAR(160) NULL,

  `paused`               BOOLEAN NOT NULL DEFAULT false,
  `pausedReason`         VARCHAR(240) NULL,
  `humanTakeover`        BOOLEAN NOT NULL DEFAULT false,
  `aiReplyCount`         INTEGER NOT NULL DEFAULT 0,
  `maxAiReplies`         INTEGER NOT NULL DEFAULT 12,
  `summary`              TEXT NULL,
  `lastMessageAt`        DATETIME(3) NULL,

  `createdAt`            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  UNIQUE INDEX `conversation_states_leadId_key` (`leadId`),
  INDEX `conversation_states_currentIntent_paused_lastMessageAt_idx` (`currentIntent`, `paused`, `lastMessageAt`),
  INDEX `conversation_states_escalatedToOwner_updatedAt_idx` (`escalatedToOwner`, `updatedAt`),
  CONSTRAINT `conversation_states_leadId_fkey`
    FOREIGN KEY (`leadId`) REFERENCES `leads` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `conversation_states_campaignId_fkey`
    FOREIGN KEY (`campaignId`) REFERENCES `campaigns` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 5. dnd_list
CREATE TABLE IF NOT EXISTS `dnd_list` (
  `id`              CHAR(36) NOT NULL,
  `identifierType`  ENUM('EMAIL','PHONE','DOMAIN') NOT NULL,
  `identifierValue` VARCHAR(191) NOT NULL,
  `scope`           ENUM('GLOBAL','EMAIL','WHATSAPP') NOT NULL DEFAULT 'GLOBAL',
  `reason`          ENUM('UNSUBSCRIBE','NOT_INTERESTED','BOUNCE','COMPLAINT','MANUAL','GDPR_ERASURE') NOT NULL,
  `sourceChannel`   ENUM('EMAIL','WHATSAPP') NULL,
  `leadId`          CHAR(36) NULL,
  `campaignId`      CHAR(36) NULL,
  `originalMessage` TEXT NULL,
  `addedBy`         VARCHAR(100) NOT NULL DEFAULT 'SYSTEM',
  `createdAt`       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt`       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  UNIQUE INDEX `dnd_list_identifierType_identifierValue_key` (`identifierType`, `identifierValue`),
  INDEX `dnd_list_scope_idx` (`scope`),
  INDEX `dnd_list_reason_idx` (`reason`),
  CONSTRAINT `dnd_list_leadId_fkey`
    FOREIGN KEY (`leadId`) REFERENCES `leads` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `dnd_list_campaignId_fkey`
    FOREIGN KEY (`campaignId`) REFERENCES `campaigns` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
