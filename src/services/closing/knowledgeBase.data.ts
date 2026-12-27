export interface KnowledgeDocument {
  id: string;
  title: string;
  category: "PRICING" | "FAQ" | "SLA" | "CASE_STUDY" | "OBJECTION" | "OFFER";
  tags: string[];
  content: string;
}

export const RAPIDTECH_KNOWLEDGE_BASE: KnowledgeDocument[] = [
  {
    id: "company-core-vp",
    title: "RapidTech Labs Core Value Proposition",
    category: "OFFER",
    tags: ["company", "rapidtech", "sprints", "ip", "sla", "process"],
    content:
      "RapidTech Labs (rapidtechlabs.in) builds custom software, AI SaaS products, custom ERP systems, e-commerce platforms, and WhatsApp Business API integrations for global B2B clients across India, US, UK, UAE, Europe, and Australia. Every engagement runs on transparent bi-weekly sprints with live demos every 2 weeks, guarantees 100% client IP & source code ownership upon payment, and includes dedicated SLA support.",
  },
  {
    id: "pricing-rapidcare",
    title: "RapidCare (Hospital Management System) Pricing & Scope",
    category: "PRICING",
    tags: ["rapidcare", "hms", "hospital", "clinic", "dental", "pricing", "cost"],
    content:
      "RapidCare (HMS) typically starts between $3,500 and $12,000 (or equivalent INR/AED/GBP/EUR) depending on beds, branches, and custom integrations. Covers OPD/IPD, EMR, doctor scheduling, pharmacy, lab workflows, billing/GST/insurance exports, and automated WhatsApp appointment reminders. Typical deployment and customization takes 2–4 weeks with bi-weekly demos and dedicated SLA support.",
  },
  {
    id: "pricing-papergen",
    title: "PaperGen (AI Question Paper Generator) Pricing & Scope",
    category: "PRICING",
    tags: ["papergen", "coaching", "education", "institute", "school", "pricing", "cost"],
    content:
      "PaperGen for coaching institutes, academies, and educators typically ranges from $1,500 to $6,000 for white-labeled deployment and customization (plus optional usage-based AI API billing passed directly at cost). Generates curriculum-aligned question papers, answer keys, difficulty balancing, and branded PDFs in minutes. Onboarding typically takes 1–3 weeks.",
  },
  {
    id: "pricing-rapidchat",
    title: "RapidChat AI Pricing & Scope",
    category: "PRICING",
    tags: ["rapidchat", "chatbot", "ai agent", "whatsapp", "support", "pricing"],
    content:
      "RapidChat AI starts around $2,000 to $7,500 depending on channels (web, WhatsApp Cloud API, Instagram), RAG knowledge base ingestion, and CRM handoff integrations. Runs 24/7 for lead qualification, support, and appointment booking. Delivery typically takes 2–4 weeks.",
  },
  {
    id: "pricing-services",
    title: "Custom Services Pricing Ranges (Websites, AI SaaS, ERP, E-Commerce, WA API)",
    category: "PRICING",
    tags: ["website", "saas", "erp", "ecommerce", "whatsapp api", "pricing", "budget", "cost"],
    content:
      "Indicative starting ranges (final quote follows a 20-minute scoping call): Custom Business Website (Next.js/TypeScript): $1,500–$5,000 (2–4 weeks). WhatsApp Business API Integration: $1,200–$4,500 (1–3 weeks). Custom E-Commerce Platform: $3,000–$12,000 (3–6 weeks). Custom ERP & Operations System: $6,000–$25,000 (4–10 weeks). Custom AI SaaS Product (MVP to scale): $8,000–$35,000+ (6–12 weeks). All delivered in bi-weekly sprints with 100% IP ownership.",
  },
  {
    id: "faq-ip-ownership",
    title: "FAQ: IP Ownership, Source Code & NDA",
    category: "FAQ",
    tags: ["ip", "ownership", "source code", "nda", "github", "contract"],
    content:
      "Clients receive 100% Intellectual Property (IP) ownership and full GitHub/repository source code access, Dockerfiles, and deployment documentation. We happily sign mutual NDAs before any discovery or technical architecture call. There is zero vendor lock-in.",
  },
  {
    id: "faq-sla-support",
    title: "SLA & Post-Launch Support",
    category: "SLA",
    tags: ["sla", "support", "maintenance", "uptime", "bugs", "timezone"],
    content:
      "Every launch includes a complimentary 30-day warranty window for bug fixes, followed by optional dedicated SLA retainers covering proactive monitoring, security patches, uptime response targets (critical P1 response under 2 hours for SLA tier clients), and ongoing feature sprints. Overlap hours are scheduled across IST, GST, GMT/CET, and EST/AEST.",
  },
  {
    id: "faq-payment-milestones",
    title: "FAQ: Payment Structure & Bi-Weekly Milestones",
    category: "FAQ",
    tags: ["payment", "milestones", "invoice", "currency", "usd", "inr", "aed", "gbp"],
    content:
      "We bill against bi-weekly sprint milestones rather than demanding 100% upfront. Clients see working, testable software in a staging environment at the end of every 2-week sprint. We accept international wire/SWIFT, Stripe, Wise, and Indian GST invoicing (INR/USD/GBP/EUR/AED/AUD).",
  },
  {
    id: "faq-security-compliance",
    title: "FAQ: Data Privacy, Security & GDPR",
    category: "FAQ",
    tags: ["security", "gdpr", "privacy", "cloud", "aws", "encryption", "hipaa"],
    content:
      "Solutions are deployed inside the client's own cloud account (AWS, GCP, Azure, or EU/UAE/India region VPS) for full data residency control. We follow OWASP best practices, TLS encryption in transit, role-based access control (RBAC), audit logging, and GDPR-ready consent/deletion workflows.",
  },
  {
    id: "case-study-clinic",
    title: "Case Study: Multi-Branch Clinic Rollout (RapidCare)",
    category: "CASE_STUDY",
    tags: ["case study", "clinic", "hospital", "rapidcare", "whatsapp", "roi"],
    content:
      "A multi-specialty clinic group replaced manual registers and disconnected billing sheets with RapidCare + automated WhatsApp appointment reminders. Within 4 weeks of rollout, front-desk booking time dropped by ~60% and missed appointments fell significantly thanks to localized reminder confirmations.",
  },
  {
    id: "case-study-coaching",
    title: "Case Study: Coaching Institute Assessment Automation (PaperGen)",
    category: "CASE_STUDY",
    tags: ["case study", "coaching", "papergen", "exam", "pdf", "teachers"],
    content:
      "A regional coaching institute using PaperGen cut weekly mock-test paper preparation from several hours of manual Word formatting down to under 10 minutes per paper—including branded headers, balanced difficulty levels, and instant answer keys.",
  },
  {
    id: "case-study-erp",
    title: "Case Study: Wholesale Distributor Custom ERP + WhatsApp API",
    category: "CASE_STUDY",
    tags: ["case study", "erp", "wholesale", "inventory", "billing", "whatsapp"],
    content:
      "A growing B2B distributor replaced spreadsheet inventory tracking with a custom web ERP integrated with WhatsApp order notifications and invoice alerts—delivered across 4 bi-weekly sprints with zero operational downtime during migration.",
  },
  {
    id: "objection-budget",
    title: "Objection Playbook: Budget / Too Expensive",
    category: "OBJECTION",
    tags: ["objection", "price", "expensive", "budget", "cost", "discount"],
    content:
      "If a prospect raises budget concerns, never discount aggressively in email. Instead acknowledge the constraint, emphasize phased MVP delivery via bi-weekly sprints (launch core ROI module first, defer nice-to-haves), clarify 100% IP ownership avoids recurring per-seat SaaS lock-in, and offer a quick 15-minute call to right-size the Phase 1 scope.",
  },
  {
    id: "objection-vendor",
    title: "Objection Playbook: Already Have a Vendor / Agency",
    category: "OBJECTION",
    tags: ["objection", "vendor", "agency", "inhouse", "already have"],
    content:
      "Respect their existing team. Position RapidTech Labs as a specialized accelerator for specific bottlenecks (e.g., AI automation, WhatsApp API flows, RapidCare/PaperGen ready modules) rather than a full rip-and-replace. Offer to keep in touch or share a short case study.",
  },
  {
    id: "objection-send-info",
    title: "Objection Playbook: Just Send Me Info / Proposal",
    category: "OBJECTION",
    tags: ["objection", "info", "proposal", "deck", "details", "quote"],
    content:
      "Provide a crisp 2–3 bullet summary of the matched product/service, typical investment range, and 2-week sprint model. Ask one concise scoping question (e.g., branches/users/must-have workflow) and include the Cal.com booking link softly so we can tailor an accurate estimate.",
  },
];
