import crypto from 'node:crypto';
import {
  ALLOWED_RESOURCE_TYPES,
  AllowedResourceExtension,
  getMaxLearningResourceBytes,
  LEARNING_RESOURCES_BUCKET,
} from './learning-constants';

const MAX_ZIP_ENTRIES = 250;
const MAX_ZIP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_ZIP_COMPRESSION_RATIO = 20;

const BLOCKED_ARCHIVE_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.sh',
  '.js',
  '.mjs',
  '.cjs',
  '.vbs',
  '.ps1',
  '.msi',
  '.dll',
  '.scr',
  '.app',
  '.com',
  '.pif',
  '.jar',
]);

function getSupabaseStorageConfig() {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for learning resource storage.');
  }
  return { url, key };
}

export function generateOpaqueResourcePath(extension: AllowedResourceExtension): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `resources/${yyyy}/${mm}/${crypto.randomUUID()}.${extension}`;
}

export function computeSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function validateZipEntryName(name: string): void {
  if (!name || name.includes('\0')) {
    throw new Error('Invalid archive entry name.');
  }
  const normalized = name.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.split('/').some((seg) => seg === '..')
  ) {
    throw new Error(`Archive contains unsafe path traversal entry: ${name}`);
  }
  const lower = normalized.toLowerCase();
  for (const ext of BLOCKED_ARCHIVE_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      throw new Error(`Archive contains disallowed executable file type (${ext}).`);
    }
  }
}

/**
 * Inspects ZIP End-of-Central-Directory and Central Directory headers without full decompression.
 * Guards against ZIP bombs, encrypted archives, malformed offsets, path traversal, and verifies OOXML entries.
 */
export function inspectZipAndOoxml(
  buf: Buffer,
  expectedExtension: 'zip' | 'docx' | 'xlsx'
): { entryNames: string[] } {
  if (buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    throw new Error('Invalid ZIP/OOXML signature.');
  }

  // Locate End of Central Directory (0x06054b50) scanning backwards (max comment 65535)
  const minOffset = Math.max(0, buf.length - 22 - 65535);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Malformed ZIP archive: missing central directory.');
  }

  const diskNumber = buf.readUInt16LE(eocdOffset + 4);
  const cdDisk = buf.readUInt16LE(eocdOffset + 6);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (diskNumber !== 0 || cdDisk !== 0) {
    throw new Error('Multi-disk ZIP archives are not supported.');
  }
  if (totalEntries === 0 || totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(`Archive entry count (${totalEntries}) is outside allowed bounds (1-${MAX_ZIP_ENTRIES}).`);
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('Malformed ZIP archive: central directory exceeds bounds.');
  }

  const entryNames: string[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > eocdOffset || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Malformed ZIP central directory header.');
    }

    const flags = buf.readUInt16LE(cursor + 8);
    if ((flags & 0x0001) !== 0) {
      throw new Error('Encrypted ZIP/OOXML archives are not allowed.');
    }

    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const fileNameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);

    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new Error('ZIP64 archives are not supported.');
    }

    if (cursor + 46 + fileNameLen + extraLen + commentLen > eocdOffset) {
      throw new Error('Malformed ZIP entry bounds.');
    }

    const name = buf.subarray(cursor + 46, cursor + 46 + fileNameLen).toString('utf8');
    validateZipEntryName(name);
    entryNames.push(name);

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('Archive uncompressed size exceeds 100 MB safety limit.');
    }

    const ratio = uncompressedSize / Math.max(compressedSize, 1);
    if (uncompressedSize > 1024 * 1024 && ratio > MAX_ZIP_COMPRESSION_RATIO) {
      throw new Error('Archive rejected: suspicious compression ratio (potential ZIP bomb).');
    }

    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  if (expectedExtension === 'docx') {
    if (!entryNames.includes('[Content_Types].xml') || !entryNames.some((n) => n === 'word/document.xml')) {
      throw new Error('Invalid DOCX structure: missing required Word OOXML entries.');
    }
  } else if (expectedExtension === 'xlsx') {
    if (!entryNames.includes('[Content_Types].xml') || !entryNames.some((n) => n === 'xl/workbook.xml')) {
      throw new Error('Invalid XLSX structure: missing required Excel OOXML entries.');
    }
  }

  return { entryNames };
}

/**
 * RFC 4180 CSV parser + cell-level spreadsheet formula-injection validator.
 * Never silently mutates the uploaded file; rejects dangerous formula cells outright.
 */
export function validateSafeCsv(buf: Buffer): void {
  if (buf.includes(0x00)) {
    throw new Error('CSV file contains null bytes.');
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  const head = text.slice(0, 512).trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<script')) {
    throw new Error('CSV file contains disallowed HTML/script content.');
  }

  // Parse cells respecting quotes and CRLF/LF
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === '\n' || ch === '\r') {
      cells.push(current);
      current = '';
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else {
      current += ch;
    }
  }
  cells.push(current);

  if (inQuotes) {
    throw new Error('Malformed CSV: unterminated quoted field.');
  }

  // Strip ASCII + Unicode whitespace/BOM/control chars before checking formula prefixes
  const leadingWsRegex = /^[\s\u00A0\u1680\u2000-\u200F\u2028\u2029\u202F\u205F\u3000\uFEFF]+/;
  const numericLiteralRegex = /^-\d+(\.\d+)?$/;

  for (const rawCell of cells) {
    if (!rawCell) continue;
    // Check raw leading tab/CR before stripping whitespace
    if (/^[\t\r]/.test(rawCell)) {
      throw new Error('CSV rejected: cell starts with tab or carriage-return formula trigger.');
    }
    const trimmed = rawCell.replace(leadingWsRegex, '');
    if (!trimmed) continue;

    const firstChar = trimmed[0];
    if (firstChar === '=' || firstChar === '+' || firstChar === '@') {
      throw new Error('CSV rejected: spreadsheet formula injection prefix detected.');
    }
    if (firstChar === '-' && !numericLiteralRegex.test(trimmed)) {
      throw new Error('CSV rejected: non-numeric cell starting with "-" is disallowed.');
    }
  }
}

export function validateLearningResourceFile(
  buf: Buffer,
  originalFilename: string,
  claimedMimeType: string
): { extension: AllowedResourceExtension; canonicalMimeType: string; sha256: string } {
  const maxBytes = getMaxLearningResourceBytes();
  if (buf.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buf.length > maxBytes) {
    throw new Error(`File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }

  const extMatch = originalFilename.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1] as AllowedResourceExtension | undefined;
  if (!ext || !(ext in ALLOWED_RESOURCE_TYPES)) {
    throw new Error('Unsupported file extension. Allowed: PDF, DOCX, XLSX, CSV, ZIP.');
  }

  const allowedMimes = ALLOWED_RESOURCE_TYPES[ext].mimeTypes;
  if (claimedMimeType && !allowedMimes.includes(claimedMimeType.toLowerCase())) {
    throw new Error(`MIME type "${claimedMimeType}" does not match .${ext} file.`);
  }

  if (ext === 'pdf') {
    if (buf.length < 5 || buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('Invalid PDF file signature.');
    }
  } else if (ext === 'csv') {
    validateSafeCsv(buf);
  } else {
    inspectZipAndOoxml(buf, ext);
  }

  return {
    extension: ext,
    canonicalMimeType: allowedMimes[0],
    sha256: computeSha256(buf),
  };
}

const STORAGE_FETCH_TIMEOUT_MS = 30_000;

async function safeLearningStorageFetch(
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

export async function uploadLearningResourceObject(
  storagePath: string,
  buf: Buffer,
  contentType: string
): Promise<void> {
  const { url, key } = getSupabaseStorageConfig();
  const res = await safeLearningStorageFetch(
    `${url}/storage/v1/object/${LEARNING_RESOURCES_BUCKET}/${storagePath}`,
    {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': contentType,
        'x-upsert': 'false',
      },
      body: new Uint8Array(buf),
    },
    key
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Storage upload failed (${res.status}): ${errText}`);
  }
}

export async function createSignedLearningResourceUrl(
  storagePath: string,
  downloadFilename: string,
  expiresInSeconds = 60
): Promise<string> {
  const { url, key } = getSupabaseStorageConfig();
  const res = await safeLearningStorageFetch(
    `${url}/storage/v1/object/sign/${LEARNING_RESOURCES_BUCKET}/${storagePath}`,
    {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        expiresIn: expiresInSeconds,
        download: downloadFilename,
      }),
    },
    key
  );

  if (!res.ok) {
    throw new Error(`Failed to generate signed download URL (${res.status}).`);
  }

  const data = (await res.json()) as { signedURL?: string };
  if (!data.signedURL) {
    throw new Error('Storage did not return a signed URL.');
  }

  return data.signedURL.startsWith('http') ? data.signedURL : `${url}/storage/v1${data.signedURL}`;
}

export async function deleteLearningResourceObject(storagePath: string): Promise<void> {
  const { url, key } = getSupabaseStorageConfig();
  const res = await safeLearningStorageFetch(
    `${url}/storage/v1/object/${LEARNING_RESOURCES_BUCKET}`,
    {
      method: 'DELETE',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes: [storagePath] }),
    },
    key
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Storage object delete failed (${res.status}): ${errText}`);
  }
}
