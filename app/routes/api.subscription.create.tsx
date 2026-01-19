/**
 * VIP Club Manager - Subscription Creation API
 * Endpoint for creating subscriptions from post-purchase extension
 */

import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { createSubscriptionContract, getFeaturedTier } from "../services/subscription.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  // This endpoint is called from the post-purchase extension
  // We need to authenticate differently for app proxy requests
  
  try {
    const body = await request.json();
    const { shopDomain, customerId, referenceId, tierId } = body;

    if (!shopDomain || !customerId) {
      return json(
        { success: false, message: "Missing required fields" },
        { status: 400 }
      );
    }

    // Get shop record
    const shopRecord = await prisma.shop.findUnique({
      where: { shopDomain },
    });

    if (!shopRecord || !shopRecord.accessToken) {
      return json(
        { success: false, message: "Shop not found or not authorized" },
        { status: 404 }
      );
    }

    // Check if club is accepting new members
    if (!shopRecord.clubEnabled || shopRecord.chargebackPaused) {
      return json(
        { success: false, message: "VIP Club is not accepting new members" },
        { status: 400 }
      );
    }

    // Get the tier to use (specified or featured)
    let targetTierId = tierId;
    
    if (!targetTierId) {
      const featuredTier = await getFeaturedTier(shopDomain);
      if (!featuredTier) {
        return json(
          { success: false, message: "No tiers available" },
          { status: 400 }
        );
      }
      targetTierId = featuredTier.id;
    }

    // For post-purchase, we need to use the shop's stored access token
    // to make API calls since we're not in an authenticated admin context
    const { admin } = await authenticate.admin(request).catch(() => {
      // If admin auth fails, we'll use unauthenticated access
      return { admin: null };
    });

    if (!admin) {
      // Handle unauthenticated request (from extension)
      // In production, you'd validate the request token and use stored credentials
      return json(
        { 
          success: false, 
          message: "Please complete signup from your account page",
          fallbackUrl: `https://${shopDomain}/account`
        },
        { status: 401 }
      );
    }

    // Create the subscription
    const result = await createSubscriptionContract(admin, {
      shopDomain,
      customerId,
      tierId: targetTierId,
    });

    if (result.success) {
      return json({
        success: true,
        contractId: result.contractId,
        message: "Welcome to the VIP Club!",
      });
    } else {
      return json(
        { success: false, message: result.error },
        { status: 400 }
      );
    }
  } catch (error) {
    console.error("[API] Subscription creation error:", error);
    return json(
      { 
        success: false, 
        message: error instanceof Error ? error.message : "An error occurred" 
      },
      { status: 500 }
    );
  }
};

// Also support GET for checking opt-in status
export const loader = async ({ request }: ActionFunctionArgs) => {
  const url = new URL(request.url);
  const checkoutToken = url.searchParams.get("checkout_token");
  const shopDomain = url.searchParams.get("shop");

  if (!checkoutToken || !shopDomain) {
    return json({ optedIn: false });
  }

  const optIn = await prisma.checkoutOptIn.findUnique({
    where: { checkoutToken },
  });

  if (!optIn || optIn.shopDomain !== shopDomain) {
    return json({ optedIn: false });
  }

  // Get featured tier for display
  const tier = await getFeaturedTier(shopDomain);

  return json({
    optedIn: optIn.optedIn,
    tier: tier ? {
      name: tier.name,
      price: tier.price,
      currency: tier.currency,
      discountPercent: tier.discountPercent,
    } : null,
  });
};
