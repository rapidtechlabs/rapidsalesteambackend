import { DndIdentifierType, type Lead } from "@prisma/client";
import { prisma } from "../../config/database";
import { logger } from "../../config/logger";
import { cancelPendingOutreachForLead } from "../../queues/outreach.queue";
import type { ChannelType, DndReason } from "../../types/domain";
import { isCorporateDomain } from "../../utils/normalize";

export async function suppressLeadGlobally(params: {
  lead: Lead;
  reason: DndReason;
  sourceChannel?: ChannelType;
  originalMessage?: string;
  addedBy: string;
}): Promise<void> {
  const { lead, reason, sourceChannel, originalMessage, addedBy } = params;

  const dndRecords: Array<{
    identifierType: DndIdentifierType;
    identifierValue: string;
  }> = [];

  if (lead.contactEmail) {
    dndRecords.push({
      identifierType: DndIdentifierType.EMAIL,
      identifierValue: lead.contactEmail.toLowerCase(),
    });
  }
  if (lead.contactPhoneE164) {
    dndRecords.push({
      identifierType: DndIdentifierType.PHONE,
      identifierValue: lead.contactPhoneE164,
    });
  }
  if (lead.normalizedDomain && isCorporateDomain(lead.normalizedDomain)) {
    dndRecords.push({
      identifierType: DndIdentifierType.DOMAIN,
      identifierValue: lead.normalizedDomain.toLowerCase(),
    });
  }

  for (const record of dndRecords) {
    await prisma.dndList.upsert({
      where: {
        identifierType_identifierValue: {
          identifierType: record.identifierType,
          identifierValue: record.identifierValue,
        },
      },
      create: {
        identifierType: record.identifierType,
        identifierValue: record.identifierValue,
        scope: "GLOBAL",
        reason,
        sourceChannel: sourceChannel ?? null,
        leadId: lead.id,
        campaignId: lead.campaignId,
        originalMessage: originalMessage?.slice(0, 1500) ?? null,
        addedBy,
      },
      update: {
        scope: "GLOBAL",
        reason,
        sourceChannel: sourceChannel ?? null,
        leadId: lead.id,
        campaignId: lead.campaignId,
        originalMessage: originalMessage?.slice(0, 1500) ?? null,
        addedBy,
      },
    });
  }

  await cancelPendingOutreachForLead(lead.id);

  const prevStatus = lead.status;
  await prisma.lead.update({
    where: { id: lead.id },
    data: {
      status: reason === "NOT_INTERESTED" ? "NOT_INTERESTED" : "UNSUBSCRIBED",
      complianceUnsubscribedAt: new Date(),
      complianceWhatsappOptIn: "REVOKED",
    },
  });

  await prisma.conversationState.updateMany({
    where: { leadId: lead.id },
    data: {
      paused: true,
      pausedReason: reason,
      currentIntent:
        reason === "NOT_INTERESTED" ? "NOT_INTERESTED" : "UNSUBSCRIBE",
    },
  });

  if (prevStatus !== "UNSUBSCRIBED" && prevStatus !== "NOT_INTERESTED") {
    await prisma.campaign.update({
      where: { id: lead.campaignId },
      data: { metricsUnsubscribed: { increment: 1 } },
    });
  }

  logger.info(
    {
      leadId: lead.id,
      reason,
      addedBy,
      identifiersSuppressed: dndRecords.length,
    },
    "Lead globally suppressed and all outreach halted"
  );
}

export async function unsubscribeLeadByToken(token: string): Promise<{
  found: boolean;
  companyName?: string;
}> {
  if (!token || token.length < 8) return { found: false };

  const lead = await prisma.lead.findUnique({
    where: { unsubscribeToken: token },
  });
  if (!lead) return { found: false };

  await suppressLeadGlobally({
    lead,
    reason: "UNSUBSCRIBE",
    sourceChannel: "EMAIL",
    addedBy: "UNSUBSCRIBE_LINK",
  });

  return { found: true, companyName: lead.companyName };
}
