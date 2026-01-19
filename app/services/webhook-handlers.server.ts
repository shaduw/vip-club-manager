/**
 * VIP Club Manager - Webhook Handlers
 * Business logic for processing Shopify webhooks
 */

import type { Shop } from "@prisma/client";
import prisma from "../db.server";
import { ADD_CUSTOMER_TAGS, REMOVE_CUSTOMER_TAGS } from "../graphql/mutations";

// ============================================================================
// APP UNINSTALLED
// ============================================================================

export async function handleAppUninstalled(shop: string, payload: any) {
  console.log(`[Webhook] App uninstalled from ${shop}`);

  // Mark shop as inactive
  await prisma.shop.update({
    where: { shopDomain: shop },
    data: {
      isActive: false,
      uninstalledAt: new Date(),
      accessToken: null,
    },
  });

  // Clean up sessions
  await prisma.session.deleteMany({
    where: { shop },
  });

  console.log(`[Webhook] Cleaned up data for ${shop}`);
}

// ============================================================================
// SUBSCRIPTION CONTRACT CREATED
// ============================================================================

export async function handleSubscriptionCreated(
  shop: string,
  payload: any,
  admin: any,
  shopRecord: Shop
) {
  console.log(`[Webhook] Subscription contract created for ${shop}`);

  const contract = payload;
  const customerId = contract.customer?.admin_graphql_api_id || contract.customer?.id;
  const customerEmail = contract.customer?.email;

  if (!customerId) {
    console.error("[Webhook] No customer ID in subscription contract");
    return;
  }

  // Find the tier based on selling plan or price
  const contractPrice = parseFloat(contract.lines?.[0]?.current_price || "0") * 100;
  const tier = await prisma.clubTier.findFirst({
    where: {
      shopId: shopRecord.id,
      isActive: true,
      priceCents: { gte: contractPrice - 100, lte: contractPrice + 100 },
    },
  });

  if (!tier) {
    console.log(`[Webhook] No matching tier found for price ${contractPrice}`);
    return;
  }

  // Create or update member record
  const member = await prisma.member.upsert({
    where: {
      shopId_customerId: {
        shopId: shopRecord.id,
        customerId: customerId,
      },
    },
    update: {
      tierId: tier.id,
      subscriptionContractId: contract.admin_graphql_api_id || `gid://shopify/SubscriptionContract/${contract.id}`,
      status: mapContractStatus(contract.status),
      nextBillingDate: contract.next_billing_date ? new Date(contract.next_billing_date) : null,
    },
    create: {
      shopId: shopRecord.id,
      tierId: tier.id,
      customerId: customerId,
      customerEmail: customerEmail,
      subscriptionContractId: contract.admin_graphql_api_id || `gid://shopify/SubscriptionContract/${contract.id}`,
      status: mapContractStatus(contract.status),
      startedAt: new Date(),
      nextBillingDate: contract.next_billing_date ? new Date(contract.next_billing_date) : null,
    },
  });

  // Add customer tags
  const tagsToAdd = ["vip_member", tier.customerTag];
  
  try {
    const response = await admin.graphql(ADD_CUSTOMER_TAGS, {
      variables: {
        id: customerId,
        tags: tagsToAdd,
      },
    });

    const result = await response.json();
    if (result.data?.tagsAdd?.userErrors?.length > 0) {
      console.error("[Webhook] Error adding tags:", result.data.tagsAdd.userErrors);
    } else {
      // Update member with applied tags
      await prisma.member.update({
        where: { id: member.id },
        data: { tagsApplied: tagsToAdd },
      });
      console.log(`[Webhook] Added tags to customer: ${tagsToAdd.join(", ")}`);
    }
  } catch (error) {
    console.error("[Webhook] Failed to add customer tags:", error);
  }
}

// ============================================================================
// SUBSCRIPTION CONTRACT UPDATED
// ============================================================================

export async function handleSubscriptionUpdated(
  shop: string,
  payload: any,
  admin: any,
  shopRecord: Shop
) {
  console.log(`[Webhook] Subscription contract updated for ${shop}`);

  const contract = payload;
  const customerId = contract.customer?.admin_graphql_api_id || contract.customer?.id;
  const contractId = contract.admin_graphql_api_id || `gid://shopify/SubscriptionContract/${contract.id}`;

  if (!customerId) {
    console.error("[Webhook] No customer ID in subscription update");
    return;
  }

  // Find existing member
  const member = await prisma.member.findFirst({
    where: {
      shopId: shopRecord.id,
      subscriptionContractId: contractId,
    },
    include: { tier: true },
  });

  if (!member) {
    console.log(`[Webhook] No member found for contract ${contractId}`);
    return;
  }

  const newStatus = mapContractStatus(contract.status);
  const previousStatus = member.status;

  // Update member record
  await prisma.member.update({
    where: { id: member.id },
    data: {
      status: newStatus,
      nextBillingDate: contract.next_billing_date ? new Date(contract.next_billing_date) : null,
      ...(newStatus === "CANCELLED" ? { cancelledAt: new Date() } : {}),
      ...(newStatus === "PAUSED" ? { pausedAt: new Date() } : {}),
    },
  });

  // Handle status changes
  if (shouldRevokeAccess(newStatus) && !shouldRevokeAccess(previousStatus)) {
    // Remove customer tags when subscription is cancelled/expired
    const tagsToRemove = member.tagsApplied;
    
    if (tagsToRemove.length > 0) {
      try {
        await admin.graphql(REMOVE_CUSTOMER_TAGS, {
          variables: {
            id: customerId,
            tags: tagsToRemove,
          },
        });
        console.log(`[Webhook] Removed tags from customer: ${tagsToRemove.join(", ")}`);

        await prisma.member.update({
          where: { id: member.id },
          data: { tagsApplied: [] },
        });
      } catch (error) {
        console.error("[Webhook] Failed to remove customer tags:", error);
      }
    }
  }

  // Check for chargebacks (if status indicates payment issues)
  if (newStatus === "PAST_DUE") {
    await checkChargebackRate(shopRecord);
  }
}

// ============================================================================
// ORDER CREATED
// ============================================================================

export async function handleOrderCreated(
  shop: string,
  payload: any,
  shopRecord: Shop
) {
  console.log(`[Webhook] Order created for ${shop}`);

  const order = payload;
  
  // Check for VIP Club opt-in attribute
  const vipOptIn = order.note_attributes?.find(
    (attr: any) => attr.name === "vip_club_opt_in"
  );

  if (vipOptIn?.value === "true" || vipOptIn?.value === "yes") {
    console.log(`[Webhook] Customer opted in to VIP Club via checkout`);
    
    // Store opt-in for post-purchase processing
    const checkoutToken = order.checkout_token || order.token;
    if (checkoutToken) {
      await prisma.checkoutOptIn.upsert({
        where: { checkoutToken },
        update: {
          optedIn: true,
          customerId: order.customer?.admin_graphql_api_id,
        },
        create: {
          checkoutToken,
          shopDomain: shop,
          optedIn: true,
          customerId: order.customer?.admin_graphql_api_id,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
        },
      });
    }
  }
}

// ============================================================================
// CUSTOMER UPDATED
// ============================================================================

export async function handleCustomerUpdated(
  shop: string,
  payload: any,
  shopRecord: Shop
) {
  console.log(`[Webhook] Customer updated for ${shop}`);

  const customer = payload;
  const customerId = customer.admin_graphql_api_id || `gid://shopify/Customer/${customer.id}`;

  // Update member email if changed
  await prisma.member.updateMany({
    where: {
      shopId: shopRecord.id,
      customerId: customerId,
    },
    data: {
      customerEmail: customer.email,
    },
  });
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function mapContractStatus(status: string): string {
  const statusMap: Record<string, string> = {
    ACTIVE: "ACTIVE",
    PAUSED: "PAUSED",
    CANCELLED: "CANCELLED",
    EXPIRED: "EXPIRED",
    FAILED: "PAST_DUE",
  };
  return statusMap[status?.toUpperCase()] || "ACTIVE";
}

function shouldRevokeAccess(status: string): boolean {
  return ["CANCELLED", "EXPIRED"].includes(status);
}

async function checkChargebackRate(shopRecord: Shop) {
  // Count members with payment issues in the last 30 days
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  
  const [totalMembers, problemMembers] = await Promise.all([
    prisma.member.count({
      where: {
        shopId: shopRecord.id,
        createdAt: { gte: thirtyDaysAgo },
      },
    }),
    prisma.member.count({
      where: {
        shopId: shopRecord.id,
        status: "PAST_DUE",
        updatedAt: { gte: thirtyDaysAgo },
      },
    }),
  ]);

  if (totalMembers === 0) return;

  const chargebackRate = (problemMembers / totalMembers) * 100;
  const maxRate = parseFloat(process.env.MAX_CHARGEBACK_RATE || "1.5");

  // Update shop chargeback rate
  await prisma.shop.update({
    where: { id: shopRecord.id },
    data: {
      chargebackRate,
      chargebackPaused: chargebackRate > maxRate,
    },
  });

  if (chargebackRate > maxRate) {
    console.warn(`[Webhook] Shop ${shopRecord.shopDomain} paused due to high chargeback rate: ${chargebackRate.toFixed(2)}%`);
  }
}
