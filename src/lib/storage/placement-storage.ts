import crypto from 'node:crypto';
import {
  MAX_CANDIDATE_BYTES,
  MAX_LOGO_BYTES,
  MAX_PLACEMENT_UPLOAD_BYTES,
  PLACEMENT_BUCKET,
} from './placement-constants';

export { MAX_CANDIDATE_BYTES, MAX_LOGO_BYTES, MAX_PLACEMENT_UPLOAD_BYTES, PLACEMENT_BUCKET };

export const ALLOWED_IMAGE_MIME_TYPES: Record<string, 'jpg' | 'png' | 'webp'> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const PLACEMENT_BUCKET_CONFIG = {
  id: PLACEMENT_BUCKET,
  name: PLACEMENT_BUCKET,
  public: true,
  file_size_limit: MAX_CANDIDATE_BYTES,
  allowed_mime_types: Object.keys(ALLOWED_IMAGE_MIME_TYPES),
} as const;

const UUID_ASSET_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;
const LOCAL_LOGO_ALLOWLIST_REGEX = /^\/logos\/(?:tools\/)?[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|svg)$/;

export function detectImageMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function getSupabasePublicBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

function getStorageCredentials(): { supabaseUrl: string; serviceRoleKey: string } {
  const supabaseUrl = getSupabasePublicBaseUrl();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Supabase Storage credentials are not configured on the server.');
  }
  return { supabaseUrl, serviceRoleKey };
}

export function isAllowedCandidateImageUrl(url: string, supabaseBaseOverride?: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed.includes('..')) return false;
  const base = (supabaseBaseOverride ?? getSupabasePublicBaseUrl()).replace(/\/+$/, '');
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/${PLACEMENT_BUCKET}/candidates/`;
  if (!trimmed.startsWith(prefix)) return false;
  const fileName = trimmed.slice(prefix.length);
  return UUID_ASSET_REGEX.test(fileName);
}

export function isAllowedCompanyLogoUrl(url: string, supabaseBaseOverride?: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed.includes('..')) return false;
  if (LOCAL_LOGO_ALLOWLIST_REGEX.test(trimmed)) {
    return true;
  }
  const base = (supabaseBaseOverride ?? getSupabasePublicBaseUrl()).replace(/\/+$/, '');
  if (!base) return false;
  const prefix = `${base}/storage/v1/object/public/${PLACEMENT_BUCKET}/logos/`;
  if (!trimmed.startsWith(prefix)) return false;
  const fileName = trimmed.slice(prefix.length);
  return UUID_ASSET_REGEX.test(fileName);
}

const STORAGE_FETCH_TIMEOUT_MS = 30_000;

async function safePlacementStorageFetch(
  url: string,
  init: RequestInit,
  serviceRoleKey: string
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(STORAGE_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : 'Error';
    const rawMsg = err instanceof Error ? err.message : String(err);
    const causeMsg =
      err && typeof err === 'object' && 'cause' in err && err.cause instanceof Error
        ? err.cause.message
        : '';
    const redacted = (serviceRoleKey ? rawMsg.split(serviceRoleKey).join('[REDACTED]') : rawMsg).slice(0, 200);
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new Error(`Storage request timed out after ${STORAGE_FETCH_TIMEOUT_MS}ms.`);
    }
    if (/redirect/i.test(rawMsg) || /redirect/i.test(causeMsg)) {
      throw new Error('Storage request blocked: unexpected redirect rejected.');
    }
    throw new Error(`Storage network error: ${redacted}`);
  }
}

export async function uploadPlacementImage(params: {
  fileBuffer: Buffer;
  mimeType: string;
  kind: 'candidate' | 'logo';
}): Promise<{ publicUrl: string; objectPath: string }> {
  const maxBytes = params.kind === 'candidate' ? MAX_CANDIDATE_BYTES : MAX_LOGO_BYTES;

  if (params.mimeType === 'image/svg+xml') {
    throw new Error('SVG uploads are disabled for security. Upload JPEG, PNG, or WebP.');
  }

  const ext = ALLOWED_IMAGE_MIME_TYPES[params.mimeType];
  if (!ext) {
    throw new Error('Only JPEG, PNG, and WebP images are permitted.');
  }

  if (params.fileBuffer.byteLength === 0 || params.fileBuffer.byteLength > maxBytes) {
    throw new Error('Image file size must be between 1 byte and 1 MB (1,048,576 bytes).');
  }

  const detectedMime = detectImageMagicBytes(params.fileBuffer);
  if (!detectedMime || detectedMime !== params.mimeType) {
    throw new Error('File signature does not match declared JPEG, PNG, or WebP image type.');
  }

  const { supabaseUrl, serviceRoleKey } = getStorageCredentials();

  const checkRes = await safePlacementStorageFetch(
    `${supabaseUrl}/storage/v1/bucket/${PLACEMENT_BUCKET}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
      },
    },
    serviceRoleKey
  );
  if (!checkRes.ok) {
    throw new Error(`Storage bucket "${PLACEMENT_BUCKET}" is not provisioned yet.`);
  }

  const folder = params.kind === 'candidate' ? 'candidates' : 'logos';
  const safeName = `${crypto.randomUUID()}.${ext}`;
  const objectPath = `${folder}/${safeName}`;

  const uploadRes = await safePlacementStorageFetch(
    `${supabaseUrl}/storage/v1/object/${PLACEMENT_BUCKET}/${objectPath}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        'Content-Type': detectedMime,
        'x-upsert': 'false',
      },
      body: new Uint8Array(params.fileBuffer),
    },
    serviceRoleKey
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Storage upload failed (${uploadRes.status}): ${errText.slice(0, 120)}`);
  }

  return {
    objectPath,
    publicUrl: `${supabaseUrl}/storage/v1/object/public/${PLACEMENT_BUCKET}/${objectPath}`,
  };
}

export async function deletePlacementAssetByUrl(url?: string | null): Promise<void> {
  if (!url) return;
  const marker = `/storage/v1/object/public/${PLACEMENT_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return;

  const objectPath = url.slice(idx + marker.length);
  if (!objectPath || objectPath.includes('..')) return;
  if (!/^(candidates|logos)\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(objectPath)) return;

  try {
    const { supabaseUrl, serviceRoleKey } = getStorageCredentials();
    await safePlacementStorageFetch(
      `${supabaseUrl}/storage/v1/object/${PLACEMENT_BUCKET}/${objectPath}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          apikey: serviceRoleKey,
        },
      },
      serviceRoleKey
    );
  } catch {
    // Non-blocking cleanup
  }
}
