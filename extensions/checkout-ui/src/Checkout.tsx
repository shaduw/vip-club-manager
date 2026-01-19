/**
 * VIP Club Manager - Checkout UI Extension
 * Pre-checked checkbox for VIP Club opt-in during checkout
 */

import {
  reactExtension,
  Checkbox,
  BlockStack,
  Text,
  Banner,
  useSettings,
  useApplyAttributeChange,
  useAttributeValues,
  useExtensionCapability,
  useBuyerJourneyIntercept,
} from "@shopify/ui-extensions-react/checkout";
import { useState, useEffect, useCallback } from "react";

// Extension target - renders in checkout block
export default reactExtension("purchase.checkout.block.render", () => (
  <VIPClubOptIn />
));

function VIPClubOptIn() {
  // Get settings configured by merchant
  const settings = useSettings();
  const tierName = settings.tier_name as string || "VIP Club";
  const tierPrice = settings.tier_price as string || "$25/month";
  const discountPercent = settings.discount_percent as number || 20;
  const defaultChecked = settings.default_checked as boolean ?? true;

  // State for checkbox
  const [isChecked, setIsChecked] = useState(defaultChecked);
  const [hasInteracted, setHasInteracted] = useState(false);

  // Apply attribute change to order
  const applyAttributeChange = useApplyAttributeChange();
  
  // Check if we can access attributes
  const canBlockProgress = useExtensionCapability("block_progress");

  // Get current attribute values
  const [vipOptIn] = useAttributeValues(["vip_club_opt_in"]);

  // Initialize from existing attribute if present
  useEffect(() => {
    if (vipOptIn !== undefined && !hasInteracted) {
      setIsChecked(vipOptIn === "true");
    }
  }, [vipOptIn, hasInteracted]);

  // Handle checkbox change
  const handleChange = useCallback(async (checked: boolean) => {
    setIsChecked(checked);
    setHasInteracted(true);

    // Update order attribute
    const result = await applyAttributeChange({
      type: "updateAttribute",
      key: "vip_club_opt_in",
      value: checked ? "true" : "false",
    });

    if (result.type === "error") {
      console.error("Failed to update VIP opt-in attribute:", result.message);
    }
  }, [applyAttributeChange]);

  // Set initial attribute on mount
  useEffect(() => {
    const initializeAttribute = async () => {
      if (vipOptIn === undefined) {
        await applyAttributeChange({
          type: "updateAttribute",
          key: "vip_club_opt_in",
          value: defaultChecked ? "true" : "false",
        });
      }
    };
    initializeAttribute();
  }, []);

  return (
    <BlockStack spacing="tight">
      <Banner status="info" title={`Join ${tierName}!`}>
        <BlockStack spacing="extraTight">
          <Text>
            Get {discountPercent}% off all orders, early access to drops, and free shipping!
          </Text>
        </BlockStack>
      </Banner>

      <Checkbox
        id="vip-club-opt-in"
        name="vip_club_opt_in"
        checked={isChecked}
        onChange={handleChange}
      >
        <BlockStack spacing="none">
          <Text emphasis="bold">
            Yes, I want to join {tierName} for {tierPrice}
          </Text>
          <Text appearance="subdued" size="small">
            Uncheck to opt out. You can cancel anytime.
          </Text>
        </BlockStack>
      </Checkbox>

      {isChecked && (
        <Text appearance="subdued" size="small">
          ✓ After checkout, you'll confirm your membership with one click.
        </Text>
      )}
    </BlockStack>
  );
}
