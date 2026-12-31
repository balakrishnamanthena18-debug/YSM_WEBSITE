import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPool } from '@/lib/db/postgres';
import { getOrderById, refundOrder } from '@/lib/db';
import {
  sendAdminLifecycleAlertEmail,
  sendPaymentFailureEmail,
  sendRefundCompletedEmail,
} from '@/lib/email/mailer';
import { queueAndDispatchPaymentConfirmationEmail } from '@/lib/email/outbox';
import { recordAdminNotification } from '@/lib/notifications/admin-notifications';
import { verifyRazorpayWebhookSignature } from '@/lib/payments/razorpay';
import { recordAttemptOutcome, verifyAndFulfillPayment } from '@/lib/payments/lifecycle';

export async function POST(req: NextRequest) {
  try {
    const signature = req.headers.get('x-razorpay-signature');
    if (!signature) {
      return NextResponse.json({ error: 'Missing x-razorpay-signature header' }, { status: 400 });
    }

    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 });
    }

    const rawBody = await req.text();
    const isValid = verifyRazorpayWebhookSignature({
      rawBody,
      signature,
      secretOverride: webhookSecret,
    });
    if (!isValid) {
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const event = JSON.parse(rawBody) as { event: string; payload: any };
    const eventIdHeader = req.headers.get('x-razorpay-event-id');
    const eventKey =
      eventIdHeader ||
      crypto.createHash('sha256').update(`${event.event}:${rawBody}`).digest('hex');

    const paymentEntity = event.payload?.payment?.entity;
    const refundEntity = event.payload?.refund?.entity;
    const razorpayPaymentId: string | undefined = paymentEntity?.id || refundEntity?.payment_id;
    const razorpayOrderId: string | undefined =
      paymentEntity?.order_id || event.payload?.order?.entity?.id;
    let orderId: string | undefined =
      paymentEntity?.notes?.orderId || event.payload?.order?.entity?.notes?.orderId;

    const pool = getPool();
    if (!orderId && razorpayOrderId && pool) {
      const ordLookup = await pool.query<{ id: string }>(
        `SELECT id FROM public.orders WHERE razorpay_order_id = $1 LIMIT 1`,
        [razorpayOrderId]
      );
      orderId = ordLookup.rows[0]?.id;
    }

    let webhookClaimed = false;
    if (pool) {
      try {
        const claim = await pool.query<{ event_key: string }>(
          `INSERT INTO public.razorpay_webhook_events
             (event_key, event_type, razorpay_order_id, razorpay_payment_id, order_id, status)
           VALUES ($1, $2, $3, $4, $5, 'ignored')
           ON CONFLICT (event_key) DO NOTHING
           RETURNING event_key`,
          [
            eventKey,
            event.event,
            razorpayOrderId || null,
            razorpayPaymentId || null,
            orderId || null,
          ]
        );
        if (claim.rows.length === 0) {
          return NextResponse.json({ status: 'ok', deduplicated: true });
        }
        webhookClaimed = true;
      } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code !== '42P01') throw err;
      }
    }

    let outcomeStatus: 'processed' | 'ignored' | 'failed' = 'ignored';

    try {
      switch (event.event) {
      case 'payment.captured':
      case 'order.paid': {
        if (orderId && razorpayPaymentId && razorpayOrderId) {
          const res = await verifyAndFulfillPayment({
            orderId,
            razorpayPaymentId,
            razorpayOrderId,
            verifiedVia: 'webhook',
            gatewayAmountPaise: paymentEntity?.amount,
            gatewayCurrency: paymentEntity?.currency,
            gatewayStatus: 'captured',
            gatewayMethod: paymentEntity?.method,
            skipSignatureCheck: true,
          });
          if (res.success) {
            const order = await getOrderById(orderId);
            if (order?.studentEmail) {
              await queueAndDispatchPaymentConfirmationEmail({
                toEmail: order.studentEmail,
                recipientName: order.studentName || 'Learner',
                orderNumber: order.orderNumber,
                orderId: order.id,
                amountInr: order.totalAmount,
                courseTitles: (order.items || []).map((i) => i.courseTitle),
              });
            }
            if (!res.alreadyFulfilled && order) {
              recordAdminNotification({
                dedupeKey: `cap_${order.id}_${razorpayPaymentId}`,
                eventType: 'PAYMENT_CAPTURED',
                title: `Payment captured: ${order.orderNumber}`,
                message: `${order.studentName || 'Learner'} • INR ${order.totalAmount.toLocaleString('en-IN')} • Enrollment active`,
                studentId: order.studentId,
                orderId: order.id,
                linkUrl: '/admin/payments',
              }).catch(() => {});
            }
          }
          outcomeStatus = res.success ? 'processed' : 'failed';
        }
        break;
      }

      case 'payment.authorized': {
        if (orderId) {
          await recordAttemptOutcome({
            orderId,
            razorpayOrderId,
            razorpayPaymentId,
            status: 'pending',
          });
          outcomeStatus = 'processed';
        }
        break;
      }

      case 'payment.failed': {
        if (orderId) {
          await recordAttemptOutcome({
            orderId,
            razorpayOrderId,
            razorpayPaymentId,
            status: 'failed',
            errorCode: paymentEntity?.error_code || undefined,
            errorDescription: paymentEntity?.error_description || undefined,
          });
          const order = await getOrderById(orderId);
          if (order && order.status === 'pending' && order.studentEmail) {
            sendPaymentFailureEmail({
              toEmail: order.studentEmail,
              recipientName: order.studentName || 'Learner',
              orderNumber: order.orderNumber,
              reason: paymentEntity?.error_description || undefined,
            }).catch(() => {});
            recordAdminNotification({
              dedupeKey: `fail_${order.id}_${razorpayPaymentId || razorpayOrderId || 'wh'}`,
              eventType: 'PAYMENT_FAILED',
              title: `Payment failed: ${order.orderNumber}`,
              message: `${order.studentName || 'Learner'} • INR ${order.totalAmount.toLocaleString('en-IN')}${
                paymentEntity?.error_description ? ` • ${paymentEntity.error_description}` : ''
              }`,
              studentId: order.studentId,
              orderId: order.id,
              linkUrl: '/admin/payments',
            }).then((n) => {
              if (n.inserted) {
                sendAdminLifecycleAlertEmail({
                  title: `Payment Failed (Webhook): ${order.orderNumber}`,
                  summary: 'Razorpay reported a failed payment attempt.',
                  details: [
                    `Student: ${order.studentName || 'Learner'}`,
                    `Order: ${order.orderNumber}`,
                    `Amount: INR ${order.totalAmount.toLocaleString('en-IN')}`,
                    `Reason: ${paymentEntity?.error_description || 'Gateway failure'}`,
                  ],
                  actionLabel: 'Inspect Payment Attempt',
                  actionPath: '/admin/payments',
                }).catch(() => {});
              }
            }).catch(() => {});
          }
          outcomeStatus = 'processed';
        }
        break;
      }

      case 'refund.processed': {
        if (orderId) {
          const refundAmountInr =
            refundEntity?.amount !== undefined ? Number(refundEntity.amount) / 100 : undefined;
          await refundOrder(
            orderId,
            undefined,
            `Webhook refund event: ${refundEntity?.id}`,
            refundAmountInr
          );
          const order = await getOrderById(orderId);
          if (order?.studentEmail) {
            sendRefundCompletedEmail({
              toEmail: order.studentEmail,
              recipientName: order.studentName || 'Learner',
              orderNumber: order.orderNumber,
              amountInr: refundAmountInr ?? order.totalAmount,
            }).catch(() => {});
          }
          if (order) {
            recordAdminNotification({
              dedupeKey: `ref_${order.id}_${refundEntity?.id || 'wh'}`,
              eventType: 'REFUND_COMPLETED',
              title: `Refund processed: ${order.orderNumber}`,
              message: `${order.studentName || 'Learner'} • INR ${(refundAmountInr ?? order.totalAmount).toLocaleString('en-IN')}`,
              studentId: order.studentId,
              orderId: order.id,
              linkUrl: '/admin/refunds',
            }).catch(() => {});
          }
          outcomeStatus = 'processed';
        }
        break;
      }

      default:
        outcomeStatus = 'ignored';
        break;
      }
    } catch (processingErr) {
      if (pool && webhookClaimed) {
        await pool.query(`DELETE FROM public.razorpay_webhook_events WHERE event_key = $1`, [eventKey]).catch(() => {});
      }
      throw processingErr;
    }

    if (pool && webhookClaimed) {
      try {
        if (outcomeStatus === 'failed') {
          await pool.query(`DELETE FROM public.razorpay_webhook_events WHERE event_key = $1`, [eventKey]);
        } else {
          await pool.query(
            `UPDATE public.razorpay_webhook_events
             SET status = $2, order_id = COALESCE(order_id, $3), processed_at = NOW()
             WHERE event_key = $1`,
            [eventKey, outcomeStatus, orderId || null]
          );
        }
      } catch (err: unknown) {
        const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code !== '42P01') throw err;
      }
    }

    return NextResponse.json({ status: 'ok', received: true, outcome: outcomeStatus });
  } catch (err) {
    console.error('Razorpay webhook processing error:', err);
    return NextResponse.json({ error: 'Webhook processing exception' }, { status: 500 });
  }
}
