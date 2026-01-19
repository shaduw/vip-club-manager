/**
 * VIP Club Manager - Analytics Dashboard
 * MRR, churn, and billing analytics
 */

import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  BlockStack,
  InlineStack,
  Text,
  Badge,
  DataTable,
  ProgressBar,
  Box,
  Divider,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getBillingSummary } from "../services/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
    include: {
      tiers: { where: { isActive: true } },
      members: true,
    },
  });

  if (!shopRecord) {
    return json({
      analytics: null,
      billing: null,
    });
  }

  // Calculate analytics
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

  // Active members
  const activeMembers = shopRecord.members.filter((m) => m.status === "ACTIVE");
  
  // Calculate MRR
  let currentMRR = 0;
  const tierBreakdown: { name: string; members: number; mrr: number; percentage: number }[] = [];
  
  for (const tier of shopRecord.tiers) {
    const tierMembers = activeMembers.filter((m) => m.tierId === tier.id);
    const tierMRR = (tier.priceCents / 100) * tierMembers.length;
    currentMRR += tierMRR;
    tierBreakdown.push({
      name: tier.name,
      members: tierMembers.length,
      mrr: tierMRR,
      percentage: 0, // Will calculate after total
    });
  }

  // Calculate percentages
  tierBreakdown.forEach((tier) => {
    tier.percentage = currentMRR > 0 ? (tier.mrr / currentMRR) * 100 : 0;
  });

  // New members in last 30 days
  const newMembers = shopRecord.members.filter(
    (m) => new Date(m.createdAt) >= thirtyDaysAgo
  ).length;

  // Churned members (cancelled in last 30 days)
  const churnedMembers = shopRecord.members.filter(
    (m) =>
      m.status === "CANCELLED" &&
      m.cancelledAt &&
      new Date(m.cancelledAt) >= thirtyDaysAgo
  ).length;

  // Members 30 days ago (for churn calculation)
  const membersThirtyDaysAgo = shopRecord.members.filter(
    (m) => new Date(m.createdAt) <= thirtyDaysAgo
  ).length;

  const churnRate = membersThirtyDaysAgo > 0 
    ? (churnedMembers / membersThirtyDaysAgo) * 100 
    : 0;

  // Growth rate
  const previousPeriodNewMembers = shopRecord.members.filter(
    (m) =>
      new Date(m.createdAt) >= sixtyDaysAgo &&
      new Date(m.createdAt) < thirtyDaysAgo
  ).length;

  const growthRate = previousPeriodNewMembers > 0
    ? ((newMembers - previousPeriodNewMembers) / previousPeriodNewMembers) * 100
    : newMembers > 0 ? 100 : 0;

  // Status breakdown
  const statusBreakdown = {
    active: shopRecord.members.filter((m) => m.status === "ACTIVE").length,
    paused: shopRecord.members.filter((m) => m.status === "PAUSED").length,
    cancelled: shopRecord.members.filter((m) => m.status === "CANCELLED").length,
    pastDue: shopRecord.members.filter((m) => m.status === "PAST_DUE").length,
  };

  // Get billing summary
  const billing = await getBillingSummary(shop);

  return json({
    analytics: {
      currentMRR,
      activeMembers: activeMembers.length,
      totalMembers: shopRecord.members.length,
      newMembers,
      churnedMembers,
      churnRate,
      growthRate,
      tierBreakdown,
      statusBreakdown,
      chargebackRate: shopRecord.chargebackRate,
      chargebackPaused: shopRecord.chargebackPaused,
    },
    billing,
  });
};

export default function AnalyticsPage() {
  const { analytics, billing } = useLoaderData<typeof loader>();

  if (!analytics) {
    return (
      <Page title="Analytics">
        <Card>
          <Text as="p">No analytics data available yet.</Text>
        </Card>
      </Page>
    );
  }

  const platformFee = analytics.currentMRR * 0.20;

  return (
    <Page title="Analytics">
      <BlockStack gap="500">
        {/* Key Metrics */}
        <Layout>
          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="200">
                <Text as="h3" variant="headingSm" tone="subdued">Monthly Recurring Revenue</Text>
                <Text as="p" variant="heading2xl" fontWeight="bold">
                  ${analytics.currentMRR.toFixed(2)}
                </Text>
                <InlineStack gap="100">
                  <Badge tone={analytics.growthRate >= 0 ? "success" : "critical"}>
                    {analytics.growthRate >= 0 ? "+" : ""}{analytics.growthRate.toFixed(1)}%
                  </Badge>
                  <Text as="span" tone="subdued">vs last 30 days</Text>
                </InlineStack>
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="200">
                <Text as="h3" variant="headingSm" tone="subdued">Active Members</Text>
                <Text as="p" variant="heading2xl" fontWeight="bold">
                  {analytics.activeMembers}
                </Text>
                <Text as="p" tone="subdued">
                  +{analytics.newMembers} new this month
                </Text>
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <Card>
              <BlockStack gap="200">
                <Text as="h3" variant="headingSm" tone="subdued">Churn Rate</Text>
                <Text as="p" variant="heading2xl" fontWeight="bold">
                  {analytics.churnRate.toFixed(1)}%
                </Text>
                <Text as="p" tone="subdued">
                  {analytics.churnedMembers} cancelled this month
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
                <Text as="h2" variant="headingMd">Revenue by Tier</Text>
                
                {analytics.tierBreakdown.length > 0 ? (
                  <BlockStack gap="300">
                    {analytics.tierBreakdown.map((tier) => (
                      <BlockStack gap="100" key={tier.name}>
                        <InlineStack align="space-between">
                          <Text as="span" fontWeight="semibold">{tier.name}</Text>
                          <Text as="span">${tier.mrr.toFixed(2)} ({tier.members} members)</Text>
                        </InlineStack>
                        <ProgressBar progress={tier.percentage} size="small" />
                      </BlockStack>
                    ))}
                  </BlockStack>
                ) : (
                  <Text as="p" tone="subdued">No tier data available.</Text>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Member Status */}
        <Layout>
          <Layout.Section variant="oneHalf">
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">Member Status</Text>
                <DataTable
                  columnContentTypes={["text", "numeric"]}
                  headings={["Status", "Count"]}
                  rows={[
                    ["Active", analytics.statusBreakdown.active.toString()],
                    ["Paused", analytics.statusBreakdown.paused.toString()],
                    ["Past Due", analytics.statusBreakdown.pastDue.toString()],
                    ["Cancelled", analytics.statusBreakdown.cancelled.toString()],
                  ]}
                />
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section variant="oneHalf">
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">Platform Billing</Text>
                <BlockStack gap="200">
                  <InlineStack align="space-between">
                    <Text as="span">Current MRR</Text>
                    <Text as="span" fontWeight="semibold">${analytics.currentMRR.toFixed(2)}</Text>
                  </InlineStack>
                  <InlineStack align="space-between">
                    <Text as="span">Platform Fee (20%)</Text>
                    <Text as="span" fontWeight="semibold">${platformFee.toFixed(2)}</Text>
                  </InlineStack>
                  <Divider />
                  <InlineStack align="space-between">
                    <Text as="span">Your Revenue</Text>
                    <Text as="span" fontWeight="bold" tone="success">
                      ${(analytics.currentMRR - platformFee).toFixed(2)}
                    </Text>
                  </InlineStack>
                </BlockStack>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Chargeback Monitoring */}
        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="h2" variant="headingMd">Chargeback Monitoring</Text>
                  <Badge tone={analytics.chargebackPaused ? "critical" : analytics.chargebackRate > 1 ? "warning" : "success"}>
                    {analytics.chargebackRate.toFixed(2)}% rate
                  </Badge>
                </InlineStack>
                
                <BlockStack gap="200">
                  <Text as="p">
                    Your chargeback rate is {analytics.chargebackRate.toFixed(2)}%.
                    {analytics.chargebackRate > 1.5 
                      ? " This exceeds our 1.5% threshold. New signups are paused."
                      : analytics.chargebackRate > 1
                      ? " This is approaching our 1.5% threshold. Please monitor closely."
                      : " This is within healthy limits."}
                  </Text>
                  <ProgressBar 
                    progress={Math.min(analytics.chargebackRate / 1.5 * 100, 100)} 
                    tone={analytics.chargebackRate > 1.5 ? "critical" : analytics.chargebackRate > 1 ? "warning" : "success"}
                  />
                  <Text as="p" tone="subdued">Threshold: 1.5%</Text>
                </BlockStack>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Billing History */}
        {billing && billing.billingHistory.length > 0 && (
          <Layout>
            <Layout.Section>
              <Card>
                <BlockStack gap="400">
                  <Text as="h2" variant="headingMd">Billing History</Text>
                  <DataTable
                    columnContentTypes={["text", "numeric", "numeric", "numeric"]}
                    headings={["Period", "MRR", "Platform Fee", "Members"]}
                    rows={billing.billingHistory.map((record) => [
                      `${new Date(record.periodStart).toLocaleDateString()} - ${new Date(record.periodEnd).toLocaleDateString()}`,
                      `$${record.totalMRR.toFixed(2)}`,
                      `$${record.platformFee.toFixed(2)}`,
                      record.activeMembersCount.toString(),
                    ])}
                  />
                </BlockStack>
              </Card>
            </Layout.Section>
          </Layout>
        )}
      </BlockStack>
    </Page>
  );
}
