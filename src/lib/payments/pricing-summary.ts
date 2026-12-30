export interface HistoricalOrderItemInput {
  courseTitle: string;
  deliveryType?: string | null;
  unitPrice: number;
  discountAmount: number;
  finalPrice: number;
}

export interface AuthoritativePricingInput {
  orderBasePrice: number;
  orderCouponDiscount: number;
  couponCode: string | null;
  orderTotalAmount: number;
  capturedPaymentAmount: number | null;
  currency: string;
  /** Pass actual rows from public.order_items; empty array when unavailable. */
  orderItems: HistoricalOrderItemInput[];
}

export interface AuthoritativePricingSummary {
  currency: string;
  hasItemizedPricing: boolean;
  /** Sum of historical order_items.unit_price; null when order_items is absent. */
  originalMrpTotal: number | null;
  /** Sum of historical order_items.discount_amount; null when order_items is absent. */
  courseDiscountTotal: number | null;
  /** Sum of order_items.final_price when itemized, else order.base_price. */
  subtotalAfterCourseDiscount: number;
  couponCode: string | null;
  couponDiscount: number;
  /** Course discount (if known) + coupon discount. */
  totalDiscount: number;
  /** Authoritative order.total_amount. */
  finalPayableAmount: number;
  /** Authoritative payments.amount when captured; null if payment row lacks amount. */
  capturedPaymentAmount: number | null;
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Computes an authoritative historical pricing summary strictly from snapshot
 * columns on orders, order_items, and payments. Never queries current course prices
 * and never invents missing MRP/discount values.
 */
export function computeAuthoritativePricingSummary(
  input: AuthoritativePricingInput
): AuthoritativePricingSummary {
  const currency = (input.currency || 'INR').toUpperCase();
  const hasItemizedPricing = input.orderItems.length > 0;

  let originalMrpTotal: number | null = null;
  let courseDiscountTotal: number | null = null;
  let subtotalAfterCourseDiscount = roundMoney(input.orderBasePrice);

  if (hasItemizedPricing) {
    originalMrpTotal = roundMoney(
      input.orderItems.reduce((sum, it) => sum + Number(it.unitPrice || 0), 0)
    );
    courseDiscountTotal = roundMoney(
      input.orderItems.reduce((sum, it) => sum + Number(it.discountAmount || 0), 0)
    );
    subtotalAfterCourseDiscount = roundMoney(
      input.orderItems.reduce((sum, it) => sum + Number(it.finalPrice || 0), 0)
    );
  }

  const couponCode = input.couponCode?.trim() || null;
  const couponDiscount = roundMoney(Math.max(0, Number(input.orderCouponDiscount || 0)));
  const totalDiscount = roundMoney((courseDiscountTotal ?? 0) + couponDiscount);
  const finalPayableAmount = roundMoney(Number(input.orderTotalAmount || 0));
  const capturedPaymentAmount =
    input.capturedPaymentAmount != null && Number.isFinite(Number(input.capturedPaymentAmount))
      ? roundMoney(Number(input.capturedPaymentAmount))
      : null;

  return {
    currency,
    hasItemizedPricing,
    originalMrpTotal,
    courseDiscountTotal,
    subtotalAfterCourseDiscount,
    couponCode,
    couponDiscount,
    totalDiscount,
    finalPayableAmount,
    capturedPaymentAmount,
  };
}
