/**
 * VIP Club Manager - GraphQL Queries
 * Read operations for Shopify Admin API
 */

// ============================================================================
// CUSTOMER QUERIES
// ============================================================================

export const GET_CUSTOMER = `
  query getCustomer($id: ID!) {
    customer(id: $id) {
      id
      email
      firstName
      lastName
      tags
      metafields(first: 10, namespace: "vip_club") {
        edges {
          node {
            key
            value
          }
        }
      }
    }
  }
`;

export const GET_CUSTOMER_BY_EMAIL = `
  query getCustomerByEmail($email: String!) {
    customers(first: 1, query: $email) {
      edges {
        node {
          id
          email
          firstName
          lastName
          tags
        }
      }
    }
  }
`;

// ============================================================================
// PRODUCT QUERIES
// ============================================================================

export const GET_PRODUCT = `
  query getProduct($id: ID!) {
    product(id: $id) {
      id
      title
      handle
      status
      variants(first: 50) {
        edges {
          node {
            id
            title
            price
            sku
          }
        }
      }
      sellingPlanGroups(first: 10) {
        edges {
          node {
            id
            name
            sellingPlans(first: 20) {
              edges {
                node {
                  id
                  name
                }
              }
            }
          }
        }
      }
    }
  }
`;

export const GET_PRODUCTS = `
  query getProducts($first: Int!, $query: String) {
    products(first: $first, query: $query) {
      edges {
        node {
          id
          title
          handle
          status
          featuredImage {
            url
          }
        }
      }
    }
  }
`;

// ============================================================================
// SELLING PLAN QUERIES
// ============================================================================

export const GET_SELLING_PLAN_GROUP = `
  query getSellingPlanGroup($id: ID!) {
    sellingPlanGroup(id: $id) {
      id
      name
      merchantCode
      options
      sellingPlans(first: 20) {
        edges {
          node {
            id
            name
            description
            options
            position
            billingPolicy {
              ... on SellingPlanRecurringBillingPolicy {
                interval
                intervalCount
                minCycles
                maxCycles
              }
            }
            deliveryPolicy {
              ... on SellingPlanRecurringDeliveryPolicy {
                interval
                intervalCount
              }
            }
            pricingPolicies {
              ... on SellingPlanFixedPricingPolicy {
                adjustmentType
                adjustmentValue {
                  ... on SellingPlanPricingPolicyPercentageValue {
                    percentage
                  }
                  ... on MoneyV2 {
                    amount
                    currencyCode
                  }
                }
              }
            }
          }
        }
      }
      products(first: 10) {
        edges {
          node {
            id
            title
          }
        }
      }
    }
  }
`;

export const GET_SELLING_PLAN_GROUPS = `
  query getSellingPlanGroups($first: Int!) {
    sellingPlanGroups(first: $first) {
      edges {
        node {
          id
          name
          merchantCode
          sellingPlans(first: 10) {
            edges {
              node {
                id
                name
              }
            }
          }
        }
      }
    }
  }
`;

// ============================================================================
// SUBSCRIPTION CONTRACT QUERIES
// ============================================================================

export const GET_SUBSCRIPTION_CONTRACT = `
  query getSubscriptionContract($id: ID!) {
    subscriptionContract(id: $id) {
      id
      status
      createdAt
      nextBillingDate
      customer {
        id
        email
        firstName
        lastName
      }
      customerPaymentMethod {
        id
      }
      lines(first: 10) {
        edges {
          node {
            id
            title
            quantity
            currentPrice {
              amount
              currencyCode
            }
            sellingPlanId
            sellingPlanName
          }
        }
      }
      billingPolicy {
        interval
        intervalCount
        minCycles
        maxCycles
      }
    }
  }
`;

export const GET_SUBSCRIPTION_CONTRACTS = `
  query getSubscriptionContracts($first: Int!, $query: String) {
    subscriptionContracts(first: $first, query: $query) {
      edges {
        node {
          id
          status
          createdAt
          nextBillingDate
          customer {
            id
            email
          }
          lines(first: 5) {
            edges {
              node {
                title
                currentPrice {
                  amount
                  currencyCode
                }
              }
            }
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

// ============================================================================
// APP BILLING QUERIES
// ============================================================================

export const GET_CURRENT_APP_INSTALLATION = `
  query getCurrentAppInstallation {
    currentAppInstallation {
      id
      activeSubscriptions {
        id
        name
        status
        createdAt
        currentPeriodEnd
        lineItems {
          id
          plan {
            pricingDetails {
              ... on AppRecurringPricing {
                interval
                price {
                  amount
                  currencyCode
                }
              }
              ... on AppUsagePricing {
                cappedAmount {
                  amount
                  currencyCode
                }
                balanceUsed {
                  amount
                  currencyCode
                }
                terms
              }
            }
          }
        }
      }
    }
  }
`;

// ============================================================================
// SHOP QUERIES
// ============================================================================

export const GET_SHOP = `
  query getShop {
    shop {
      id
      name
      email
      primaryDomain {
        url
      }
      currencyCode
      billingAddress {
        country
      }
    }
  }
`;

// ============================================================================
// ORDER QUERIES
// ============================================================================

export const GET_ORDER = `
  query getOrder($id: ID!) {
    order(id: $id) {
      id
      name
      email
      createdAt
      totalPriceSet {
        shopMoney {
          amount
          currencyCode
        }
      }
      customer {
        id
        email
      }
      customAttributes {
        key
        value
      }
    }
  }
`;

// ============================================================================
// DISCOUNT QUERIES
// ============================================================================

export const GET_DISCOUNT_CODES = `
  query getDiscountCodes($first: Int!) {
    codeDiscountNodes(first: $first) {
      edges {
        node {
          id
          codeDiscount {
            ... on DiscountCodeBasic {
              title
              status
              codes(first: 5) {
                edges {
                  node {
                    code
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;
