export type OperatingMode = "AUTOPILOT" | "APPROVAL";

export type ChannelType = "EMAIL" | "WHATSAPP";

export type DiscoverySource = "APOLLO" | "GOOGLE_PLACES" | "MANUAL";

export type ComplianceRegime =
  | "GDPR"
  | "CAN_SPAM"
  | "DPDP_IN"
  | "UAE_PDPL"
  | "AU_PRIVACY"
  | "GENERAL";

export type SupportedLanguage =
  | "en"
  | "ar"
  | "es"
  | "de"
  | "fr"
  | "hi"
  | "mr"
  | "pt";

export type OfferKey =
  | "RAPIDCARE"
  | "PAPERGEN"
  | "RAPIDCHAT_AI"
  | "CUSTOM_WEBSITE"
  | "AI_SAAS"
  | "CUSTOM_ERP"
  | "ECOMMERCE"
  | "WHATSAPP_API";

export type LeadStatus =
  | "NEW"
  | "RESEARCHED"
  | "DRAFT_READY"
  | "QUEUED"
  | "CONTACTED"
  | "REPLIED"
  | "QUALIFIED"
  | "BOOKED"
  | "NOT_INTERESTED"
  | "UNSUBSCRIBED"
  | "DND_SKIPPED"
  | "BOUNCED";

export type CampaignStatus = "DRAFT" | "ACTIVE" | "PAUSED" | "COMPLETED" | "ARCHIVED";

export type MessageDirection = "OUTBOUND" | "INBOUND";

export type MessageStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "SCHEDULED"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED"
  | "CANCELLED"
  | "REJECTED";

export type IntentType =
  | "INTERESTED"
  | "ASKING_QUESTION"
  | "OBJECTION"
  | "BOOK_CALL"
  | "NOT_INTERESTED"
  | "UNSUBSCRIBE"
  | "OUT_OF_OFFICE"
  | "UNKNOWN";

export type DndReason =
  | "UNSUBSCRIBE"
  | "NOT_INTERESTED"
  | "BOUNCE"
  | "COMPLAINT"
  | "MANUAL"
  | "GDPR_ERASURE";

export type DndScope = "GLOBAL" | "EMAIL" | "WHATSAPP";

export interface RapidTechOffering {
  key: OfferKey;
  name: string;
  category: "PRODUCT" | "SERVICE";
  summary: string;
  idealFor: string[];
  typicalStartingRangeUSD: string;
  typicalTimeline: string;
}

export const RAPIDTECH_OFFERINGS: Record<OfferKey, RapidTechOffering> = {
  RAPIDCARE: {
    key: "RAPIDCARE",
    name: "RapidCare (Hospital Management System)",
    category: "PRODUCT",
    summary:
      "End-to-end HMS covering OPD/IPD, EMR, billing, pharmacy, lab workflows, doctor scheduling, and automated WhatsApp appointment reminders.",
    idealFor: ["hospital", "clinic", "healthcare", "medical", "dental", "diagnostic"],
    typicalStartingRangeUSD: "$3,500 – $12,000",
    typicalTimeline: "2–4 weeks deployment & customization",
  },
  PAPERGEN: {
    key: "PAPERGEN",
    name: "PaperGen (AI Question Paper Generator)",
    category: "PRODUCT",
    summary:
      "AI-powered assessment engine generating curriculum-aligned question papers, answer keys, difficulty balancing, and branded PDFs in minutes.",
    idealFor: ["coaching", "education", "institute", "school", "academy", "edtech", "tutor"],
    typicalStartingRangeUSD: "$1,500 – $6,000",
    typicalTimeline: "1–3 weeks onboarding & branding",
  },
  RAPIDCHAT_AI: {
    key: "RAPIDCHAT_AI",
    name: "RapidChat AI",
    category: "PRODUCT",
    summary:
      "Autonomous 24/7 AI sales & customer support agent embedded across web and WhatsApp with RAG knowledge base and CRM handoff.",
    idealFor: ["saas", "startup", "support", "agency", "real estate", "travel"],
    typicalStartingRangeUSD: "$2,000 – $7,500",
    typicalTimeline: "2–4 weeks",
  },
  CUSTOM_WEBSITE: {
    key: "CUSTOM_WEBSITE",
    name: "Custom High-Converting Business Website",
    category: "SERVICE",
    summary:
      "Modern Next.js/TypeScript websites engineered for speed, SEO, localization, and lead capture.",
    idealFor: ["smb", "consulting", "manufacturing", "services", "legal", "architecture"],
    typicalStartingRangeUSD: "$1,500 – $5,000",
    typicalTimeline: "2–4 weeks",
  },
  AI_SAAS: {
    key: "AI_SAAS",
    name: "Custom AI SaaS Product Engineering",
    category: "SERVICE",
    summary:
      "Full-stack MVP-to-scale AI SaaS platforms delivered in bi-weekly sprints with 100% IP ownership and dedicated SLA support.",
    idealFor: ["startup", "founder", "fintech", "saas", "ai", "technology"],
    typicalStartingRangeUSD: "$8,000 – $35,000+",
    typicalTimeline: "6–12 weeks (bi-weekly sprints)",
  },
  CUSTOM_ERP: {
    key: "CUSTOM_ERP",
    name: "Custom ERP & Operations System",
    category: "SERVICE",
    summary:
      "Tailored inventory, procurement, billing, HR, GST/VAT compliance, and multi-branch analytics replacing fragile spreadsheets.",
    idealFor: ["manufacturing", "logistics", "wholesale", "distributor", "retail", "construction"],
    typicalStartingRangeUSD: "$6,000 – $25,000",
    typicalTimeline: "4–10 weeks (bi-weekly sprints)",
  },
  ECOMMERCE: {
    key: "ECOMMERCE",
    name: "Custom E-Commerce Platform",
    category: "SERVICE",
    summary:
      "Fast headless storefronts with multi-currency checkout, inventory sync, WhatsApp order notifications, and conversion analytics.",
    idealFor: ["ecommerce", "retail", "d2c", "apparel", "jewelry", "consumer"],
    typicalStartingRangeUSD: "$3,000 – $12,000",
    typicalTimeline: "3–6 weeks",
  },
  WHATSAPP_API: {
    key: "WHATSAPP_API",
    name: "WhatsApp Business API Integration",
    category: "SERVICE",
    summary:
      "Official Meta Cloud API automation for lead qualification, broadcasts, reminders, CRM sync, and AI-assisted closing.",
    idealFor: ["clinic", "retail", "real estate", "coaching", "automobile", "hospitality"],
    typicalStartingRangeUSD: "$1,200 – $4,500",
    typicalTimeline: "1–3 weeks",
  },
};
