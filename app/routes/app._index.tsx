/**
 * VIP Club Manager - Dashboard (Home Page)
 * Main merchant dashboard showing club overview, MRR, and quick actions
 */

import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  Text,
  BlockStack,
  InlineStack,
  Badge,
  Button,
  DataTable,
  Banner,
  Icon,
  Box,
  Divider,
  ProgressBar,
} from "@shopify/polaris";
import {
  PersonIcon,
  CashDollarIcon,
  ChartVerticalIcon,
  AlertCircleIcon,
} from "@shopify/polaris-icons";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;

  // Get shop data
  const shopData = await prisma.shop.findUnique({
    where: { shopDomain: shop },
    include: {
      tiers: { where: { isActive: true }, orderBy: { position: "asc" } },
      members: { where: { status: "ACTIVE" } },
    },
  });

  // Calculate analytics
  const activeMembers = shopData?.members?.length || 0;
  const tiers = shopData?.tiers || [];
  
  // Calculate MRR
  let totalMRR = 0;
  const tierBreakdown: { name: string; count: number; mrr: number }[] = [];
  
  for (const tier of tiers) {
    const memberCount = shopData?.members?.filter(m => m.tierId === tier.id).length || 0;
    const tierMRR = (tier.priceCents / 100) * memberCount;
    totalMRR += tierMRR;
    tierBreakdown.push({
      name: tier.name,
      count: memberCount,
      mrr: tierMRR,
    });
  }

  // Platform fee (20%)
  const platformFee = totalMRR * 0.20;

  // Get recent members
  const recentMembers = await prisma.member.findMany({
    where: { 
      shop: { shopDomain: shop },
      status: "ACTIVE" 
    },
    include: { tier: true },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  // Chargeback rate
  const chargebackRate = shopData?.chargebackRate || 0;
  const chargebackPaused = shopData?.chargebackPaused || false;

  return json({
    shop,
    clubName: shopData?.clubName || "VIP Club",
    clubEnabled: shopData?.clubEnabled ?? true,
    activeMembers,
    totalMRR,
    platformFee,
    tierBreakdown,
    recentMembers: recentMembers.map(m => ({
      id: m.id,
      email: m.customerEmail || "Unknown",
      tier: m.tier.name,
      status: m.status,
      startedAt: m.startedAt.toISOString(),
    })),
    chargebackRate,
    chargebackPaused,
    hasSetup: tiers.length > 0,
  });
};

export default function Dashboard() {
  const {
    clubName,
    clubEnabled,
    activeMembers,
    totalMRR,
    platformFee,
    tierBreakdown,
    recentMembers,
    chargebackRate,
    chargebackPaused,
    hasSetup,
  } = useLoaderData<typeof loader>();

  return (
    <Page title={`${clubName} Dashboard`}>
      <BlockStack gap="500">
        {/* Alerts */}
        {chargebackPaused && (
          <Banner
            title="Club Paused Due to High Chargeback Rate"
            tone="critical"
            action={{ content: "Review Chargebacks", url: "/app/analytics" }}
          >
            <p>
              Your chargeback rate ({chargebackRate.toFixed(2)}%) exceeds our 1.5% threshold.
              New signups are temporarily disabled.
            </p>
          </Banner>
        )}

        {!hasSetup && (
          <Banner
            title="Welcome to VIP Club Manager!"
            tone="info"
            action={{ content: "Set Up Your Club", url: "/app/tiers" }}
          >
            <p>
              Get started by creating your first membership tier. Configure pricing,
              discounts, and perks for your VIP members.
            </p>
          </Banner>
        )}

        {/* Stats Cards */}
        <Layout>
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text as="h3" variant="headingMd">Active Members</Text>
                  <Icon source={PersonIcon} tone="base" />
                </InlineStack>
                <Text as="p" variant="heading2xl" fontWeight="bold">
                  {activeMembers}
                </Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  Across {tierBreakdown.length} tier{tierBreakdown.length !== 1 ? 's' : ''}
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text as="h3" variant="headingMd">Monthly Revenue (MRR)</Text>
                  <Icon source={CashDollarIcon} tone="success" />
                </InlineStack>
                <Text as="p" variant="heading2xl" fontWeight="bold">
                  ${totalMRR.toFixed(2)}
                </Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  Platform fee: ${platformFee.toFixed(2)} (20%)
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="200">
                <InlineStack align="space-between">
                  <Text as="h3" variant="headingMd">Club Status</Text>
                  <Icon source={ChartVerticalIcon} tone="base" />
                </InlineStack>
                <InlineStack gap="200">
                  <Badge tone={clubEnabled && !chargebackPaused ? "success" : "critical"}>
                    {clubEnabled && !chargebackPaused ? "Active" : "Paused"}
                  </Badge>
                </InlineStack>
                <Text as="p" variant="bodySm" tone="subdued">
                  Chargeback rate: {chargebackRate.toFixed(2)}%
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Tier Breakdown */}
        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="h2" variant="headingMd">Tier Breakdown</Text>
                  <Button url="/app/tiers" variant="plain">Manage Tiers</Button>
                </InlineStack>
                
                {tierBreakdown.length > 0 ? (
                  <DataTable
                    columnContentTypes={["text", "numeric", "numeric"]}
                    headings={["Tier", "Members", "MRR"]}
                    rows={tierBreakdown.map(t => [
                      t.name,
                      t.count.toString(),
                      `$${t.mrr.toFixed(2)}`,
                    ])}
                    totals={["Total", activeMembers.toString(), `$${totalMRR.toFixed(2)}`]}
                    showTotalsInFooter
                  />
                ) : (
                  <Box padding="400">
                    <Text as="p" tone="subdued" alignment="center">
                      No tiers configured yet. Create your first tier to start accepting members.
                    </Text>
                  </Box>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Recent Members */}
        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="h2" variant="headingMd">Recent Members</Text>
                  <Button url="/app/members" variant="plain">View All</Button>
                </InlineStack>
                
                {recentMembers.length > 0 ? (
                  <DataTable
                    columnContentTypes={["text", "text", "text", "text"]}
                    headings={["Email", "Tier", "Status", "Joined"]}
                    rows={recentMembers.map(m => [
                      m.email,
                      m.tier,
                      m.status,
                      new Date(m.startedAt).toLocaleDateString(),
                    ])}
                  />
                ) : (
                  <Box padding="400">
                    <Text as="p" tone="subdued" alignment="center">
                      No members yet. Share your VIP Club to start growing your community!
                    </Text>
                  </Box>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Quick Actions */}
        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Quick Actions</Text>
                <InlineStack gap="300">
                  <Button url="/app/tiers" variant="primary">
                    {hasSetup ? "Manage Tiers" : "Create First Tier"}
                  </Button>
                  <Button url="/app/settings">Configure Settings</Button>
                  <Button url="/app/analytics">View Analytics</Button>
                </InlineStack>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
