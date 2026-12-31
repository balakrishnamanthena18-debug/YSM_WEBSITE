import crypto from 'node:crypto';

export type RazorpayMode = 'test' | 'live';

export interface RazorpayModeStatus {
  mode: RazorpayMode;
  allowLivePayments: boolean;
  keyPrefix: 'rzp_test' | 'rzp_live' | 'missing' | 'invalid';
  keysMatch: boolean;
  paymentsEnabled: boolean;
  reason?: string;
}

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret?: string;
  isTestMode: boolean;
  mode: RazorpayMode;
  allowLivePayments: boolean;
}

function classifyKeyPrefix(keyId: string): RazorpayModeStatus['keyPrefix'] {
  if (!keyId) return 'missing';
  if (keyId.startsWith('rzp_test_')) return 'rzp_test';
  if (keyId.startsWith('rzp_live_')) return 'rzp_live';
  return 'invalid';
}

export function getRazorpayModeStatus(env: NodeJS.ProcessEnv = process.env): RazorpayModeStatus {
  const rawMode = (env.RAZORPAY_MODE || '').trim().toLowerCase();
  const modeValid = rawMode === '' || rawMode === 'test' || rawMode === 'live';
  const mode: RazorpayMode = rawMode === 'live' ? 'live' : 'test';
  const allowLivePayments = (env.ALLOW_LIVE_PAYMENTS || '').trim().toLowerCase() === 'true';

  const keyId = (env.RAZORPAY_KEY_ID || '').trim();
  const publicKeyId = (env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '').trim();
  const keySecret = (env.RAZORPAY_KEY_SECRET || '').trim();
  const keyPrefix = classifyKeyPrefix(keyId);
  const keysMatch = !publicKeyId || publicKeyId === keyId;

  if (!modeValid) {
    return {
      mode: 'test',
      allowLivePayments: false,
      keyPrefix,
      keysMatch,
      paymentsEnabled: false,
      reason: 'Invalid RAZORPAY_MODE value. Allowed values are "test" or "live".',
    };
  }

  if (!keyId || !keySecret) {
    return {
      mode,
      allowLivePayments,
      keyPrefix,
      keysMatch,
      paymentsEnabled: false,
      reason: 'Razorpay credentials are not configured in this environment.',
    };
  }

  if (!keysMatch) {
    return {
      mode,
      allowLivePayments,
      keyPrefix,
      keysMatch: false,
      paymentsEnabled: false,
      reason: 'Configuration mismatch: NEXT_PUBLIC_RAZORPAY_KEY_ID does not match RAZORPAY_KEY_ID.',
    };
  }

  if (mode === 'test') {
    if (keyPrefix === 'rzp_live') {
      return {
        mode,
        allowLivePayments,
        keyPrefix,
        keysMatch,
        paymentsEnabled: false,
        reason: 'Blocked: Razorpay must remain in TEST MODE. Live credentials cannot be used when RAZORPAY_MODE=test.',
      };
    }
    if (keyPrefix !== 'rzp_test') {
      return {
        mode,
        allowLivePayments,
        keyPrefix,
        keysMatch,
        paymentsEnabled: false,
        reason: 'Invalid Razorpay key prefix for TEST mode.',
      };
    }
    return {
      mode: 'test',
      allowLivePayments: false,
      keyPrefix,
      keysMatch,
      paymentsEnabled: true,
    };
  }

  // mode === 'live'
  if (keyPrefix === 'rzp_test') {
    return {
      mode: 'live',
      allowLivePayments,
      keyPrefix,
      keysMatch,
      paymentsEnabled: false,
      reason: 'Configuration mismatch: Test credentials (rzp_test_) cannot be used when RAZORPAY_MODE=live.',
    };
  }
  if (keyPrefix !== 'rzp_live') {
    return {
      mode: 'live',
      allowLivePayments,
      keyPrefix,
      keysMatch,
      paymentsEnabled: false,
      reason: 'Invalid Razorpay key prefix for LIVE mode.',
    };
  }
  if (!allowLivePayments) {
    return {
      mode: 'live',
      allowLivePayments: false,
      keyPrefix,
      keysMatch,
      paymentsEnabled: false,
      reason: 'LIVE MODE PREPARED — PAYMENTS DISABLED. Set ALLOW_LIVE_PAYMENTS=true to enable real charges.',
    };
  }

  return {
    mode: 'live',
    allowLivePayments: true,
    keyPrefix,
    keysMatch,
    paymentsEnabled: true,
  };
}

export function getRazorpayConfig(): RazorpayConfig | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || undefined;
  if (!keyId || !keySecret) return null;

  const status = getRazorpayModeStatus();
  const isTestMode = keyId.startsWith('rzp_test_');
  return {
    keyId,
    keySecret,
    webhookSecret,
    isTestMode,
    mode: status.mode,
    allowLivePayments: status.allowLivePayments,
  };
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

const RAZORPAY_FETCH_TIMEOUT_MS = 15_000;

function redactRazorpaySecrets(input: string, secrets: Array<string | undefined>): string {
  let out = String(input ?? '');
  for (const s of secrets) {
    if (s && s.length >= 4) {
      out = out.split(s).join('[REDACTED]');
    }
  }
  return out;
}

async function safeRazorpayFetch(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  secrets: Array<string | undefined>
): Promise<Response> {
  try {
    return await fetchImpl(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(RAZORPAY_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : 'Error';
    const rawMsg = err instanceof Error ? err.message : String(err);
    const causeMsg =
      err && typeof err === 'object' && 'cause' in err && err.cause instanceof Error
        ? err.cause.message
        : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new Error('RAZORPAY_HTTP_TIMEOUT');
    }
    if (/redirect/i.test(rawMsg) || /redirect/i.test(causeMsg)) {
      throw new Error('RAZORPAY_HTTP_REDIRECT_BLOCKED');
    }
    const safeMsg = redactRazorpaySecrets(rawMsg, secrets).slice(0, 120);
    console.error('[RAZORPAY_HTTP_ERROR]', { errorName: name, message: safeMsg });
    throw new Error('RAZORPAY_HTTP_NETWORK_ERROR');
  }
}

export function toPaise(amountInr: number): number | null {
  if (typeof amountInr !== 'number' || !Number.isFinite(amountInr) || amountInr < 0) {
    return null;
  }
  const scaled = amountInr * 100;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 1e-6) {
    return null;
  }
  return rounded;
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
  if (!params.configOverride) {
    const modeStatus = getRazorpayModeStatus();
    if (!modeStatus.paymentsEnabled) {
      return {
        ok: false,
        error: modeStatus.reason || 'Blocked: Razorpay must remain in TEST MODE.',
      };
    }
  }
  if (!cfg.isTestMode) {
    if (cfg.mode !== 'live' || !cfg.allowLivePayments || !cfg.keyId.startsWith('rzp_live_')) {
      return {
        ok: false,
        error:
          cfg.mode === 'live'
            ? 'LIVE MODE PREPARED — PAYMENTS DISABLED. Real payment creation is disabled in this environment.'
            : 'Blocked: Razorpay must remain in TEST MODE.',
      };
    }
  } else if (cfg.mode === 'live') {
    return {
      ok: false,
      error: 'Configuration mismatch: Test credentials (rzp_test_) cannot be used when RAZORPAY_MODE=live.',
    };
  }

  const expectedPaise = toPaise(params.amountInr);
  if (expectedPaise === null || expectedPaise <= 0) {
    return { ok: false, error: 'Invalid payable amount.' };
  }
  const amountPaise = expectedPaise;

  const f = params.fetchImpl ?? fetch;
  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');

  let res: Response;
  try {
    res = await safeRazorpayFetch(
      f,
      'https://api.razorpay.com/v1/orders',
      {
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
      },
      [cfg.keySecret, auth, cfg.keyId]
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'RAZORPAY_HTTP_TIMEOUT') {
      return { ok: false, error: 'Payment gateway request timed out. Please try again.' };
    }
    if (code === 'RAZORPAY_HTTP_REDIRECT_BLOCKED') {
      return { ok: false, error: 'Payment gateway request blocked due to unexpected redirect.' };
    }
    return { ok: false, error: 'Unable to reach payment gateway right now. Please try again.' };
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const redactedErr = redactRazorpaySecrets(errText, [cfg.keySecret, auth, cfg.keyId]);
    console.error('[RAZORPAY_ORDER_FAILED]', {
      status: res.status,
      detail: redactedErr.slice(0, 120),
    });
    return { ok: false, error: `Razorpay order creation failed (HTTP ${res.status}).` };
  }

  const data = (await res.json()) as GatewayOrderResult;
  if (
    typeof data?.amount !== 'number' ||
    !Number.isInteger(data.amount) ||
    data.amount !== amountPaise ||
    typeof data?.currency !== 'string' ||
    data.currency.trim().toUpperCase() !== 'INR'
  ) {
    console.error('[RAZORPAY_ORDER_AMOUNT_MISMATCH]', {
      expectedPaise: amountPaise,
      receivedPaise: data?.amount,
      receivedCurrency: data?.currency,
    });
    return {
      ok: false,
      error: 'Payment amount mismatch detected with Razorpay. Please refresh checkout and try again.',
    };
  }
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
  let res: Response;
  try {
    res = await safeRazorpayFetch(
      f,
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.razorpayPaymentId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Basic ${auth}` },
      },
      [cfg.keySecret, auth, cfg.keyId]
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'RAZORPAY_HTTP_TIMEOUT') {
      return { ok: false, error: 'Razorpay payment lookup timed out.' };
    }
    if (code === 'RAZORPAY_HTTP_REDIRECT_BLOCKED') {
      return { ok: false, error: 'Razorpay payment lookup blocked due to unexpected redirect.' };
    }
    return { ok: false, error: 'Razorpay payment lookup failed.' };
  }

  if (!res.ok) {
    return { ok: false, error: `Razorpay payment lookup failed (HTTP ${res.status}).` };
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
  let res: Response;
  try {
    res = await safeRazorpayFetch(
      f,
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(params.razorpayOrderId)}/payments`,
      {
        method: 'GET',
        headers: { Authorization: `Basic ${auth}` },
      },
      [cfg.keySecret, auth, cfg.keyId]
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'RAZORPAY_HTTP_TIMEOUT') {
      return { ok: false, error: 'Razorpay order payments lookup timed out.' };
    }
    if (code === 'RAZORPAY_HTTP_REDIRECT_BLOCKED') {
      return { ok: false, error: 'Razorpay order payments lookup blocked due to unexpected redirect.' };
    }
    return { ok: false, error: 'Razorpay order payments lookup failed.' };
  }

  if (!res.ok) {
    return { ok: false, error: `Razorpay order payments lookup failed (HTTP ${res.status}).` };
  }
  const data = (await res.json()) as { items?: GatewayPaymentEntity[] };
  return { ok: true, items: data.items || [] };
}
