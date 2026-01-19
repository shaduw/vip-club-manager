/**
 * VIP Club Manager - Club Tiers Management
 * Create and manage membership tiers with pricing and benefits
 */

import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { useLoaderData, useSubmit, useNavigation } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  BlockStack,
  InlineStack,
  Text,
  Button,
  Badge,
  DataTable,
  Modal,
  TextField,
  Select,
  Checkbox,
  Banner,
  Box,
  Divider,
} from "@shopify/polaris";
import { useState, useCallback } from "react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { CREATE_SELLING_PLAN_GROUP, CREATE_PRODUCT } from "../graphql/mutations";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
    include: {
      tiers: {
        orderBy: { position: "asc" },
      },
    },
  });

  return json({
    shop,
    tiers: shopRecord?.tiers || [],
    membershipProductId: shopRecord?.membershipProductId,
    sellingPlanGroupId: shopRecord?.sellingPlanGroupId,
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
    case "create_tier": {
      const name = formData.get("name") as string;
      const priceCents = parseInt(formData.get("priceCents") as string) || 0;
      const discountPercent = parseInt(formData.get("discountPercent") as string) || 0;
      const freeShippingMin = formData.get("freeShippingMin") as string;
      const earlyAccess = formData.get("earlyAccess") === "true";
      const exclusiveMerch = formData.get("exclusiveMerch") === "true";

      const slug = name.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
      const customerTag = `vip_tier_${slug}`;

      // Create tier in database
      const tier = await prisma.clubTier.create({
        data: {
          shopId: shopRecord.id,
          name,
          slug,
          priceCents,
          discountPercent,
          freeShippingMin: freeShippingMin ? parseInt(freeShippingMin) : null,
          earlyAccess,
          exclusiveMerch,
          customerTag,
          position: await prisma.clubTier.count({ where: { shopId: shopRecord.id } }),
        },
      });

      return json({ success: true, tier });
    }

    case "update_tier": {
      const tierId = formData.get("tierId") as string;
      const name = formData.get("name") as string;
      const priceCents = parseInt(formData.get("priceCents") as string) || 0;
      const discountPercent = parseInt(formData.get("discountPercent") as string) || 0;
      const freeShippingMin = formData.get("freeShippingMin") as string;
      const earlyAccess = formData.get("earlyAccess") === "true";
      const exclusiveMerch = formData.get("exclusiveMerch") === "true";
      const isActive = formData.get("isActive") === "true";

      await prisma.clubTier.update({
        where: { id: tierId },
        data: {
          name,
          priceCents,
          discountPercent,
          freeShippingMin: freeShippingMin ? parseInt(freeShippingMin) : null,
          earlyAccess,
          exclusiveMerch,
          isActive,
        },
      });

      return json({ success: true });
    }

    case "delete_tier": {
      const tierId = formData.get("tierId") as string;
      
      // Check if tier has members
      const memberCount = await prisma.member.count({
        where: { tierId, status: "ACTIVE" },
      });

      if (memberCount > 0) {
        return json({ 
          error: `Cannot delete tier with ${memberCount} active members. Please move or cancel their memberships first.` 
        }, { status: 400 });
      }

      await prisma.clubTier.delete({ where: { id: tierId } });
      return json({ success: true });
    }

    case "sync_to_shopify": {
      // Create or update membership product and selling plans in Shopify
      try {
        const tiers = await prisma.clubTier.findMany({
          where: { shopId: shopRecord.id, isActive: true },
          orderBy: { position: "asc" },
        });

        if (tiers.length === 0) {
          return json({ error: "No active tiers to sync" }, { status: 400 });
        }

        // Create membership product if it doesn't exist
        let productId = shopRecord.membershipProductId;
        
        if (!productId) {
          const productResponse = await admin.graphql(CREATE_PRODUCT, {
            variables: {
              input: {
                title: `${shopRecord.clubName || "VIP Club"} Membership`,
                descriptionHtml: "<p>Join our exclusive membership club for special perks and discounts!</p>",
                productType: "Membership",
                status: "ACTIVE",
                variants: tiers.map((tier) => ({
                  title: tier.name,
                  price: (tier.priceCents / 100).toFixed(2),
                  sku: `VIP-${tier.slug.toUpperCase()}`,
                  requiresShipping: false,
                })),
              },
            },
          });

          const productResult = await productResponse.json();
          
          if (productResult.data?.productCreate?.userErrors?.length > 0) {
            return json({ 
              error: productResult.data.productCreate.userErrors.map((e: any) => e.message).join(", ") 
            }, { status: 400 });
          }

          productId = productResult.data?.productCreate?.product?.id;

          // Store variant IDs
          const variants = productResult.data?.productCreate?.product?.variants?.edges || [];
          for (let i = 0; i < variants.length && i < tiers.length; i++) {
            await prisma.clubTier.update({
              where: { id: tiers[i].id },
              data: { variantId: variants[i].node.id },
            });
          }
        }

        // Create selling plan group
        const sellingPlanResponse = await admin.graphql(CREATE_SELLING_PLAN_GROUP, {
          variables: {
            input: {
              name: `${shopRecord.clubName || "VIP Club"} Plans`,
              merchantCode: "vip_club",
              options: ["Membership Tier"],
              sellingPlansToCreate: tiers.map((tier, index) => ({
                name: tier.name,
                options: [tier.name],
                position: index + 1,
                billingPolicy: {
                  recurring: {
                    interval: tier.billingInterval === "YEAR" ? "YEAR" : "MONTH",
                    intervalCount: tier.intervalCount,
                  },
                },
                deliveryPolicy: {
                  recurring: {
                    interval: tier.billingInterval === "YEAR" ? "YEAR" : "MONTH",
                    intervalCount: tier.intervalCount,
                  },
                },
                pricingPolicies: [
                  {
                    fixed: {
                      adjustmentType: "PRICE",
                      adjustmentValue: {
                        fixedValue: (tier.priceCents / 100).toFixed(2),
                      },
                    },
                  },
                ],
              })),
            },
            resources: {
              productIds: [productId],
            },
          },
        });

        const sellingPlanResult = await sellingPlanResponse.json();

        if (sellingPlanResult.data?.sellingPlanGroupCreate?.userErrors?.length > 0) {
          return json({ 
            error: sellingPlanResult.data.sellingPlanGroupCreate.userErrors.map((e: any) => e.message).join(", ") 
          }, { status: 400 });
        }

        const sellingPlanGroupId = sellingPlanResult.data?.sellingPlanGroupCreate?.sellingPlanGroup?.id;
        const sellingPlans = sellingPlanResult.data?.sellingPlanGroupCreate?.sellingPlanGroup?.sellingPlans?.edges || [];

        // Update shop and tiers with Shopify IDs
        await prisma.shop.update({
          where: { id: shopRecord.id },
          data: {
            membershipProductId: productId,
            sellingPlanGroupId,
          },
        });

        for (let i = 0; i < sellingPlans.length && i < tiers.length; i++) {
          await prisma.clubTier.update({
            where: { id: tiers[i].id },
            data: { sellingPlanId: sellingPlans[i].node.id },
          });
        }

        return json({ success: true, message: "Tiers synced to Shopify successfully!" });
      } catch (error) {
        console.error("Error syncing to Shopify:", error);
        return json({ 
          error: error instanceof Error ? error.message : "Failed to sync to Shopify" 
        }, { status: 500 });
      }
    }

    default:
      return json({ error: "Unknown action" }, { status: 400 });
  }
};

export default function TiersPage() {
  const { tiers, membershipProductId, sellingPlanGroupId } = useLoaderData<typeof loader>();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isLoading = navigation.state === "submitting";

  const [showModal, setShowModal] = useState(false);
  const [editingTier, setEditingTier] = useState<any>(null);
  const [formData, setFormData] = useState({
    name: "",
    priceCents: "",
    discountPercent: "",
    freeShippingMin: "",
    earlyAccess: false,
    exclusiveMerch: false,
  });

  const resetForm = useCallback(() => {
    setFormData({
      name: "",
      priceCents: "",
      discountPercent: "",
      freeShippingMin: "",
      earlyAccess: false,
      exclusiveMerch: false,
    });
    setEditingTier(null);
  }, []);

  const openCreateModal = useCallback(() => {
    resetForm();
    setShowModal(true);
  }, [resetForm]);

  const openEditModal = useCallback((tier: any) => {
    setEditingTier(tier);
    setFormData({
      name: tier.name,
      priceCents: (tier.priceCents / 100).toString(),
      discountPercent: tier.discountPercent.toString(),
      freeShippingMin: tier.freeShippingMin ? (tier.freeShippingMin / 100).toString() : "",
      earlyAccess: tier.earlyAccess,
      exclusiveMerch: tier.exclusiveMerch,
    });
    setShowModal(true);
  }, []);

  const handleSubmit = useCallback(() => {
    const data = new FormData();
    data.append("_action", editingTier ? "update_tier" : "create_tier");
    if (editingTier) {
      data.append("tierId", editingTier.id);
      data.append("isActive", editingTier.isActive.toString());
    }
    data.append("name", formData.name);
    data.append("priceCents", (parseFloat(formData.priceCents) * 100).toString());
    data.append("discountPercent", formData.discountPercent);
    data.append("freeShippingMin", formData.freeShippingMin ? (parseFloat(formData.freeShippingMin) * 100).toString() : "");
    data.append("earlyAccess", formData.earlyAccess.toString());
    data.append("exclusiveMerch", formData.exclusiveMerch.toString());
    
    submit(data, { method: "post" });
    setShowModal(false);
    resetForm();
  }, [formData, editingTier, submit, resetForm]);

  const handleDelete = useCallback((tierId: string) => {
    if (confirm("Are you sure you want to delete this tier?")) {
      const data = new FormData();
      data.append("_action", "delete_tier");
      data.append("tierId", tierId);
      submit(data, { method: "post" });
    }
  }, [submit]);

  const handleSync = useCallback(() => {
    const data = new FormData();
    data.append("_action", "sync_to_shopify");
    submit(data, { method: "post" });
  }, [submit]);

  return (
    <Page
      title="Club Tiers"
      primaryAction={{
        content: "Create Tier",
        onAction: openCreateModal,
      }}
      secondaryActions={[
        {
          content: "Sync to Shopify",
          onAction: handleSync,
          loading: isLoading,
          disabled: tiers.length === 0,
        },
      ]}
    >
      <BlockStack gap="500">
        {!sellingPlanGroupId && tiers.length > 0 && (
          <Banner
            title="Tiers not synced to Shopify"
            tone="warning"
            action={{ content: "Sync Now", onAction: handleSync }}
          >
            <p>
              Click "Sync to Shopify" to create the membership product and selling plans
              so customers can subscribe.
            </p>
          </Banner>
        )}

        {sellingPlanGroupId && (
          <Banner title="Tiers synced to Shopify" tone="success">
            <p>
              Your membership product and selling plans are active. Customers can now
              subscribe to your VIP Club!
            </p>
          </Banner>
        )}

        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between">
                  <Text as="h2" variant="headingMd">Membership Tiers</Text>
                  <Badge tone={tiers.length > 0 ? "success" : "attention"}>
                    {tiers.length} tier{tiers.length !== 1 ? "s" : ""}
                  </Badge>
                </InlineStack>

                {tiers.length > 0 ? (
                  <DataTable
                    columnContentTypes={["text", "numeric", "numeric", "text", "text"]}
                    headings={["Tier", "Price/mo", "Discount", "Perks", "Actions"]}
                    rows={tiers.map((tier: any) => [
                      <InlineStack gap="200" key={tier.id}>
                        <Text as="span" fontWeight="semibold">{tier.name}</Text>
                        {!tier.isActive && <Badge tone="critical">Inactive</Badge>}
                      </InlineStack>,
                      `$${(tier.priceCents / 100).toFixed(2)}`,
                      `${tier.discountPercent}%`,
                      [
                        tier.earlyAccess && "Early Access",
                        tier.exclusiveMerch && "Exclusive Merch",
                        tier.freeShippingMin !== null && `Free Ship $${(tier.freeShippingMin / 100).toFixed(0)}+`,
                      ].filter(Boolean).join(", ") || "None",
                      <InlineStack gap="200" key={`actions-${tier.id}`}>
                        <Button size="slim" onClick={() => openEditModal(tier)}>Edit</Button>
                        <Button size="slim" tone="critical" onClick={() => handleDelete(tier.id)}>Delete</Button>
                      </InlineStack>,
                    ])}
                  />
                ) : (
                  <Box padding="400">
                    <BlockStack gap="200" inlineAlign="center">
                      <Text as="p" tone="subdued">No tiers created yet.</Text>
                      <Button variant="primary" onClick={openCreateModal}>
                        Create Your First Tier
                      </Button>
                    </BlockStack>
                  </Box>
                )}
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>

        {/* Create/Edit Modal */}
        <Modal
          open={showModal}
          onClose={() => { setShowModal(false); resetForm(); }}
          title={editingTier ? "Edit Tier" : "Create New Tier"}
          primaryAction={{
            content: editingTier ? "Save Changes" : "Create Tier",
            onAction: handleSubmit,
            loading: isLoading,
          }}
          secondaryActions={[
            {
              content: "Cancel",
              onAction: () => { setShowModal(false); resetForm(); },
            },
          ]}
        >
          <Modal.Section>
            <BlockStack gap="400">
              <TextField
                label="Tier Name"
                value={formData.name}
                onChange={(value) => setFormData({ ...formData, name: value })}
                placeholder="e.g., Basic, Premium, VIP Elite"
                autoComplete="off"
              />

              <TextField
                label="Monthly Price ($)"
                type="number"
                value={formData.priceCents}
                onChange={(value) => setFormData({ ...formData, priceCents: value })}
                prefix="$"
                placeholder="25.00"
                autoComplete="off"
              />

              <TextField
                label="Member Discount (%)"
                type="number"
                value={formData.discountPercent}
                onChange={(value) => setFormData({ ...formData, discountPercent: value })}
                suffix="%"
                placeholder="20"
                helpText="Discount applied to all orders for members of this tier"
                autoComplete="off"
              />

              <TextField
                label="Free Shipping Minimum ($)"
                type="number"
                value={formData.freeShippingMin}
                onChange={(value) => setFormData({ ...formData, freeShippingMin: value })}
                prefix="$"
                placeholder="Leave empty for always free"
                helpText="Minimum order amount for free shipping. Leave empty for free shipping on all orders."
                autoComplete="off"
              />

              <Divider />

              <BlockStack gap="200">
                <Text as="h3" variant="headingSm">Additional Perks</Text>
                <Checkbox
                  label="Early Access to Drops"
                  checked={formData.earlyAccess}
                  onChange={(value) => setFormData({ ...formData, earlyAccess: value })}
                  helpText="Members get early access to new product releases"
                />
                <Checkbox
                  label="Exclusive Merch Access"
                  checked={formData.exclusiveMerch}
                  onChange={(value) => setFormData({ ...formData, exclusiveMerch: value })}
                  helpText="Members can access exclusive/members-only products"
                />
              </BlockStack>
            </BlockStack>
          </Modal.Section>
        </Modal>
      </BlockStack>
    </Page>
  );
}
