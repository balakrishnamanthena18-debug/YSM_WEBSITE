import crypto from 'node:crypto';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret?: string;
  isTestMode: boolean;
}

export function getRazorpayConfig(): RazorpayConfig | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || undefined;
  if (!keyId || !keySecret) return null;

  const isTestMode = keyId.startsWith('rzp_test_');
  return { keyId, keySecret, webhookSecret, isTestMode };
}

export function verifyRazorpayPaymentSignature(params: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  secretOverride?: string;
}): boolean {
  const secret = params.secretOverride ?? process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!secret || !params.razorpayOrderId || !params.razorpayPaymentId || !params.razorpaySignature) {
    return false;
  }

  const body = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
  const sigBuf = Buffer.from(params.razorpaySignature.trim(), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signature: string;
  secretOverride?: string;
}): boolean {
  const secret = params.secretOverride ?? process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret || !params.signature) return false;

  const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex');
  const sigBuf = Buffer.from(params.signature.trim(), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

export interface GatewayOrderResult {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export interface GatewayPaymentEntity {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  method?: string;
  error_code?: string | null;
  error_description?: string | null;
}

export async function createGatewayOrder(params: {
  amountInr: number;
  receipt: string;
  notes?: Record<string, string>;
  configOverride?: RazorpayConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; order: GatewayOrderResult } | { ok: false; error: string }> {
  const cfg = params.configOverride ?? getRazorpayConfig();
  if (!cfg) {
    return { ok: false, error: 'Razorpay credentials are not configured.' };
  }
  if (!cfg.isTestMode) {
    return { ok: false, error: 'Blocked: Razorpay must remain in TEST MODE.' };
  }

  const amountPaise = Math.round(params.amountInr * 100);
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    return { ok: false, error: 'Invalid payable amount.' };
  }

  const f = params.fetchImpl ?? fetch;
  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');

  const res = await f('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt: params.receipt.slice(0, 40),
      notes: params.notes || {},
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { ok: false, error: `Razorpay order creation failed (${res.status}): ${errText.slice(0, 120)}` };
  }

  const data = (await res.json()) as GatewayOrderResult;
  return { ok: true, order: data };
}

export async function fetchGatewayPayment(params: {
  razorpayPaymentId: string;
  configOverride?: RazorpayConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; payment: GatewayPaymentEntity } | { ok: false; error: string }> {
  const cfg = params.configOverride ?? getRazorpayConfig();
  if (!cfg) return { ok: false, error: 'Razorpay credentials are not configured.' };

  const f = params.fetchImpl ?? fetch;
  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
  const res = await f(`https://api.razorpay.com/v1/payments/${encodeURIComponent(params.razorpayPaymentId)}`, {
    method: 'GET',
    headers: { Authorization: `Basic ${auth}` },
  });

  if (!res.ok) {
    return { ok: false, error: `Razorpay payment lookup failed (${res.status})` };
  }
  const payment = (await res.json()) as GatewayPaymentEntity;
  return { ok: true, payment };
}

export async function fetchGatewayOrderPayments(params: {
  razorpayOrderId: string;
  configOverride?: RazorpayConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; items: GatewayPaymentEntity[] } | { ok: false; error: string }> {
  const cfg = params.configOverride ?? getRazorpayConfig();
  if (!cfg) return { ok: false, error: 'Razorpay credentials are not configured.' };

  const f = params.fetchImpl ?? fetch;
  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
  const res = await f(
    `https://api.razorpay.com/v1/orders/${encodeURIComponent(params.razorpayOrderId)}/payments`,
    {
      method: 'GET',
      headers: { Authorization: `Basic ${auth}` },
    }
  );

  if (!res.ok) {
    return { ok: false, error: `Razorpay order payments lookup failed (${res.status})` };
  }
  const data = (await res.json()) as { items?: GatewayPaymentEntity[] };
  return { ok: true, items: data.items || [] };
}
