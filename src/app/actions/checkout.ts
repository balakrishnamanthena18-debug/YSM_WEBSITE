'use server';

import { getSession } from '@/lib/auth/session';
import { getOrderById, logAuditAction } from '@/lib/db';
import {
  sendAdminLifecycleAlertEmail,
  sendOrderConfirmationEmail,
  sendPaymentFailureEmail,
  sendPaymentVerificationPendingEmail,
} from '@/lib/email/mailer';
import { queueAndDispatchPaymentConfirmationEmail } from '@/lib/email/outbox';
import { recordAdminNotification } from '@/lib/notifications/admin-notifications';
import {
  createIdempotentPendingOrder,
  createPaymentAttemptForOrder,
  quoteCheckoutOrder,
  reconcileOrderPaymentStatus,
  recordAttemptOutcome,
  verifyAndFulfillPayment,
} from '@/lib/payments/lifecycle';

export interface CheckoutResult {
  success: boolean;
  requiresAuth?: boolean;
  orderId?: string;
  orderNumber?: string;
  totalAmount?: number;
  status?: string;
  attemptId?: string;
  razorpayOrderId?: string;
  razorpayKeyId?: string;
  amountPaise?: number;
  paymentBlocked?: boolean;
  uncertainState?: boolean;
  message?: string;
  error?: string;
}

export async function quoteCouponAction(courseIds: string[], couponCode: string) {
  const session = await getSession();
  if (!session) {
    return { success: false, error: 'Please sign in to apply a coupon.' };
  }
  try {
    const quote = await quoteCheckoutOrder(courseIds, couponCode);
    return {
      success: true,
      subtotal: quote.subtotal,
      couponCode: quote.couponCode,
      couponDiscount: quote.couponDiscount,
      totalAmount: quote.totalAmount,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Invalid coupon code.',
    };
  }
}

export async function processCheckoutAction(data: {
  items: Array<{ courseId: string }>;
  couponCode?: string;
  idempotencyKey?: string;
}): Promise<CheckoutResult> {
  try {
    const session = await getSession();
    if (!session) {
      return {
        success: false,
        requiresAuth: true,
        error: 'Please register or sign in to complete your purchase.',
      };
    }

    if (!data.items || data.items.length === 0) {
      return { success: false, error: 'Your cart is empty.' };
    }

    const courseIds = data.items.map((it) => it.courseId).filter(Boolean);
    const created = await createIdempotentPendingOrder({
      userId: session.user.id,
      courseIds,
      couponCode: data.couponCode,
      idempotencyKey: data.idempotencyKey,
    });

    if (!created.reused) {
      logAuditAction(session.user.id, 'ORDER_CREATED', 'Order', created.orderId, {
        orderNumber: created.orderNumber,
        totalAmount: created.totalAmount,
        itemCount: created.items.length,
      });

      sendOrderConfirmationEmail({
        toEmail: session.user.email,
        recipientName: session.user.name,
        orderNumber: created.orderNumber,
        amountInr: created.totalAmount,
        courseTitles: created.items.map((i) => i.courseTitle),
      }).catch(() => {});
    }

    const attempt = await createPaymentAttemptForOrder({
      orderId: created.orderId,
      userId: session.user.id,
      idempotencyKey: data.idempotencyKey,
    });

    if (!attempt.success) {
      return {
        success: true,
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        totalAmount: created.totalAmount,
        status: 'pending',
        paymentBlocked: Boolean(attempt.gatewayBlocked),
        uncertainState: Boolean(attempt.uncertainState),
        message: attempt.error,
      };
    }

    const expectedPaise = Math.round(created.totalAmount * 100);
    if (attempt.amountPaise !== expectedPaise) {
      return {
        success: false,
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        error: 'Payment amount mismatch detected. Please refresh checkout and try again.',
      };
    }

    return {
      success: true,
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      totalAmount: created.totalAmount,
      status: 'pending',
      attemptId: attempt.attemptId,
      razorpayOrderId: attempt.razorpayOrderId,
      razorpayKeyId: attempt.razorpayKeyId,
      amountPaise: attempt.amountPaise,
      paymentBlocked: false,
    };
  } catch (err) {
    console.error('Checkout processing failed:', err);
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to create order.',
    };
  }
}

export async function retryOrderPaymentAction(orderId: string, idempotencyKey?: string): Promise<CheckoutResult> {
  const session = await getSession();
  if (!session) {
    return { success: false, requiresAuth: true, error: 'Authentication required.' };
  }

  const attempt = await createPaymentAttemptForOrder({
    orderId,
    userId: session.user.id,
    idempotencyKey,
  });

  if (!attempt.success) {
    return {
      success: false,
      orderId,
      uncertainState: Boolean(attempt.uncertainState),
      paymentBlocked: Boolean(attempt.gatewayBlocked),
      error: attempt.error,
    };
  }

  logAuditAction(session.user.id, 'PAYMENT_RETRY_INITIATED', 'Order', orderId, {
    attemptId: attempt.attemptId,
    attemptNumber: attempt.attemptNumber,
    razorpayOrderId: attempt.razorpayOrderId,
  });

  return {
    success: true,
    orderId,
    attemptId: attempt.attemptId,
    razorpayOrderId: attempt.razorpayOrderId,
    razorpayKeyId: attempt.razorpayKeyId,
    amountPaise: attempt.amountPaise,
  };
}

export async function verifyPaymentAction(data: {
  orderId: string;
  razorpayPaymentId: string;
  razorpayOrderId: string;
  razorpaySignature: string;
}): Promise<{ success: boolean; pendingVerification?: boolean; error?: string }> {
  const session = await getSession();
  if (!session) {
    return { success: false, error: 'Authentication required.' };
  }

  const result = await verifyAndFulfillPayment({
    orderId: data.orderId,
    userId: session.user.id,
    razorpayPaymentId: data.razorpayPaymentId,
    razorpayOrderId: data.razorpayOrderId,
    razorpaySignature: data.razorpaySignature,
    verifiedVia: 'checkout_signature',
  });

  if (!result.success && !result.pendingVerification) {
    return result;
  }

  const order = await getOrderById(data.orderId);

  if (result.pendingVerification && order?.studentEmail) {
    sendPaymentVerificationPendingEmail({
      toEmail: order.studentEmail,
      recipientName: order.studentName || session.user.name,
      orderNumber: order.orderNumber,
    }).catch(() => {});
    recordAdminNotification({
      dedupeKey: `pvp_${order.id}_${data.razorpayPaymentId}`,
      eventType: 'PAYMENT_VERIFICATION_PENDING',
      title: `Payment verification pending: ${order.orderNumber}`,
      message: `${order.studentName || session.user.name} • INR ${order.totalAmount.toLocaleString('en-IN')}`,
      studentId: order.studentId,
      orderId: order.id,
      linkUrl: '/admin/payments',
    }).then((n) => {
      if (n.inserted) {
        sendAdminLifecycleAlertEmail({
          title: `Payment Verification Pending: ${order.orderNumber}`,
          summary: 'A checkout payment requires gateway confirmation.',
          details: [
            `Student: ${order.studentName || session.user.name}`,
            `Order: ${order.orderNumber}`,
            `Amount: INR ${order.totalAmount.toLocaleString('en-IN')}`,
          ],
          actionLabel: 'Review in Admin Payments',
          actionPath: '/admin/payments',
        }).catch(() => {});
      }
    }).catch(() => {});
    return result;
  }

  if (result.success && order?.studentEmail) {
    await queueAndDispatchPaymentConfirmationEmail({
      toEmail: order.studentEmail,
      recipientName: order.studentName || session.user.name,
      orderNumber: order.orderNumber,
      orderId: order.id,
      amountInr: order.totalAmount,
      courseTitles: (order.items || []).map((i) => i.courseTitle),
    });
  }
  if (result.success && !result.alreadyFulfilled && order?.studentEmail) {
    recordAdminNotification({
      dedupeKey: `cap_${order.id}_${data.razorpayPaymentId}`,
      eventType: 'PAYMENT_CAPTURED',
      title: `Payment captured: ${order.orderNumber}`,
      message: `${order.studentName || session.user.name} • INR ${order.totalAmount.toLocaleString('en-IN')} • Enrollment active`,
      studentId: order.studentId,
      orderId: order.id,
      linkUrl: '/admin/payments',
    }).catch(() => {});
  }

  return result;
}

export async function reportCheckoutOutcomeAction(data: {
  orderId: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  outcome: 'failed' | 'cancelled' | 'pending';
  errorCode?: string;
  errorDescription?: string;
}) {
  const session = await getSession();
  if (!session) return { success: false };

  const order = await getOrderById(data.orderId);
  if (!order || order.studentId !== session.user.id || order.status !== 'pending') {
    return { success: false };
  }

  await recordAttemptOutcome({
    orderId: data.orderId,
    razorpayOrderId: data.razorpayOrderId,
    razorpayPaymentId: data.razorpayPaymentId,
    status: data.outcome,
    errorCode: data.errorCode,
    errorDescription: data.errorDescription,
  });

  if (data.outcome === 'failed' && order.studentEmail) {
    sendPaymentFailureEmail({
      toEmail: order.studentEmail,
      recipientName: order.studentName || session.user.name,
      orderNumber: order.orderNumber,
      reason: data.errorDescription,
    }).catch(() => {});
    recordAdminNotification({
      dedupeKey: `fail_${order.id}_${data.razorpayPaymentId || data.razorpayOrderId || 'modal'}`,
      eventType: 'PAYMENT_FAILED',
      title: `Payment failed: ${order.orderNumber}`,
      message: `${order.studentName || session.user.name} • INR ${order.totalAmount.toLocaleString('en-IN')}${data.errorDescription ? ` • ${data.errorDescription}` : ''}`,
      studentId: order.studentId,
      orderId: order.id,
      linkUrl: '/admin/payments',
    }).then((n) => {
      if (n.inserted) {
        sendAdminLifecycleAlertEmail({
          title: `Payment Failed: ${order.orderNumber}`,
          summary: 'A student payment attempt failed during checkout.',
          details: [
            `Student: ${order.studentName || session.user.name}`,
            `Order: ${order.orderNumber}`,
            `Amount: INR ${order.totalAmount.toLocaleString('en-IN')}`,
            `Reason: ${data.errorDescription || 'Gateway declined or interrupted'}`,
          ],
          actionLabel: 'Inspect Payment Attempt',
          actionPath: '/admin/payments',
        }).catch(() => {});
      }
    }).catch(() => {});
  } else if (data.outcome === 'pending' && order.studentEmail) {
    sendPaymentVerificationPendingEmail({
      toEmail: order.studentEmail,
      recipientName: order.studentName || session.user.name,
      orderNumber: order.orderNumber,
    }).catch(() => {});
    recordAdminNotification({
      dedupeKey: `pvp_${order.id}_${data.razorpayPaymentId || data.razorpayOrderId || 'modal'}`,
      eventType: 'PAYMENT_VERIFICATION_PENDING',
      title: `Payment verification pending: ${order.orderNumber}`,
      message: `${order.studentName || session.user.name} • INR ${order.totalAmount.toLocaleString('en-IN')}`,
      studentId: order.studentId,
      orderId: order.id,
      linkUrl: '/admin/payments',
    }).catch(() => {});
  }

  return { success: true };
}

export async function reconcileMyOrderAction(orderId: string) {
  const session = await getSession();
  if (!session) {
    return { reconciled: false, status: 'unauthenticated', message: 'Authentication required.' };
  }
  return await reconcileOrderPaymentStatus({ orderId, userId: session.user.id });
}
