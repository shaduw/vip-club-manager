/**
 * VIP Club Manager - Webhook Handler
 * Processes all incoming Shopify webhooks
 */

import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  handleSubscriptionCreated,
  handleSubscriptionUpdated,
  handleOrderCreated,
  handleAppUninstalled,
  handleCustomerUpdated,
} from "../services/webhook-handlers.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, session, admin, payload } = await authenticate.webhook(request);

  console.log(`[Webhook] Received ${topic} for ${shop}`);

  // Check for duplicate webhook processing (idempotency)
  const webhookId = request.headers.get("X-Shopify-Webhook-Id");
  if (webhookId) {
    const existing = await prisma.webhookLog.findUnique({
      where: { webhookId },
    });
    if (existing) {
      console.log(`[Webhook] Duplicate webhook ${webhookId}, skipping`);
      return new Response(null, { status: 200 });
    }
  }

  // Get shop record
  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
  });

  try {
    switch (topic) {
      case "APP_UNINSTALLED":
        await handleAppUninstalled(shop, payload);
        break;

      case "SUBSCRIPTION_CONTRACTS_CREATE":
        if (shopRecord && admin) {
          await handleSubscriptionCreated(shop, payload, admin, shopRecord);
        }
        break;

      case "SUBSCRIPTION_CONTRACTS_UPDATE":
        if (shopRecord && admin) {
          await handleSubscriptionUpdated(shop, payload, admin, shopRecord);
        }
        break;

      case "ORDERS_CREATE":
        if (shopRecord) {
          await handleOrderCreated(shop, payload, shopRecord);
        }
        break;

      case "CUSTOMERS_UPDATE":
        if (shopRecord) {
          await handleCustomerUpdated(shop, payload, shopRecord);
        }
        break;

      default:
        console.log(`[Webhook] Unhandled topic: ${topic}`);
    }

    // Log successful webhook processing
    if (webhookId && shopRecord) {
      await prisma.webhookLog.create({
        data: {
          webhookId,
          shopId: shopRecord.id,
          topic,
          payload: payload as any,
          status: "SUCCESS",
        },
      });
    }

    return new Response(null, { status: 200 });
  } catch (error) {
    console.error(`[Webhook] Error processing ${topic}:`, error);

    // Log failed webhook
    if (webhookId && shopRecord) {
      await prisma.webhookLog.create({
        data: {
          webhookId,
          shopId: shopRecord.id,
          topic,
          payload: payload as any,
          status: "FAILED",
          errorMessage: error instanceof Error ? error.message : "Unknown error",
        },
      });
    }

    // Return 200 to prevent Shopify retries for non-transient errors
    return new Response(null, { status: 200 });
  }
};
