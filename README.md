# VIP Club Manager - Shopify App

A production-ready Shopify app for creating paid membership clubs with recurring billing, exclusive perks, and automated member management.

## 🌟 Features

- **Membership Tiers**: Create multiple tiers (Basic, Premium, VIP Elite) with different pricing and benefits
- **Recurring Billing**: Native Shopify Subscriptions API (Selling Plans) for seamless recurring payments
- **Checkout Integration**: Pre-checked opt-in checkbox during checkout
- **Post-Purchase Upsell**: One-click membership signup after order completion
- **Automatic Perks**: Customer tags for discounts, early access, and exclusive products
- **Merchant Dashboard**: Embedded admin UI with MRR analytics, member management, and churn tracking
- **Platform Monetization**: 20% revenue share via Shopify App Billing API

## 🛠 Tech Stack

- **Framework**: Remix (Node.js)
- **UI**: Shopify Polaris
- **Database**: Prisma + PostgreSQL (or SQLite for MVP)
- **API**: Shopify GraphQL Admin API (2025-01)
- **Extensions**: Checkout UI Extension, Post-Purchase Extension
- **Authentication**: Shopify App Bridge + Session Tokens

## 📁 Project Structure

```
vip-club-manager/
├── app/
│   ├── routes/
│   │   ├── app._index.tsx      # Dashboard
│   │   ├── app.tiers.tsx       # Tier management
│   │   ├── app.members.tsx     # Member list
│   │   ├── app.analytics.tsx   # Analytics
│   │   ├── app.settings.tsx    # Settings
│   │   └── webhooks.tsx        # Webhook handler
│   ├── services/
│   │   ├── billing.server.ts   # App billing logic
│   │   ├── subscription.server.ts
│   │   └── webhook-handlers.server.ts
│   ├── graphql/
│   │   ├── queries.ts
│   │   └── mutations.ts
│   ├── shopify.server.ts       # Shopify client
│   └── db.server.ts            # Prisma client
├── extensions/
│   ├── checkout-ui/            # Checkout opt-in checkbox
│   └── post-purchase/          # One-click upsell
├── prisma/
│   └── schema.prisma           # Database schema
├── shopify.app.toml            # Shopify app config
└── package.json
```

## 🚀 Getting Started

### Prerequisites

- Node.js 18+
- npm or yarn
- Shopify Partner account
- Development store

### Installation

1. **Clone and install dependencies**:
   ```bash
   cd "shopify club app"
   npm install
   ```

2. **Set up environment variables**:
   ```bash
   cp env.example .env
   # Edit .env with your Shopify app credentials
   ```

3. **Set up the database**:
   ```bash
   # For PostgreSQL:
   npx prisma migrate dev --name init
   
   # For SQLite (development):
   # Update DATABASE_URL in .env to: file:./dev.db
   npx prisma migrate dev --name init
   ```

4. **Connect to Shopify**:
   ```bash
   npm run shopify app config link
   ```

5. **Start development**:
   ```bash
   npm run dev
   ```

### Shopify Partner Dashboard Setup

1. Create a new app in your [Shopify Partners Dashboard](https://partners.shopify.com)
2. Request access to protected scopes:
   - `write_own_subscription_contracts`
   - `read_customer_payment_methods`
   - `write_purchase_options`
3. Configure app URLs and redirect URLs
4. Install the app on your development store

## 📋 Configuration

### Environment Variables

| Variable | Description |
|----------|-------------|
| `SHOPIFY_API_KEY` | Your app's API key |
| `SHOPIFY_API_SECRET` | Your app's API secret |
| `SHOPIFY_APP_URL` | Your app's public URL |
| `DATABASE_URL` | PostgreSQL connection string |
| `SESSION_SECRET` | Random string for session encryption |
| `PLATFORM_FEE_PERCENT` | Platform fee percentage (default: 20) |
| `MAX_CHARGEBACK_RATE` | Chargeback threshold (default: 1.5) |

### Scopes Required

```
read_products, write_products
read_customers, write_customers
read_orders, write_orders
read_discounts, write_discounts
read_customer_payment_methods
write_own_subscription_contracts
read_own_subscription_contracts
read_all_subscription_contracts
write_purchase_options, read_purchase_options
```

## 💰 Billing Model

VIP Club Manager uses a **20% revenue share** model:

- **Base Fee**: $0/month
- **Usage Fee**: 20% of membership MRR, billed monthly via Shopify
- **Cap**: $10,000/month maximum

The platform fee is calculated from active subscription revenue and reported to Shopify's App Billing API as a usage charge.

## 🔌 Webhooks

The app subscribes to these webhooks:

| Topic | Purpose |
|-------|---------|
| `APP_UNINSTALLED` | Clean up shop data |
| `SUBSCRIPTION_CONTRACTS_CREATE` | Tag new members |
| `SUBSCRIPTION_CONTRACTS_UPDATE` | Handle cancellations/pauses |
| `ORDERS_CREATE` | Track checkout opt-ins |
| `CUSTOMERS_UPDATE` | Sync customer data |

## 🎨 Extensions

### Checkout UI Extension
- Renders a pre-checked checkbox during checkout
- Stores opt-in preference as order attribute
- Configurable tier name, price, and benefits

### Post-Purchase Extension
- Shows one-click upsell after order completion
- Creates subscription using saved payment method
- Fallback to email signup if declined

## 📊 Analytics

The dashboard tracks:
- **MRR**: Monthly recurring revenue from all tiers
- **Churn Rate**: Percentage of cancellations
- **Growth Rate**: Month-over-month member growth
- **Tier Breakdown**: Revenue distribution by tier
- **Chargeback Rate**: Payment failure monitoring

## ⚠️ Important Notes

### Limitations

1. **Checkout UI Extensions**: Full checkout customization requires Shopify Plus on some surfaces
2. **Post-Purchase Subscriptions**: Requires customer payment method to be vaulted
3. **App Billing**: Cannot directly charge percentage; uses usage-based approximation
4. **Selling Plans**: Deleted 48 hours after app uninstall

### Compliance

- **PCI Compliant**: No card data stored; all payments via Shopify
- **GDPR Ready**: Customer data tied to Shopify's data handling
- **Transparent Pricing**: Revenue share disclosed in app listing

### App Store Submission Tips

1. Clearly disclose "20% revenue share on club memberships"
2. Provide screenshots of merchant dashboard and checkout flow
3. Include privacy policy and support contact
4. Test thoroughly on both Plus and non-Plus stores
5. Demonstrate cancellation and refund flows

## 🧪 Testing

### Development Store Testing

1. Create test products and tiers
2. Use Shopify's test payment gateway
3. Simulate subscription lifecycle (create, charge, cancel)
4. Test webhook handling with ngrok

### Checklist

- [ ] Tier creation and Shopify sync
- [ ] Checkout opt-in checkbox appears
- [ ] Post-purchase upsell displays
- [ ] Subscription contract created
- [ ] Customer tagged correctly
- [ ] Tags removed on cancellation
- [ ] App billing charges recorded
- [ ] Chargeback monitoring works

## 📄 License

Proprietary - All rights reserved

## 🤝 Support

For support, contact: support@vipclubmanager.com

---

Built with ❤️ for Shopify merchants
