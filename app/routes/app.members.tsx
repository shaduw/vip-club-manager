/**
 * VIP Club Manager - Members Management
 * View and manage club members
 */

import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useSearchParams } from "@remix-run/react";
import {
  Page,
  Layout,
  Card,
  BlockStack,
  InlineStack,
  Text,
  Badge,
  DataTable,
  Filters,
  ChoiceList,
  Pagination,
  EmptyState,
  Button,
} from "@shopify/polaris";
import { useState, useCallback } from "react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

const PAGE_SIZE = 20;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  
  const page = parseInt(url.searchParams.get("page") || "1");
  const status = url.searchParams.get("status") || "all";
  const tierId = url.searchParams.get("tier") || "all";
  const search = url.searchParams.get("search") || "";

  const shopRecord = await prisma.shop.findUnique({
    where: { shopDomain: shop },
    include: {
      tiers: { orderBy: { position: "asc" } },
    },
  });

  if (!shopRecord) {
    return json({ members: [], tiers: [], total: 0, page: 1, pageSize: PAGE_SIZE });
  }

  // Build where clause
  const where: any = {
    shopId: shopRecord.id,
  };

  if (status !== "all") {
    where.status = status;
  }

  if (tierId !== "all") {
    where.tierId = tierId;
  }

  if (search) {
    where.OR = [
      { customerEmail: { contains: search, mode: "insensitive" } },
      { customerId: { contains: search } },
    ];
  }

  // Get total count
  const total = await prisma.member.count({ where });

  // Get paginated members
  const members = await prisma.member.findMany({
    where,
    include: { tier: true },
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  return json({
    members: members.map((m) => ({
      id: m.id,
      customerId: m.customerId,
      email: m.customerEmail || "Unknown",
      tier: m.tier.name,
      tierId: m.tierId,
      status: m.status,
      startedAt: m.startedAt.toISOString(),
      nextBillingDate: m.nextBillingDate?.toISOString() || null,
      totalPaid: m.totalPaid / 100,
      tagsApplied: m.tagsApplied,
    })),
    tiers: shopRecord.tiers.map((t) => ({
      id: t.id,
      name: t.name,
    })),
    total,
    page,
    pageSize: PAGE_SIZE,
  });
};

export default function MembersPage() {
  const { members, tiers, total, page, pageSize } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  
  const [statusFilter, setStatusFilter] = useState<string[]>(
    searchParams.get("status") ? [searchParams.get("status")!] : []
  );
  const [tierFilter, setTierFilter] = useState<string[]>(
    searchParams.get("tier") ? [searchParams.get("tier")!] : []
  );
  const [searchValue, setSearchValue] = useState(searchParams.get("search") || "");

  const totalPages = Math.ceil(total / pageSize);

  const handleStatusChange = useCallback((value: string[]) => {
    setStatusFilter(value);
    const params = new URLSearchParams(searchParams);
    if (value.length > 0) {
      params.set("status", value[0]);
    } else {
      params.delete("status");
    }
    params.set("page", "1");
    setSearchParams(params);
  }, [searchParams, setSearchParams]);

  const handleTierChange = useCallback((value: string[]) => {
    setTierFilter(value);
    const params = new URLSearchParams(searchParams);
    if (value.length > 0) {
      params.set("tier", value[0]);
    } else {
      params.delete("tier");
    }
    params.set("page", "1");
    setSearchParams(params);
  }, [searchParams, setSearchParams]);

  const handleSearchChange = useCallback((value: string) => {
    setSearchValue(value);
  }, []);

  const handleSearchSubmit = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    if (searchValue) {
      params.set("search", searchValue);
    } else {
      params.delete("search");
    }
    params.set("page", "1");
    setSearchParams(params);
  }, [searchValue, searchParams, setSearchParams]);

  const handleClearAll = useCallback(() => {
    setStatusFilter([]);
    setTierFilter([]);
    setSearchValue("");
    setSearchParams(new URLSearchParams());
  }, [setSearchParams]);

  const handlePageChange = useCallback((newPage: number) => {
    const params = new URLSearchParams(searchParams);
    params.set("page", newPage.toString());
    setSearchParams(params);
  }, [searchParams, setSearchParams]);

  const filters = [
    {
      key: "status",
      label: "Status",
      filter: (
        <ChoiceList
          title="Status"
          titleHidden
          choices={[
            { label: "Active", value: "ACTIVE" },
            { label: "Paused", value: "PAUSED" },
            { label: "Cancelled", value: "CANCELLED" },
            { label: "Past Due", value: "PAST_DUE" },
            { label: "Expired", value: "EXPIRED" },
          ]}
          selected={statusFilter}
          onChange={handleStatusChange}
        />
      ),
      shortcut: true,
    },
    {
      key: "tier",
      label: "Tier",
      filter: (
        <ChoiceList
          title="Tier"
          titleHidden
          choices={tiers.map((t) => ({ label: t.name, value: t.id }))}
          selected={tierFilter}
          onChange={handleTierChange}
        />
      ),
      shortcut: true,
    },
  ];

  const appliedFilters = [
    ...(statusFilter.length > 0
      ? [{ key: "status", label: `Status: ${statusFilter[0]}`, onRemove: () => handleStatusChange([]) }]
      : []),
    ...(tierFilter.length > 0
      ? [{ key: "tier", label: `Tier: ${tiers.find(t => t.id === tierFilter[0])?.name}`, onRemove: () => handleTierChange([]) }]
      : []),
  ];

  const getStatusBadge = (status: string) => {
    const tones: Record<string, "success" | "warning" | "critical" | "info"> = {
      ACTIVE: "success",
      PAUSED: "warning",
      CANCELLED: "critical",
      PAST_DUE: "critical",
      EXPIRED: "info",
    };
    return <Badge tone={tones[status] || "info"}>{status}</Badge>;
  };

  return (
    <Page title="Members">
      <Layout>
        <Layout.Section>
          <Card>
            <BlockStack gap="400">
              <Filters
                queryValue={searchValue}
                queryPlaceholder="Search by email..."
                onQueryChange={handleSearchChange}
                onQueryClear={() => { setSearchValue(""); handleSearchSubmit(); }}
                onClearAll={handleClearAll}
                filters={filters}
                appliedFilters={appliedFilters}
              >
                <Button onClick={handleSearchSubmit}>Search</Button>
              </Filters>

              {members.length > 0 ? (
                <>
                  <DataTable
                    columnContentTypes={["text", "text", "text", "text", "numeric", "text"]}
                    headings={["Email", "Tier", "Status", "Joined", "Total Paid", "Next Billing"]}
                    rows={members.map((m) => [
                      m.email,
                      m.tier,
                      getStatusBadge(m.status),
                      new Date(m.startedAt).toLocaleDateString(),
                      `$${m.totalPaid.toFixed(2)}`,
                      m.nextBillingDate
                        ? new Date(m.nextBillingDate).toLocaleDateString()
                        : "-",
                    ])}
                    footerContent={`Showing ${members.length} of ${total} members`}
                  />

                  {totalPages > 1 && (
                    <InlineStack align="center">
                      <Pagination
                        hasPrevious={page > 1}
                        hasNext={page < totalPages}
                        onPrevious={() => handlePageChange(page - 1)}
                        onNext={() => handlePageChange(page + 1)}
                      />
                    </InlineStack>
                  )}
                </>
              ) : (
                <EmptyState
                  heading="No members found"
                  image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
                >
                  <p>
                    {searchValue || statusFilter.length > 0 || tierFilter.length > 0
                      ? "Try adjusting your filters or search query."
                      : "Members will appear here when customers subscribe to your VIP Club."}
                  </p>
                </EmptyState>
              )}
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
