/**
 * VIP Club Manager - Post-Purchase Extension
 * One-click upsell for VIP Club membership after checkout
 */

import {
  reactExtension,
  useApi,
  useSettings,
  BlockStack,
  Button,
  Heading,
  Text,
  Image,
  View,
  InlineStack,
  Divider,
  Banner,
} from "@shopify/ui-extensions-react/checkout";
import { useState, useEffect } from "react";

// Post-purchase render target
export default reactExtension("purchase.post_purchase.render", () => (
  <VIPClubUpsell />
));

interface PostPurchaseApi {
  inputData: {
    initialPurchase: {
      referenceId: string;
      customerId?: string;
      destinationCountryCode?: string;
    };
    shop: {
      domain: string;
      id: string;
    };
    token: string;
  };
  storage: {
    read: (key: string) => Promise<string | null>;
    write: (key: string, value: string) => Promise<void>;
  };
  done: () => void;
}

function VIPClubUpsell() {
  const api = useApi<PostPurchaseApi>();
  const settings = useSettings();
  
  // Settings from merchant configuration
  const clubName = (settings.club_name as string) || "VIP Club";
  const tierPrice = (settings.tier_price as string) || "$25/month";
  const benefitsText = (settings.benefits_list as string) || "20% off all orders\nFree shipping\nEarly access to drops\nExclusive merch";
  const benefits = benefitsText.split("\n").filter(b => b.trim());

  // State
  const [loading, setLoading] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOffer, setShowOffer] = useState(false);

  // Check if customer opted in during checkout
  useEffect(() => {
    const checkOptIn = async () => {
      try {
        // Check storage for opt-in status from checkout
        const optInStatus = await api.storage.read("vip_club_opt_in");
        
        // Show offer if they opted in during checkout, or always show as upsell
        // For now, always show the offer
        setShowOffer(true);
      } catch (err) {
        // If we can't read storage, still show the offer
        setShowOffer(true);
      }
    };
    checkOptIn();
  }, [api.storage]);

  // Handle accept - create subscription
  const handleAccept = async () => {
    setLoading(true);
    setError(null);

    try {
      const { inputData } = api;
      
      // Call our backend API to create the subscription contract
      const response = await fetch(
        `https://${inputData.shop.domain}/apps/vip-club/api/subscription/create`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${inputData.token}`,
          },
          body: JSON.stringify({
            shopDomain: inputData.shop.domain,
            customerId: inputData.initialPurchase.customerId,
            referenceId: inputData.initialPurchase.referenceId,
            action: "create_subscription",
          }),
        }
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || "Failed to create subscription");
      }

      const result = await response.json();
      
      if (result.success) {
        setAccepted(true);
        // Store acceptance for tracking
        await api.storage.write("vip_subscription_created", "true");
      } else {
        throw new Error(result.message || "Subscription creation failed");
      }
    } catch (err) {
      console.error("Error creating subscription:", err);
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Handle decline
  const handleDecline = async () => {
    setDeclined(true);
    await api.storage.write("vip_subscription_declined", "true");
    
    // Close the post-purchase UI after a short delay
    setTimeout(() => {
      api.done();
    }, 2000);
  };

  // Handle done/close
  const handleDone = () => {
    api.done();
  };

  // Don't show if not eligible
  if (!showOffer) {
    return null;
  }

  // Success state
  if (accepted) {
    return (
      <BlockStack spacing="loose" padding="base">
        <Banner status="success" title="Welcome to the Club! 🎉">
          <Text>
            Your {clubName} membership is now active. You'll receive a confirmation email shortly.
          </Text>
        </Banner>
        
        <BlockStack spacing="tight">
          <Heading level={2}>Your VIP Benefits Are Now Active:</Heading>
          {benefits.map((benefit, index) => (
            <InlineStack key={index} spacing="tight" blockAlignment="center">
              <Text>✓</Text>
              <Text>{benefit}</Text>
            </InlineStack>
          ))}
        </BlockStack>

        <Button onPress={handleDone}>Continue Shopping</Button>
      </BlockStack>
    );
  }

  // Declined state
  if (declined) {
    return (
      <BlockStack spacing="loose" padding="base">
        <Heading level={2}>No problem!</Heading>
        <Text>
          You can always join {clubName} later from your account page or our website.
        </Text>
        <Text appearance="subdued" size="small">
          We'll send you an email with a special offer to join.
        </Text>
      </BlockStack>
    );
  }

  // Main offer UI
  return (
    <BlockStack spacing="loose" padding="base">
      {/* Header */}
      <BlockStack spacing="tight">
        <Heading level={1}>🌟 One More Thing...</Heading>
        <Text size="large" emphasis="bold">
          Complete Your {clubName} Membership
        </Text>
      </BlockStack>

      <Divider />

      {/* Offer Details */}
      <BlockStack spacing="base">
        <Text>
          You're just one click away from unlocking exclusive perks!
        </Text>

        {/* Benefits List */}
        <BlockStack spacing="tight">
          <Text emphasis="bold">As a {clubName} member, you'll get:</Text>
          {benefits.map((benefit, index) => (
            <InlineStack key={index} spacing="tight" blockAlignment="center">
              <Text>✓</Text>
              <Text>{benefit}</Text>
            </InlineStack>
          ))}
        </BlockStack>

        {/* Price */}
        <View padding="base" border="base" cornerRadius="base">
          <BlockStack spacing="extraTight">
            <Text emphasis="bold" size="large">
              Only {tierPrice}
            </Text>
            <Text appearance="subdued" size="small">
              Cancel anytime. No commitment required.
            </Text>
          </BlockStack>
        </View>
      </BlockStack>

      {/* Error Banner */}
      {error && (
        <Banner status="critical" title="Oops!">
          <Text>{error}</Text>
        </Banner>
      )}

      {/* Action Buttons */}
      <BlockStack spacing="tight">
        <Button
          kind="primary"
          onPress={handleAccept}
          loading={loading}
          disabled={loading}
        >
          Yes, Join {clubName} Now! 🎉
        </Button>
        
        <Button
          kind="secondary"
          onPress={handleDecline}
          disabled={loading}
        >
          No thanks, maybe later
        </Button>
      </BlockStack>

      {/* Trust Badge */}
      <Text appearance="subdued" size="small" alignment="center">
        🔒 Secure checkout • Uses your saved payment method • Cancel anytime
      </Text>
    </BlockStack>
  );
}
