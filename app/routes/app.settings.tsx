/**
 * VIP Club Manager - Settings Page
 * Configure club settings and app preferences
 */

import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  BlockStack,
  InlineStack,
  Text,
  TextField,
  Button,
  Badge,
  Banner,
  Checkbox,
  Divider,
  Box,
} from "@shopify/polaris";
import { useState, useCallback } from "react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { ensureAppBilling } from "../services/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
  });

  return json({
    shop,
    settings: {
      clubName: shopRecord?.clubName || "VIP Club",
      clubEnabled: shopRecord?.clubEnabled ?? true,
      membershipProductId: shopRecord?.membershipProductId,
      sellingPlanGroupId: shopRecord?.sellingPlanGroupId,
      appSubscriptionStatus: shopRecord?.appSubscriptionStatus,
      chargebackPaused: shopRecord?.chargebackPaused || false,
    },
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const action = formData.get("_action") as string;

  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
  });

  if (!shopRecord) {
    return json({ error: "Shop not found" }, { status: 404 });
  }

  switch (action) {
    case "update_settings": {
      const clubName = formData.get("clubName") as string;
      const clubEnabled = formData.get("clubEnabled") === "true";

      await prisma.shop.update({
        where: { id: shopRecord.id },
        data: {
          clubName,
          clubEnabled,
        },
      });

      return json({ success: true, message: "Settings updated successfully!" });
    }

    case "setup_billing": {
      const returnUrl = `${process.env.SHOPIFY_APP_URL}/app/settings?billing=complete`;
      const isTest = process.env.NODE_ENV === "development";
      
      const result = await ensureAppBilling(admin, shop, returnUrl, isTest);

      if (result.confirmationUrl) {
        return json({ redirect: result.confirmationUrl });
      }

      if (result.success) {
        return json({ success: true, message: "Billing is already set up!" });
      }

      return json({ error: result.error || "Failed to set up billing" }, { status: 400 });
    }

    case "reset_chargeback_pause": {
      // Only allow reset if chargeback rate is now below threshold
      if (shopRecord.chargebackRate <= 1.5) {
        await prisma.shop.update({
          where: { id: shopRecord.id },
          data: { chargebackPaused: false },
        });
        return json({ success: true, message: "Club has been reactivated!" });
      }
      return json({ 
        error: "Cannot reactivate while chargeback rate is above 1.5%" 
      }, { status: 400 });
    }

    default:
      return json({ error: "Unknown action" }, { status: 400 });
  }
};

export default function SettingsPage() {
  const { shop, settings } = useLoaderData<typeof loader>();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isLoading = navigation.state === "submitting";

  const [clubName, setClubName] = useState(settings.clubName);
  const [clubEnabled, setClubEnabled] = useState(settings.clubEnabled);

  const handleSaveSettings = useCallback(() => {
    const data = new FormData();
    data.append("_action", "update_settings");
    data.append("clubName", clubName);
    data.append("clubEnabled", clubEnabled.toString());
    submit(data, { method: "post" });
  }, [clubName, clubEnabled, submit]);

  const handleSetupBilling = useCallback(() => {
    const data = new FormData();
    data.append("_action", "setup_billing");
    submit(data, { method: "post" });
  }, [submit]);

  const handleResetChargeback = useCallback(() => {
    const data = new FormData();
    data.append("_action", "reset_chargeback_pause");
    submit(data, { method: "post" });
  }, [submit]);

  return (
    <Page title="Settings">
      <BlockStack gap="500">
        {/* Club Settings */}
        <Layout>
          <Layout.AnnotatedSection
            title="Club Settings"
            description="Configure your VIP Club name and status."
          >
            <Card>
              <BlockStack gap="400">
                <TextField
                  label="Club Name"
                  value={clubName}
                  onChange={setClubName}
                  helpText="This name will be displayed to customers"
                  autoComplete="off"
                />

                <Checkbox
                  label="Enable VIP Club"
                  checked={clubEnabled}
                  onChange={setClubEnabled}
                  helpText="When disabled, new signups will be paused but existing members keep their benefits"
                />

                <Button
                  variant="primary"
                  onClick={handleSaveSettings}
                  loading={isLoading}
                >
                  Save Settings
                </Button>
              </BlockStack>
            </Card>
          </Layout.AnnotatedSection>
        </Layout>

        {/* Shopify Integration Status */}
        <Layout>
          <Layout.AnnotatedSection
            title="Shopify Integration"
            description="Status of your Shopify product and selling plan setup."
          >
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="span">Membership Product</Text>
                  <Badge tone={settings.membershipProductId ? "success" : "attention"}>
                    {settings.membershipProductId ? "Created" : "Not Created"}
                  </Badge>
                </InlineStack>

                <InlineStack align="space-between">
                  <Text as="span">Selling Plan Group</Text>
                  <Badge tone={settings.sellingPlanGroupId ? "success" : "attention"}>
                    {settings.sellingPlanGroupId ? "Created" : "Not Created"}
                  </Badge>
                </InlineStack>

                {(!settings.membershipProductId || !settings.sellingPlanGroupId) && (
                  <Banner tone="info">
                    <p>
                      Go to <strong>Club Tiers</strong> and click "Sync to Shopify" to create your
                      membership product and selling plans.
                    </p>
                  </Banner>
                )}
              </BlockStack>
            </Card>
          </Layout.AnnotatedSection>
        </Layout>

        {/* App Billing */}
        <Layout>
          <Layout.AnnotatedSection
            title="Platform Billing"
            description="Manage your VIP Club Manager subscription and platform fees."
          >
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="span">Billing Status</Text>
                  <Badge tone={settings.appSubscriptionStatus === "ACTIVE" ? "success" : "attention"}>
                    {settings.appSubscriptionStatus || "Not Set Up"}
                  </Badge>
                </InlineStack>

                <Box padding="400" background="bg-surface-secondary" borderRadius="200">
                  <BlockStack gap="200">
                    <Text as="h3" variant="headingSm">Platform Fee Structure</Text>
                    <Text as="p">
                      VIP Club Manager charges a <strong>20% platform fee</strong> on your membership revenue.
                      This is billed monthly via Shopify's billing system.
                    </Text>
                    <Text as="p" tone="subdued">
                      Example: If you have $1,000 MRR from memberships, your platform fee would be $200/month.
                    </Text>
                  </BlockStack>
                </Box>

                {settings.appSubscriptionStatus !== "ACTIVE" && (
                  <Button onClick={handleSetupBilling} loading={isLoading}>
                    Set Up Billing
                  </Button>
                )}
              </BlockStack>
            </Card>
          </Layout.AnnotatedSection>
        </Layout>

        {/* Chargeback Management */}
        {settings.chargebackPaused && (
          <Layout>
            <Layout.AnnotatedSection
              title="Chargeback Alert"
              description="Your club has been paused due to high chargeback rates."
            >
              <Card>
                <BlockStack gap="400">
                  <Banner title="Club Paused" tone="critical">
                    <p>
                      Your VIP Club has been automatically paused because your chargeback rate
                      exceeded 1.5%. New signups are disabled until the rate improves.
                    </p>
                  </Banner>

                  <BlockStack gap="200">
                    <Text as="h3" variant="headingSm">To reactivate your club:</Text>
                    <Text as="p">
                      1. Review and address the causes of chargebacks
                    </Text>
                    <Text as="p">
                      2. Wait for your chargeback rate to drop below 1.5%
                    </Text>
                    <Text as="p">
                      3. Click the button below to reactivate
                    </Text>
                  </BlockStack>

                  <Button onClick={handleResetChargeback} loading={isLoading}>
                    Check & Reactivate Club
                  </Button>
                </BlockStack>
              </Card>
            </Layout.AnnotatedSection>
          </Layout>
        )}

        {/* Data & Privacy */}
        <Layout>
          <Layout.AnnotatedSection
            title="Data & Privacy"
            description="Information about data handling and compliance."
          >
            <Card>
              <BlockStack gap="400">
                <Text as="h3" variant="headingSm">PCI Compliance</Text>
                <Text as="p">
                  VIP Club Manager is fully PCI compliant. We never store credit card information.
                  All payment processing is handled securely by Shopify.
                </Text>

                <Divider />

                <Text as="h3" variant="headingSm">Data Storage</Text>
                <Text as="p">
                  We store membership data, tier configurations, and analytics to provide our service.
                  Customer payment information is handled exclusively by Shopify.
                </Text>

                <Divider />

                <Text as="h3" variant="headingSm">App Uninstall</Text>
                <Text as="p" tone="subdued">
                  If you uninstall VIP Club Manager, your selling plans and membership products
                  will be removed from Shopify within 48 hours. Customer tags will remain on
                  customer profiles unless manually removed.
                </Text>
              </BlockStack>
            </Card>
          </Layout.AnnotatedSection>
        </Layout>
      </BlockStack>
    </Page>
  );
}
