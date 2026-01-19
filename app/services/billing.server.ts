/**
 * VIP Club Manager - App Billing Service
 * Handles Shopify App Billing API for platform fees (20% of MRR)
 */

import prisma from "../db.server";
import {
  CREATE_APP_SUBSCRIPTION,
  CREATE_APP_USAGE_RECORD,
} from "../graphql/mutations";
import { GET_CURRENT_APP_INSTALLATION } from "../graphql/queries";

const PLATFORM_FEE_PERCENT = parseFloat(process.env.PLATFORM_FEE_PERCENT || "20");
const USAGE_CAP_USD = 10000; // Maximum monthly platform fee cap

interface BillingResult {
  success: boolean;
  confirmationUrl?: string;
  subscriptionId?: string;
  error?: string;
}

/**
 * Ensure merchant has an active app subscription for platform fees
 */
export async function ensureAppBilling(
  admin: any,
  shop: string,
  returnUrl: string,
  isTest: boolean = false
): Promise<BillingResult> {
  try {
    // Check for existing active subscription
    const currentInstallation = await admin.graphql(GET_CURRENT_APP_INSTALLATION);
    const installationData = await currentInstallation.json();
    
    const activeSubscriptions = installationData.data?.currentAppInstallation?.activeSubscriptions || [];
    
    // Find our platform fee subscription
    const existingSubscription = activeSubscriptions.find(
      (sub: any) => sub.name === "VIP Club Manager Platform Fee"
    );

    if (existingSubscription && existingSubscription.status === "ACTIVE") {
      // Update shop record with subscription info
      const usageLineItem = existingSubscription.lineItems?.find(
        (item: any) => item.plan?.pricingDetails?.cappedAmount
      );

      await prisma.shop.update({
        where: { shopDomain: shop },
        data: {
          appSubscriptionId: existingSubscription.id,
          appSubscriptionStatus: existingSubscription.status,
          usageLineItemId: usageLineItem?.id,
        },
      });

      return {
        success: true,
        subscriptionId: existingSubscription.id,
      };
    }

    // Create new app subscription with usage-based pricing
    const response = await admin.graphql(CREATE_APP_SUBSCRIPTION, {
      variables: {
        name: "VIP Club Manager Platform Fee",
        returnUrl: returnUrl,
        test: isTest,
        trialDays: 0,
        lineItems: [
          {
            plan: {
              appRecurringPricingDetails: {
                interval: "EVERY_30_DAYS",
                price: {
                  amount: 0,
                  currencyCode: "USD",
                },
              },
            },
          },
          {
            plan: {
              appUsagePricingDetails: {
                cappedAmount: {
                  amount: USAGE_CAP_USD,
                  currencyCode: "USD",
                },
                terms: `${PLATFORM_FEE_PERCENT}% of VIP Club membership revenue, billed monthly. Maximum $${USAGE_CAP_USD}/month.`,
              },
            },
          },
        ],
      },
    });

    const result = await response.json();
    
    if (result.data?.appSubscriptionCreate?.userErrors?.length > 0) {
      const errors = result.data.appSubscriptionCreate.userErrors;
      console.error("[Billing] Subscription creation errors:", errors);
      return {
        success: false,
        error: errors.map((e: any) => e.message).join(", "),
      };
    }

    const subscription = result.data?.appSubscriptionCreate?.appSubscription;
    const confirmationUrl = result.data?.appSubscriptionCreate?.confirmationUrl;

    if (subscription) {
      // Find the usage line item ID
      const usageLineItem = subscription.lineItems?.find(
        (item: any) => item.plan?.pricingDetails?.cappedAmount
      );

      await prisma.shop.update({
        where: { shopDomain: shop },
        data: {
          appSubscriptionId: subscription.id,
          appSubscriptionStatus: subscription.status,
          usageLineItemId: usageLineItem?.id,
        },
      });
    }

    return {
      success: true,
      confirmationUrl,
      subscriptionId: subscription?.id,
    };
  } catch (error) {
    console.error("[Billing] Error ensuring app billing:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown billing error",
    };
  }
}

/**
 * Record usage charge for platform fee (20% of MRR)
 */
export async function recordUsageCharge(
  admin: any,
  shop: string,
  periodStart: Date,
  periodEnd: Date
): Promise<{ success: boolean; usageRecordId?: string; error?: string }> {
  try {
    const shopRecord = await prisma.shop.findUnique({
      where: { shopDomain: shop },
      include: {
        members: {
          where: { status: "ACTIVE" },
          include: { tier: true },
        },
      },
    });

    if (!shopRecord || !shopRecord.usageLineItemId) {
      return { success: false, error: "Shop or usage line item not found" };
    }

    // Calculate total MRR from active members
    let totalMRR = 0;
    for (const member of shopRecord.members) {
      totalMRR += member.tier.priceCents / 100;
    }

    // Calculate platform fee (20%)
    const platformFee = totalMRR * (PLATFORM_FEE_PERCENT / 100);

    if (platformFee <= 0) {
      console.log(`[Billing] No usage to record for ${shop} (MRR: $${totalMRR})`);
      return { success: true };
    }

    // Create idempotency key for this billing period
    const idempotencyKey = `${shop}-${periodStart.toISOString()}-${periodEnd.toISOString()}`;

    // Check if we already recorded this period
    const existingRecord = await prisma.billingRecord.findUnique({
      where: {
        shopId_periodStart_periodEnd: {
          shopId: shopRecord.id,
          periodStart,
          periodEnd,
        },
      },
    });

    if (existingRecord?.usageRecordId) {
      console.log(`[Billing] Usage already recorded for ${shop} period`);
      return { success: true, usageRecordId: existingRecord.usageRecordId };
    }

    // Record usage with Shopify
    const response = await admin.graphql(CREATE_APP_USAGE_RECORD, {
      variables: {
        subscriptionLineItemId: shopRecord.usageLineItemId,
        price: {
          amount: platformFee.toFixed(2),
          currencyCode: "USD",
        },
        description: `VIP Club platform fee (${PLATFORM_FEE_PERCENT}% of $${totalMRR.toFixed(2)} MRR) for ${periodStart.toLocaleDateString()} - ${periodEnd.toLocaleDateString()}`,
        idempotencyKey,
      },
    });

    const result = await response.json();

    if (result.data?.appUsageRecordCreate?.userErrors?.length > 0) {
      const errors = result.data.appUsageRecordCreate.userErrors;
      console.error("[Billing] Usage record errors:", errors);
      return {
        success: false,
        error: errors.map((e: any) => e.message).join(", "),
      };
    }

    const usageRecord = result.data?.appUsageRecordCreate?.appUsageRecord;

    // Store billing record in our database
    await prisma.billingRecord.upsert({
      where: {
        shopId_periodStart_periodEnd: {
          shopId: shopRecord.id,
          periodStart,
          periodEnd,
        },
      },
      update: {
        totalMRR: Math.round(totalMRR * 100),
        platformFee: Math.round(platformFee * 100),
        usageRecordId: usageRecord?.id,
        usageRecordStatus: "RECORDED",
        activeMembersCount: shopRecord.members.length,
      },
      create: {
        shopId: shopRecord.id,
        periodStart,
        periodEnd,
        totalMRR: Math.round(totalMRR * 100),
        platformFee: Math.round(platformFee * 100),
        usageRecordId: usageRecord?.id,
        usageRecordStatus: "RECORDED",
        activeMembersCount: shopRecord.members.length,
      },
    });

    console.log(
      `[Billing] Recorded usage for ${shop}: $${platformFee.toFixed(2)} (${PLATFORM_FEE_PERCENT}% of $${totalMRR.toFixed(2)} MRR)`
    );

    return {
      success: true,
      usageRecordId: usageRecord?.id,
    };
  } catch (error) {
    console.error("[Billing] Error recording usage:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Get billing summary for a shop
 */
export async function getBillingSummary(shop: string) {
  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
    include: {
      billingRecords: {
        orderBy: { periodStart: "desc" },
        take: 12,
      },
      members: {
        where: { status: "ACTIVE" },
        include: { tier: true },
      },
    },
  });

  if (!shopRecord) {
    return null;
  }

  // Calculate current MRR
  let currentMRR = 0;
  for (const member of shopRecord.members) {
    currentMRR += member.tier.priceCents / 100;
  }

  const currentPlatformFee = currentMRR * (PLATFORM_FEE_PERCENT / 100);

  return {
    currentMRR,
    currentPlatformFee,
    platformFeePercent: PLATFORM_FEE_PERCENT,
    activeMembersCount: shopRecord.members.length,
    appSubscriptionStatus: shopRecord.appSubscriptionStatus,
    billingHistory: shopRecord.billingRecords.map((record) => ({
      periodStart: record.periodStart,
      periodEnd: record.periodEnd,
      totalMRR: record.totalMRR / 100,
      platformFee: record.platformFee / 100,
      activeMembersCount: record.activeMembersCount,
    })),
  };
}
