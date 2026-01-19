/**
 * VIP Club Manager - Subscription Service
 * Handles subscription contract creation and management
 */

import prisma from "../db.server";
import {
  CREATE_SUBSCRIPTION_CONTRACT,
  SUBSCRIPTION_DRAFT_COMMIT,
  ADD_CUSTOMER_TAGS,
} from "../graphql/mutations";
import { GET_CUSTOMER } from "../graphql/queries";

interface CreateSubscriptionParams {
  shopDomain: string;
  customerId: string;
  tierId: string;
  paymentMethodId?: string;
}

interface SubscriptionResult {
  success: boolean;
  contractId?: string;
  error?: string;
}

/**
 * Create a subscription contract for a customer
 */
export async function createSubscriptionContract(
  admin: any,
  params: CreateSubscriptionParams
): Promise<SubscriptionResult> {
  const { shopDomain, customerId, tierId, paymentMethodId } = params;

  try {
    // Get shop and tier info
    const shopRecord = await prisma.shop.findUnique({
      where: { shopDomain },
      include: {
        tiers: {
          where: { id: tierId },
        },
      },
    });

    if (!shopRecord || shopRecord.tiers.length === 0) {
      return { success: false, error: "Shop or tier not found" };
    }

    const tier = shopRecord.tiers[0];

    if (!tier.sellingPlanId || !tier.variantId) {
      return { 
        success: false, 
        error: "Tier not synced to Shopify. Please sync tiers first." 
      };
    }

    // Check if club is paused
    if (shopRecord.chargebackPaused || !shopRecord.clubEnabled) {
      return { 
        success: false, 
        error: "VIP Club is currently not accepting new members" 
      };
    }

    // Check if customer already has an active subscription
    const existingMember = await prisma.member.findUnique({
      where: {
        shopId_customerId: {
          shopId: shopRecord.id,
          customerId,
        },
      },
    });

    if (existingMember && existingMember.status === "ACTIVE") {
      return { 
        success: false, 
        error: "Customer already has an active membership" 
      };
    }

    // Create subscription contract draft
    const draftResponse = await admin.graphql(CREATE_SUBSCRIPTION_CONTRACT, {
      variables: {
        input: {
          customerId,
          currencyCode: tier.currency,
          contract: {
            status: "ACTIVE",
            paymentMethodId,
          },
          lines: [
            {
              productVariantId: tier.variantId,
              quantity: 1,
              sellingPlanId: tier.sellingPlanId,
              currentPrice: (tier.priceCents / 100).toFixed(2),
            },
          ],
          billingPolicy: {
            interval: tier.billingInterval === "YEAR" ? "YEAR" : "MONTH",
            intervalCount: tier.intervalCount,
            minCycles: 1,
            maxCycles: null,
          },
          deliveryPolicy: {
            interval: tier.billingInterval === "YEAR" ? "YEAR" : "MONTH",
            intervalCount: tier.intervalCount,
          },
        },
      },
    });

    const draftResult = await draftResponse.json();

    if (draftResult.data?.subscriptionContractCreate?.userErrors?.length > 0) {
      const errors = draftResult.data.subscriptionContractCreate.userErrors;
      console.error("[Subscription] Draft creation errors:", errors);
      return {
        success: false,
        error: errors.map((e: any) => e.message).join(", "),
      };
    }

    const draftId = draftResult.data?.subscriptionContractCreate?.draft?.id;

    if (!draftId) {
      return { success: false, error: "Failed to create subscription draft" };
    }

    // Commit the draft to create the actual contract
    const commitResponse = await admin.graphql(SUBSCRIPTION_DRAFT_COMMIT, {
      variables: { draftId },
    });

    const commitResult = await commitResponse.json();

    if (commitResult.data?.subscriptionDraftCommit?.userErrors?.length > 0) {
      const errors = commitResult.data.subscriptionDraftCommit.userErrors;
      console.error("[Subscription] Commit errors:", errors);
      return {
        success: false,
        error: errors.map((e: any) => e.message).join(", "),
      };
    }

    const contract = commitResult.data?.subscriptionDraftCommit?.contract;

    if (!contract) {
      return { success: false, error: "Failed to commit subscription" };
    }

    // Create or update member record
    await prisma.member.upsert({
      where: {
        shopId_customerId: {
          shopId: shopRecord.id,
          customerId,
        },
      },
      update: {
        tierId: tier.id,
        subscriptionContractId: contract.id,
        status: "ACTIVE",
        startedAt: new Date(),
        nextBillingDate: contract.nextBillingDate ? new Date(contract.nextBillingDate) : null,
        customerEmail: contract.customer?.email,
      },
      create: {
        shopId: shopRecord.id,
        tierId: tier.id,
        customerId,
        subscriptionContractId: contract.id,
        status: "ACTIVE",
        startedAt: new Date(),
        nextBillingDate: contract.nextBillingDate ? new Date(contract.nextBillingDate) : null,
        customerEmail: contract.customer?.email,
      },
    });

    // Add customer tags
    const tagsToAdd = ["vip_member", tier.customerTag];
    
    try {
      await admin.graphql(ADD_CUSTOMER_TAGS, {
        variables: {
          id: customerId,
          tags: tagsToAdd,
        },
      });
    } catch (tagError) {
      console.error("[Subscription] Failed to add tags:", tagError);
      // Don't fail the subscription for tag errors
    }

    console.log(`[Subscription] Created contract ${contract.id} for customer ${customerId}`);

    return {
      success: true,
      contractId: contract.id,
    };
  } catch (error) {
    console.error("[Subscription] Error creating subscription:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Get featured tier for a shop (for checkout/post-purchase display)
 */
export async function getFeaturedTier(shopDomain: string) {
  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain },
    include: {
      tiers: {
        where: { isActive: true },
        orderBy: [
          { isFeatured: "desc" },
          { position: "asc" },
        ],
        take: 1,
      },
    },
  });

  if (!shopRecord || shopRecord.tiers.length === 0) {
    return null;
  }

  const tier = shopRecord.tiers[0];

  return {
    id: tier.id,
    name: tier.name,
    price: tier.priceCents / 100,
    currency: tier.currency,
    discountPercent: tier.discountPercent,
    freeShippingMin: tier.freeShippingMin ? tier.freeShippingMin / 100 : null,
    earlyAccess: tier.earlyAccess,
    exclusiveMerch: tier.exclusiveMerch,
    sellingPlanId: tier.sellingPlanId,
    variantId: tier.variantId,
  };
}

/**
 * Cancel a subscription
 */
export async function cancelSubscription(
  admin: any,
  shopDomain: string,
  memberId: string
): Promise<SubscriptionResult> {
  try {
    const member = await prisma.member.findUnique({
      where: { id: memberId },
      include: { shop: true },
    });

    if (!member || member.shop.shopDomain !== shopDomain) {
      return { success: false, error: "Member not found" };
    }

    // Update Shopify subscription contract status
    // Note: Full cancellation requires subscriptionContractUpdate mutation
    // For now, we'll just update our local record

    await prisma.member.update({
      where: { id: memberId },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
    });

    return { success: true };
  } catch (error) {
    console.error("[Subscription] Error cancelling:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}
