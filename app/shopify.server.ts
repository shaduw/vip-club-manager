/**
 * VIP Club Manager - Shopify Server Configuration
 * Main Shopify API client and authentication setup
 */

import "@shopify/shopify-app-remix/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  DeliveryMethod,
  shopifyApp,
  LATEST_API_VERSION,
} from "@shopify/shopify-app-remix/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import { restResources } from "@shopify/shopify-api/rest/admin/2025-01";
import prisma from "./db.server";

// Initialize Shopify App
const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.January25,
  scopes: process.env.SCOPES?.split(",") || [
    "read_products",
    "write_products",
    "read_customers",
    "write_customers",
    "read_orders",
    "write_orders",
    "read_discounts",
    "write_discounts",
    "read_customer_payment_methods",
    "write_own_subscription_contracts",
    "read_own_subscription_contracts",
    "read_all_subscription_contracts",
    "write_purchase_options",
    "read_purchase_options",
  ],
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,
  restResources,
  webhooks: {
    // App lifecycle
    APP_UNINSTALLED: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks",
    },
    // Subscription contract events
    SUBSCRIPTION_CONTRACTS_CREATE: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks",
    },
    SUBSCRIPTION_CONTRACTS_UPDATE: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks",
    },
    // Order events
    ORDERS_CREATE: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks",
    },
    // Customer events
    CUSTOMERS_UPDATE: {
      deliveryMethod: DeliveryMethod.Http,
      callbackUrl: "/webhooks",
    },
  },
  hooks: {
    afterAuth: async ({ session, admin }) => {
      // Register webhooks after successful authentication
      shopify.registerWebhooks({ session });
      
      // Initialize or update shop record in database
      await initializeShop(session.shop, session.accessToken || "");
    },
  },
  future: {
    unstable_newEmbeddedAuthStrategy: true,
    wrapWithRecordedRequest: true,
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

/**
 * Initialize shop in database after installation
 */
async function initializeShop(shopDomain: string, accessToken: string) {
  try {
    await prisma.shop.upsert({
      where: { shopDomain },
      update: {
        accessToken,
        isActive: true,
        uninstalledAt: null,
      },
      create: {
        shopDomain,
        accessToken,
        isActive: true,
      },
    });
    console.log(`[VIP Club] Shop initialized: ${shopDomain}`);
  } catch (error) {
    console.error(`[VIP Club] Error initializing shop ${shopDomain}:`, error);
  }
}

export default shopify;
export const apiVersion = ApiVersion.January25;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
