import crypto from 'node:crypto';
import { getPool, withTransaction } from '@/lib/db/postgres';
import {
  createGatewayOrder,
  fetchGatewayOrderPayments,
  fetchGatewayPayment,
  getRazorpayConfig,
  toPaise,
  verifyRazorpayPaymentSignature,
} from './razorpay';
import {
  consumeCouponReservationOnCapture,
  reserveCouponForOrder,
} from './coupon-reservations';

function requirePool() {
  const pool = getPool();
  if (!pool) throw new Error('PostgreSQL connection pool is not configured.');
  return pool;
}

export type PaymentAttemptStatus =
  | 'created'
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export type SupportCategory =
  | 'amount_deducted_not_confirmed'
  | 'payment_failed'
  | 'duplicate_payment'
  | 'receipt_missing'
  | 'refund_not_received'
  | 'other';

export interface QuotedOrderItem {
  courseId: string;
  courseTitle: string;
  courseSlug: string;
  deliveryType: string;
  unitPrice: number;
  discountAmount: number;
  finalPrice: number;
}

export interface OrderQuoteResult {
  items: QuotedOrderItem[];
  subtotal: number;
  couponCode: string | null;
  couponDiscount: number;
  totalAmount: number;
}

export async function quoteCheckoutOrder(
  courseIds: string[],
  couponCodeInput?: string
): Promise<OrderQuoteResult> {
  const pool = requirePool();
  const uniqueCourseIds = Array.from(new Set(courseIds.filter(Boolean)));
  if (uniqueCourseIds.length === 0) {
    throw new Error('Select at least one course to proceed.');
  }

  const courseRes = await pool.query<{
    id: string;
    slug: string;
    title: string;
    delivery_type: string;
    price: string;
    regular_price: string | null;
    selling_price: string | null;
    discount_price: string | null;
    discount_enabled: boolean | null;
    is_published: boolean;
  }>(
    `SELECT id, slug, title, delivery_type::text AS delivery_type, price, regular_price, selling_price, discount_price, discount_enabled, is_published
     FROM public.courses
     WHERE id = ANY($1::varchar[]) AND is_published = true`,
    [uniqueCourseIds]
  );

  if (courseRes.rows.length !== uniqueCourseIds.length) {
    throw new Error('One or more selected courses are unavailable or unpublished.');
  }

  const items: QuotedOrderItem[] = courseRes.rows.map((c) => {
    const base = Number(c.regular_price ?? c.price);
    const effective =
      c.discount_enabled && c.discount_price !== null
        ? Number(c.discount_price)
        : Number(c.selling_price ?? c.price);
    const unitPrice = Math.max(0, Math.round(base));
    const finalPrice = Math.max(0, Math.round(effective));
    return {
      courseId: c.id,
      courseTitle: c.title,
      courseSlug: c.slug,
      deliveryType: c.delivery_type,
      unitPrice: Math.max(unitPrice, finalPrice),
      discountAmount: Math.max(0, unitPrice - finalPrice),
      finalPrice,
    };
  });

  const subtotal = items.reduce((sum, it) => sum + it.finalPrice, 0);
  let couponDiscount = 0;
  let appliedCouponCode: string | null = null;

  const cleanCode = couponCodeInput?.trim().toUpperCase();
  if (cleanCode) {
    const coupRes = await pool.query<{
      code: string;
      discount_type: string;
      discount_value: string;
      max_discount_amount: string | null;
      min_order_amount: string | null;
      is_active: boolean;
      expires_at: Date | null;
      usage_count: number;
      max_uses: number | null;
    }>(
      `SELECT code, discount_type, discount_value, max_discount_amount, min_order_amount, is_active, expires_at, usage_count, max_uses
       FROM public.coupons
       WHERE UPPER(code) = $1 AND is_active = true
       LIMIT 1`,
      [cleanCode]
    );

    const coupon = coupRes.rows[0];
    if (!coupon) {
      throw new Error('Invalid or inactive coupon code.');
    }
    if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) {
      throw new Error('This coupon code has expired.');
    }
    if (coupon.max_uses !== null && coupon.usage_count >= coupon.max_uses) {
      throw new Error('This coupon code has reached its usage limit.');
    }
    if (coupon.min_order_amount !== null && subtotal < Number(coupon.min_order_amount)) {
      throw new Error(
        `Minimum order amount of INR ${Number(coupon.min_order_amount).toLocaleString('en-IN')} is required for ${coupon.code}.`
      );
    }

    const val = Number(coupon.discount_value);
    if (coupon.discount_type === 'percentage') {
      couponDiscount = Math.round((subtotal * val) / 100);
    } else {
      couponDiscount = Math.round(val);
    }
    if (coupon.max_discount_amount !== null) {
      couponDiscount = Math.min(couponDiscount, Math.round(Number(coupon.max_discount_amount)));
    }
    couponDiscount = Math.max(0, Math.min(subtotal, couponDiscount));
    appliedCouponCode = coupon.code;
  }

  return {
    items,
    subtotal,
    couponCode: appliedCouponCode,
    couponDiscount,
    totalAmount: Math.max(0, subtotal - couponDiscount),
  };
}

export async function createIdempotentPendingOrder(params: {
  userId: string;
  courseIds: string[];
  couponCode?: string;
  idempotencyKey?: string;
}): Promise<{
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  items: QuotedOrderItem[];
  reused: boolean;
}> {
  const pool = requirePool();
  const cleanKey = params.idempotencyKey?.trim() || null;

  const quoted = await quoteCheckoutOrder(params.courseIds, params.couponCode);
  const quotedPaise = toPaise(quoted.totalAmount);
  if (quotedPaise === null) {
    throw new Error('Invalid calculated payable amount.');
  }

  let effectiveKey = cleanKey;
  if (cleanKey) {
    try {
      const existing = await pool.query<{
        id: string;
        order_number: string;
        total_amount: string;
        status: string;
      }>(
        `SELECT id, order_number, total_amount, status::text AS status
         FROM public.orders
         WHERE idempotency_key = $1 AND user_id = $2
         LIMIT 1`,
        [cleanKey, params.userId]
      );
      if (existing.rows[0]) {
        const existingPaise = toPaise(Number(existing.rows[0].total_amount));
        // Only reuse an existing order if it is STILL pending AND matches the freshly quoted amount exactly.
        if (existing.rows[0].status === 'pending' && existingPaise === quotedPaise) {
          return {
            orderId: existing.rows[0].id,
            orderNumber: existing.rows[0].order_number,
            totalAmount: Number(existing.rows[0].total_amount),
            items: quoted.items,
            reused: true,
          };
        }
        // Stale amount or terminal (completed/refunded/cancelled) order: generate a fresh order key.
        effectiveKey = `${cleanKey}_p${quotedPaise}_${crypto.randomBytes(4).toString('hex')}`;
      }
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code !== '42703') throw err;
    }
  }

  const primary = quoted.items[0];
  const orderId = `ord_${crypto.randomBytes(8).toString('hex')}`;
  const orderNumber = `YSM-ORD-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

  await withTransaction(async (client) => {
    try {
      await client.query(
        `INSERT INTO public.orders
           (id, order_number, user_id, course_id, course_title, course_slug, delivery_type, base_price, discount_amount, coupon_code, total_amount, currency, status, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7::course_delivery_type, $8, $9, $10, $11, 'INR', 'pending', $12)`,
        [
          orderId,
          orderNumber,
          params.userId,
          primary.courseId,
          primary.courseTitle,
          primary.courseSlug,
          primary.deliveryType,
          quoted.subtotal,
          quoted.couponDiscount,
          quoted.couponCode,
          quoted.totalAmount,
          effectiveKey,
        ]
      );
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42703') {
        await client.query(
          `INSERT INTO public.orders
             (id, order_number, user_id, course_id, course_title, course_slug, delivery_type, base_price, discount_amount, coupon_code, total_amount, currency, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7::course_delivery_type, $8, $9, $10, $11, 'INR', 'pending')`,
          [
            orderId,
            orderNumber,
            params.userId,
            primary.courseId,
            primary.courseTitle,
            primary.courseSlug,
            primary.deliveryType,
            quoted.subtotal,
            quoted.couponDiscount,
            quoted.couponCode,
            quoted.totalAmount,
          ]
        );
      } else {
        throw err;
      }
    }

    if (quoted.couponCode) {
      try {
        await client.query('SAVEPOINT sp_reserve_coupon');
        await reserveCouponForOrder(client, {
          couponCode: quoted.couponCode,
          orderId,
          userId: params.userId,
          discountAmount: quoted.couponDiscount,
        });
        await client.query('RELEASE SAVEPOINT sp_reserve_coupon');
      } catch (err: unknown) {
        await client.query('ROLLBACK TO SAVEPOINT sp_reserve_coupon');
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code !== '42P01' && code !== '42703') throw err;
      }
    }

    for (const it of quoted.items) {
      try {
        await client.query(
          `INSERT INTO public.order_items
             (id, order_id, course_id, course_title, delivery_type, unit_price, discount_amount, final_price)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (order_id, course_id) DO NOTHING`,
          [
            `oi_${crypto.randomBytes(8).toString('hex')}`,
            orderId,
            it.courseId,
            it.courseTitle,
            it.deliveryType,
            it.unitPrice,
            it.discountAmount,
            it.finalPrice,
          ]
        );
      } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code !== '42P01') throw err;
      }
    }
  });

  return {
    orderId,
    orderNumber,
    totalAmount: quoted.totalAmount,
    items: quoted.items,
    reused: false,
  };
}

export async function createPaymentAttemptForOrder(params: {
  orderId: string;
  userId: string;
  idempotencyKey?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  attemptId?: string;
  attemptNumber?: number;
  razorpayOrderId?: string;
  razorpayKeyId?: string;
  amountPaise?: number;
  uncertainState?: boolean;
  gatewayBlocked?: boolean;
  error?: string;
}> {
  const pool = requirePool();
  const cfg = getRazorpayConfig();
  if (!cfg) {
    return {
      success: false,
      gatewayBlocked: true,
      error:
        'Order preserved as pending. Razorpay TEST MODE credentials are not configured in this environment.',
    };
  }

  let nextAttemptNumber = 1;
  let placeholderAttemptId: string | null = null;
  let existingAttemptResult:
    | {
        success: boolean;
        attemptId?: string;
        attemptNumber?: number;
        razorpayOrderId?: string;
        razorpayKeyId?: string;
        amountPaise?: number;
        uncertainState?: boolean;
        error?: string;
      }
    | null = null;
  let orderMeta: { id: string; orderNumber: string; userId: string; totalAmount: number; currency: string } | null =
    null;

  await withTransaction(async (client) => {
    const orderRes = await client.query<{
      id: string;
      order_number: string;
      user_id: string;
      total_amount: string;
      currency: string;
      status: string;
    }>(
      `SELECT id, order_number, user_id, total_amount, currency, status::text AS status
       FROM public.orders WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [params.orderId, params.userId]
    );

    const order = orderRes.rows[0];
    if (!order) {
      existingAttemptResult = { success: false, error: 'Order not found.' };
      return;
    }
    if (order.status === 'completed') {
      existingAttemptResult = { success: false, error: 'This order is already paid and confirmed.' };
      return;
    }
    if (order.status === 'refunded' || order.status === 'cancelled') {
      existingAttemptResult = { success: false, error: `This order is ${order.status} and cannot be paid.` };
      return;
    }

    orderMeta = {
      id: order.id,
      orderNumber: order.order_number,
      userId: order.user_id,
      totalAmount: Number(order.total_amount),
      currency: order.currency,
    };

    try {
      await client.query('SAVEPOINT sp_att_check');
      const orderAmountPaise = toPaise(Number(order.total_amount));
      if (orderAmountPaise === null || orderAmountPaise <= 0) {
        existingAttemptResult = { success: false, error: 'Order payable amount is invalid.' };
        await client.query('RELEASE SAVEPOINT sp_att_check');
        return;
      }

      const attemptsRes = await client.query<{
        id: string;
        attempt_number: number;
        status: PaymentAttemptStatus;
        razorpay_order_id: string | null;
        idempotency_key: string | null;
        amount: string;
      }>(
        `SELECT id, attempt_number, status, razorpay_order_id, idempotency_key, amount
         FROM public.payment_attempts
         WHERE order_id = $1
         ORDER BY attempt_number DESC`,
        [order.id]
      );

      // If the caller explicitly supplied an idempotency key matching an ACTIVE reusable attempt
      // with the EXACT same authoritative amount, return it.
      if (params.idempotencyKey) {
        const sameKey = attemptsRes.rows.find((a) => a.idempotency_key === params.idempotencyKey);
        if (
          sameKey &&
          sameKey.razorpay_order_id &&
          sameKey.status === 'created' &&
          toPaise(Number(sameKey.amount)) === orderAmountPaise
        ) {
          existingAttemptResult = {
            success: true,
            attemptId: sameKey.id,
            attemptNumber: sameKey.attempt_number,
            razorpayOrderId: sameKey.razorpay_order_id,
            razorpayKeyId: cfg.keyId,
            amountPaise: orderAmountPaise,
          };
          await client.query('RELEASE SAVEPOINT sp_att_check');
          return;
        }
      }

      const latest = attemptsRes.rows[0];
      if (latest) {
        if (latest.status === 'captured') {
          existingAttemptResult = { success: false, error: 'Payment has already been captured for this order.' };
          await client.query('RELEASE SAVEPOINT sp_att_check');
          return;
        }
        if (
          latest.status === 'pending' ||
          latest.status === 'authorized' ||
          (latest.status === 'created' && !latest.razorpay_order_id)
        ) {
          existingAttemptResult = {
            success: false,
            uncertainState: true,
            error:
              'Payment verification is in progress. Please do not make another payment until the transaction is checked.',
          };
          await client.query('RELEASE SAVEPOINT sp_att_check');
          return;
        }
        // Reuse an already-created, open Razorpay order ONLY if its amount matches the order's exact paise amount.
        if (latest.status === 'created' && latest.razorpay_order_id) {
          if (toPaise(Number(latest.amount)) === orderAmountPaise) {
            existingAttemptResult = {
              success: true,
              attemptId: latest.id,
              attemptNumber: latest.attempt_number,
              razorpayOrderId: latest.razorpay_order_id,
              razorpayKeyId: cfg.keyId,
              amountPaise: orderAmountPaise,
            };
            await client.query('RELEASE SAVEPOINT sp_att_check');
            return;
          }
          // Stale Razorpay order with mismatched amount: supersede it and create a fresh attempt.
          await client.query(
            `UPDATE public.payment_attempts
             SET status = 'cancelled', error_description = 'Superseded due to order amount change', updated_at = NOW()
             WHERE id = $1`,
            [latest.id]
          );
        }
        // Previous attempt is failed/cancelled/superseded: start a strictly new attempt with a fresh unique key.
        nextAttemptNumber = latest.attempt_number + 1;
      }

      // Derive a per-attempt unique idempotency key inside the FOR UPDATE order lock so retrying
      // after a failed attempt (including failed pre-gateway attempts with NULL razorpay_order_id)
      // can never collide with payment_attempts_idempotency_key_key.
      const baseAttemptKey = params.idempotencyKey?.trim()
        ? `${params.idempotencyKey.trim()}_att${nextAttemptNumber}`
        : `att_${order.id}_n${nextAttemptNumber}`;
      const attemptIdempotencyKey = attemptsRes.rows.some((a) => a.idempotency_key === baseAttemptKey)
        ? `${baseAttemptKey}_${crypto.randomBytes(6).toString('hex')}`
        : baseAttemptKey;

      placeholderAttemptId = `att_${crypto.randomBytes(8).toString('hex')}`;
      await client.query(
        `INSERT INTO public.payment_attempts
           (id, order_id, user_id, attempt_number, idempotency_key, razorpay_order_id, status, amount, currency)
         VALUES ($1, $2, $3, $4, $5, NULL, 'created', $6, $7)`,
        [
          placeholderAttemptId,
          order.id,
          order.user_id,
          nextAttemptNumber,
          attemptIdempotencyKey,
          Number(order.total_amount),
          order.currency,
        ]
      );
      await client.query('RELEASE SAVEPOINT sp_att_check');
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') {
        await client.query('ROLLBACK TO SAVEPOINT sp_att_check');
        placeholderAttemptId = null;
      } else {
        throw err;
      }
    }
  });

  if (existingAttemptResult) {
    return existingAttemptResult;
  }
  if (!orderMeta) {
    return { success: false, error: 'Order not found.' };
  }
  const lockedOrderMeta: { id: string; orderNumber: string; userId: string; totalAmount: number; currency: string } = orderMeta;

  const gw = await createGatewayOrder({
    amountInr: lockedOrderMeta.totalAmount,
    receipt: `${lockedOrderMeta.orderNumber}_A${nextAttemptNumber}`,
    notes: {
      orderId: lockedOrderMeta.id,
      orderNumber: lockedOrderMeta.orderNumber,
      attemptNumber: String(nextAttemptNumber),
    },
    configOverride: cfg,
    fetchImpl: params.fetchImpl,
  });

  if (!gw.ok) {
    if (placeholderAttemptId) {
      await pool.query(
        `UPDATE public.payment_attempts
         SET status = 'failed', error_description = $2, updated_at = NOW()
         WHERE id = $1`,
        [placeholderAttemptId, gw.error.slice(0, 500)]
      ).catch(() => {});
    }
    return { success: false, error: gw.error };
  }

  if (placeholderAttemptId) {
    await pool.query(
      `UPDATE public.payment_attempts
       SET razorpay_order_id = $2, updated_at = NOW()
       WHERE id = $1`,
      [placeholderAttemptId, gw.order.id]
    );
  }

  await pool.query(`UPDATE public.orders SET razorpay_order_id = $2, updated_at = NOW() WHERE id = $1`, [
    lockedOrderMeta.id,
    gw.order.id,
  ]);

  return {
    success: true,
    attemptId: placeholderAttemptId || `att_legacy_${nextAttemptNumber}`,
    attemptNumber: nextAttemptNumber,
    razorpayOrderId: gw.order.id,
    razorpayKeyId: cfg.keyId,
    amountPaise: gw.order.amount,
  };
}

export async function verifyAndFulfillPayment(params: {
  orderId: string;
  userId?: string;
  razorpayPaymentId: string;
  razorpayOrderId: string;
  razorpaySignature?: string;
  verifiedVia: 'checkout_signature' | 'webhook' | 'reconciliation';
  gatewayAmountPaise?: number;
  gatewayCurrency?: string;
  gatewayStatus?: string;
  gatewayMethod?: string;
  skipSignatureCheck?: boolean;
  secretOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  pendingVerification?: boolean;
  alreadyFulfilled?: boolean;
  error?: string;
}> {
  const pool = requirePool();

  if (!params.skipSignatureCheck) {
    const sigOk = verifyRazorpayPaymentSignature({
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature || '',
      secretOverride: params.secretOverride,
    });
    if (!sigOk) {
      return { success: false, error: 'Invalid payment signature.' };
    }
  }

  const orderRes = await pool.query<{
    id: string;
    user_id: string;
    course_id: string;
    delivery_type: string;
    total_amount: string;
    currency: string;
    status: string;
    razorpay_order_id: string | null;
  }>(
    `SELECT id, user_id, course_id, delivery_type::text AS delivery_type, total_amount, currency, status::text AS status, razorpay_order_id
     FROM public.orders WHERE id = $1 LIMIT 1`,
    [params.orderId]
  );

  const order = orderRes.rows[0];
  if (!order) return { success: false, error: 'Order not found.' };
  if (params.userId && order.user_id !== params.userId) {
    return { success: false, error: 'FORBIDDEN: Order does not belong to this account.' };
  }

  const expectedPaise = Math.round(Number(order.total_amount) * 100);

  // M-02: Bind Razorpay order ID to the expected local order
  let rzpOrderMatchesLocal = order.razorpay_order_id === params.razorpayOrderId;
  if (!rzpOrderMatchesLocal) {
    try {
      const attMatch = await pool.query(
        `SELECT 1 FROM public.payment_attempts WHERE order_id = $1 AND razorpay_order_id = $2 LIMIT 1`,
        [order.id, params.razorpayOrderId]
      );
      rzpOrderMatchesLocal = attMatch.rows.length > 0;
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code !== '42P01') throw err;
    }
  }
  if (!rzpOrderMatchesLocal) {
    return { success: false, error: 'Razorpay order ID does not match this local order.' };
  }

  let gwStatus = params.gatewayStatus;
  let gwAmount = params.gatewayAmountPaise;
  let gwCurrency = params.gatewayCurrency;
  let gwMethod = params.gatewayMethod;

  if (!gwStatus) {
    const cfg = getRazorpayConfig();
    if (!cfg && !params.fetchImpl) {
      return {
        success: false,
        pendingVerification: true,
        error:
          'Payment verification is in progress. Please do not make another payment until the transaction is checked.',
      };
    }
    const fetched = await fetchGatewayPayment({
      razorpayPaymentId: params.razorpayPaymentId,
      configOverride: cfg ?? {
        keyId: 'rzp_test_override',
        keySecret: 'override',
        isTestMode: true,
        mode: 'test',
        allowLivePayments: false,
      },
      fetchImpl: params.fetchImpl,
    });
    if (!fetched.ok) {
      try {
        await pool.query(
          `UPDATE public.payment_attempts
           SET status = 'pending', razorpay_payment_id = COALESCE($2, razorpay_payment_id), updated_at = NOW()
           WHERE order_id = $1 AND razorpay_order_id = $3 AND status NOT IN ('captured', 'refunded')`,
          [order.id, params.razorpayPaymentId, params.razorpayOrderId]
        );
      } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code !== '42P01') throw err;
      }
      return {
        success: false,
        pendingVerification: true,
        error:
          'Payment verification is in progress. Please do not make another payment until the transaction is checked.',
      };
    }
    gwStatus = fetched.payment.status;
    gwAmount = fetched.payment.amount;
    gwCurrency = fetched.payment.currency;
    gwMethod = fetched.payment.method;
    if (fetched.payment.order_id && fetched.payment.order_id !== params.razorpayOrderId) {
      return { success: false, error: 'Gateway order mismatch.' };
    }
  }

  if (typeof gwAmount !== 'number' || !Number.isFinite(gwAmount) || gwAmount <= 0) {
    return {
      success: false,
      error: 'Payment verification failed: missing or invalid gateway amount.',
    };
  }
  if (gwAmount !== expectedPaise) {
    return {
      success: false,
      error: `Payment amount mismatch (expected ${expectedPaise} paise, got ${gwAmount}).`,
    };
  }
  if (typeof gwCurrency !== 'string' || !gwCurrency.trim()) {
    return {
      success: false,
      error: 'Payment verification failed: missing gateway currency.',
    };
  }
  if (gwCurrency.trim().toUpperCase() !== order.currency.toUpperCase()) {
    return { success: false, error: `Currency mismatch (${gwCurrency}).` };
  }

  if (gwStatus === 'authorized' || gwStatus === 'created') {
    try {
      await pool.query(
        `UPDATE public.payment_attempts
         SET status = $2, razorpay_payment_id = $3, method = COALESCE($4, method), updated_at = NOW()
         WHERE order_id = $1 AND razorpay_order_id = $5`,
        [order.id, gwStatus === 'authorized' ? 'authorized' : 'pending', params.razorpayPaymentId, gwMethod || null, params.razorpayOrderId]
      );
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code !== '42P01') throw err;
    }
    return {
      success: false,
      pendingVerification: true,
      error:
        'Payment verification is in progress. Please do not make another payment until the transaction is checked.',
    };
  }

  if (gwStatus !== 'captured') {
    return { success: false, error: `Payment is not captured (gateway status: ${gwStatus}).` };
  }

  if (order.status === 'refunded' || order.status === 'cancelled') {
    return { success: false, error: `Order is ${order.status} and cannot be fulfilled.` };
  }
  if (order.status === 'completed') {
    return { success: true, alreadyFulfilled: true };
  }

  const txResult = await withTransaction<{
    success: boolean;
    alreadyFulfilled?: boolean;
    error?: string;
  }>(async (client) => {
    const lockedRes = await client.query<{
      id: string;
      user_id: string;
      course_id: string;
      delivery_type: string;
      total_amount: string;
      currency: string;
      status: string;
      coupon_code: string | null;
    }>(
      `SELECT id, user_id, course_id, delivery_type::text AS delivery_type, total_amount, currency, status::text AS status, coupon_code
       FROM public.orders WHERE id = $1 FOR UPDATE`,
      [order.id]
    );
    const lockedOrder = lockedRes.rows[0];
    if (!lockedOrder) {
      return { success: false, error: 'Order not found.' };
    }
    if (params.userId && lockedOrder.user_id !== params.userId) {
      return { success: false, error: 'FORBIDDEN: Order does not belong to this account.' };
    }
    if (lockedOrder.status === 'refunded' || lockedOrder.status === 'cancelled') {
      return { success: false, error: `Order is ${lockedOrder.status} and cannot be fulfilled.` };
    }
    if (lockedOrder.status === 'completed') {
      return { success: true, alreadyFulfilled: true };
    }

    await client.query(
      `UPDATE public.orders
       SET status = 'completed', razorpay_order_id = COALESCE(razorpay_order_id, $2), updated_at = NOW()
       WHERE id = $1`,
      [lockedOrder.id, params.razorpayOrderId]
    );

    try {
      await client.query('SAVEPOINT sp_pay_insert');
      await client.query(
        `INSERT INTO public.payments
           (id, order_id, razorpay_payment_id, razorpay_order_id, razorpay_signature, amount, currency, status, method, captured_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'captured', $8, NOW())
         ON CONFLICT (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL DO NOTHING`,
        [
          `pay_${crypto.randomBytes(8).toString('hex')}`,
          lockedOrder.id,
          params.razorpayPaymentId,
          params.razorpayOrderId,
          params.razorpaySignature || 'webhook_verified',
          Number(lockedOrder.total_amount),
          lockedOrder.currency,
          gwMethod || null,
        ]
      );
      await client.query('RELEASE SAVEPOINT sp_pay_insert');
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P10') {
        await client.query('ROLLBACK TO SAVEPOINT sp_pay_insert');
        const existingPay = await client.query(
          `SELECT id FROM public.payments WHERE razorpay_payment_id = $1 LIMIT 1`,
          [params.razorpayPaymentId]
        );
        if (existingPay.rows.length === 0) {
          await client.query(
            `INSERT INTO public.payments
               (id, order_id, razorpay_payment_id, razorpay_order_id, razorpay_signature, amount, currency, status, method, captured_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'captured', $8, NOW())`,
            [
              `pay_${crypto.randomBytes(8).toString('hex')}`,
              lockedOrder.id,
              params.razorpayPaymentId,
              params.razorpayOrderId,
              params.razorpaySignature || 'webhook_verified',
              Number(lockedOrder.total_amount),
              lockedOrder.currency,
              gwMethod || null,
            ]
          );
        }
      } else {
        throw err;
      }
    }

    if (lockedOrder.coupon_code) {
      const consumeResult = await consumeCouponReservationOnCapture(client, {
        orderId: lockedOrder.id,
        couponCode: lockedOrder.coupon_code,
        razorpayOrderId: params.razorpayOrderId || null,
        razorpayPaymentId: params.razorpayPaymentId || null,
      });
      if (consumeResult.status === 'conflict_captured') {
        // Persist captured payment & reconciliation exception for admin review; do NOT enroll automatically.
        return {
          success: false,
          error:
            consumeResult.conflictReason ||
            'Payment captured after coupon reservation expired and capacity was exhausted. Flagged for admin reconciliation.',
        };
      }
    }

    try {
      await client.query('SAVEPOINT sp_att_upd');
      await client.query(
        `UPDATE public.payment_attempts
         SET status = 'captured',
             razorpay_payment_id = $2,
             razorpay_signature = COALESCE($3, razorpay_signature),
             method = COALESCE($4, method),
             verified_via = $5,
             verified_at = NOW(),
             updated_at = NOW()
         WHERE order_id = $1 AND razorpay_order_id = $6`,
        [
          lockedOrder.id,
          params.razorpayPaymentId,
          params.razorpaySignature || null,
          gwMethod || null,
          params.verifiedVia,
          params.razorpayOrderId,
        ]
      );
      await client.query('RELEASE SAVEPOINT sp_att_upd');
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') {
        await client.query('ROLLBACK TO SAVEPOINT sp_att_upd');
      } else {
        throw err;
      }
    }

    let itemsToEnroll: Array<{ courseId: string; deliveryType: string }> = [];
    try {
      await client.query('SAVEPOINT sp_oi_sel');
      const oiRes = await client.query<{ course_id: string; delivery_type: string }>(
        `SELECT course_id, delivery_type FROM public.order_items WHERE order_id = $1`,
        [lockedOrder.id]
      );
      itemsToEnroll = oiRes.rows.map((r) => ({
        courseId: r.course_id,
        deliveryType: r.delivery_type,
      }));
      await client.query('RELEASE SAVEPOINT sp_oi_sel');
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === '42P01') {
        await client.query('ROLLBACK TO SAVEPOINT sp_oi_sel');
      } else {
        throw err;
      }
    }

    if (itemsToEnroll.length === 0) {
      itemsToEnroll = [{ courseId: lockedOrder.course_id, deliveryType: lockedOrder.delivery_type }];
    }

    for (const item of itemsToEnroll) {
      await client.query(
        `INSERT INTO public.enrollments
           (id, student_id, course_id, delivery_type, source, status, enrolled_at, last_accessed_at)
         VALUES ($1, $2, $3, $4::course_delivery_type, 'purchase', 'active', NOW(), NOW())
         ON CONFLICT (student_id, course_id) DO UPDATE SET status = 'active', last_accessed_at = NOW()`,
        [`enr_${lockedOrder.user_id}_${item.courseId}`, lockedOrder.user_id, item.courseId, item.deliveryType]
      );
    }

    return { success: true };
  });

  return txResult;
}

export async function recordAttemptOutcome(params: {
  orderId: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  status: 'pending' | 'failed' | 'cancelled';
  errorCode?: string;
  errorDescription?: string;
}): Promise<void> {
  const pool = requirePool();
  try {
    await pool.query(
      `UPDATE public.payment_attempts
       SET status = $2,
           razorpay_payment_id = COALESCE($3, razorpay_payment_id),
           error_code = COALESCE($4, error_code),
           error_description = COALESCE($5, error_description),
           updated_at = NOW()
       WHERE order_id = $1
         AND ($6::varchar IS NULL OR razorpay_order_id = $6)
         AND status NOT IN ('captured', 'refunded')`,
      [
        params.orderId,
        params.status,
        params.razorpayPaymentId || null,
        params.errorCode || null,
        params.errorDescription || null,
        params.razorpayOrderId || null,
      ]
    );
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    if (code !== '42P01') throw err;
  }
}

export async function reconcileOrderPaymentStatus(params: {
  orderId: string;
  userId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ reconciled: boolean; status: string; message: string }> {
  const pool = requirePool();
  const orderRes = await pool.query<{
    id: string;
    user_id: string;
    razorpay_order_id: string | null;
    status: string;
  }>(
    `SELECT id, user_id, razorpay_order_id, status::text AS status FROM public.orders WHERE id = $1 LIMIT 1`,
    [params.orderId]
  );
  const order = orderRes.rows[0];
  if (!order) return { reconciled: false, status: 'not_found', message: 'Order not found.' };
  if (params.userId && order.user_id !== params.userId) {
    return { reconciled: false, status: 'forbidden', message: 'Unauthorized.' };
  }
  if (order.status === 'completed') {
    return { reconciled: true, status: 'completed', message: 'Order is already confirmed.' };
  }
  if (!order.razorpay_order_id || !getRazorpayConfig()) {
    return {
      reconciled: false,
      status: order.status,
      message: 'Payment verification is in progress. Gateway lookup is unavailable.',
    };
  }

  const res = await fetchGatewayOrderPayments({
    razorpayOrderId: order.razorpay_order_id,
    fetchImpl: params.fetchImpl,
  });
  if (!res.ok) {
    return { reconciled: false, status: order.status, message: res.error };
  }

  const captured = res.items.find((p) => p.status === 'captured');
  if (captured) {
    const ful = await verifyAndFulfillPayment({
      orderId: order.id,
      razorpayPaymentId: captured.id,
      razorpayOrderId: order.razorpay_order_id,
      verifiedVia: 'reconciliation',
      gatewayAmountPaise: captured.amount,
      gatewayCurrency: captured.currency,
      gatewayStatus: captured.status,
      gatewayMethod: captured.method,
      skipSignatureCheck: true,
      fetchImpl: params.fetchImpl,
    });
    if (ful.success) {
      return { reconciled: true, status: 'completed', message: 'Payment verified and courses activated.' };
    }
  }

  const authorized = res.items.find((p) => p.status === 'authorized');
  if (authorized) {
    await recordAttemptOutcome({
      orderId: order.id,
      razorpayOrderId: order.razorpay_order_id,
      razorpayPaymentId: authorized.id,
      status: 'pending',
    });
    return {
      reconciled: false,
      status: 'pending',
      message:
        'Payment verification is in progress. Please do not make another payment until the transaction is checked.',
    };
  }

  const failed = res.items.find((p) => p.status === 'failed');
  if (failed) {
    await recordAttemptOutcome({
      orderId: order.id,
      razorpayOrderId: order.razorpay_order_id,
      razorpayPaymentId: failed.id,
      status: 'failed',
      errorCode: failed.error_code || undefined,
      errorDescription: failed.error_description || undefined,
    });
    return { reconciled: true, status: 'failed', message: failed.error_description || 'Payment failed.' };
  }

  return {
    reconciled: false,
    status: order.status,
    message: 'No captured payment found yet for this order.',
  };
}
