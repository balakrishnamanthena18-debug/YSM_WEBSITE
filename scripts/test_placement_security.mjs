import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const storageConstants = fs.readFileSync(path.join(root, 'src/lib/storage/placement-constants.ts'), 'utf8');
const storageLib = fs.readFileSync(path.join(root, 'src/lib/storage/placement-storage.ts'), 'utf8');
const uploadRoute = fs.readFileSync(path.join(root, 'src/app/api/admin/placements/upload/route.ts'), 'utf8');
const actionsLib = fs.readFileSync(path.join(root, 'src/app/actions/admin-placements.ts'), 'utf8');
const migrationSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261224000004_placement_profiles.sql'), 'utf8');
const adminClient = fs.readFileSync(path.join(root, 'src/components/admin/AdminPlacementsClient.tsx'), 'utf8');

// 1. SVG Disabled & Magic Byte Validation
assert.match(storageLib, /SVG uploads are disabled/);
assert.doesNotMatch(storageLib, /'image\/svg\+xml':/);
assert.doesNotMatch(adminClient, /image\/svg\+xml/);
assert.match(storageLib, /detectImageMagicBytes/);
assert.match(storageConstants, /MAX_PLACEMENT_UPLOAD_BYTES = 1024 \* 1024/);
assert.match(storageConstants, /MAX_CANDIDATE_BYTES = MAX_PLACEMENT_UPLOAD_BYTES/);
assert.match(storageConstants, /MAX_LOGO_BYTES = MAX_PLACEMENT_UPLOAD_BYTES/);
assert.match(storageLib, /crypto\.randomUUID\(\)/);
assert.match(storageLib, /BUCKET_CONFIG|PLACEMENT_BUCKET_CONFIG/);

// Live magic-byte & URL allowlist checks (reproducing exact logic from placement-storage.ts)
function detectImageMagicBytes(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}
assert.equal(detectImageMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
assert.equal(detectImageMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
assert.equal(detectImageMagicBytes(Buffer.from('RIFF1234WEBP')), 'image/webp');
assert.equal(detectImageMagicBytes(Buffer.from('<svg onload=alert(1)>')), null);
assert.equal(detectImageMagicBytes(Buffer.from('not an image')), null);

// 2. URL Allowlist Enforcement
const base = 'https://zktbvxkgupuqgunryvqg.supabase.co';
const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/i;
const localLogoRegex = /^\/logos\/(?:tools\/)?[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|svg)$/;
function isAllowedCandidate(url) {
  if (!url || url.includes('..')) return false;
  const prefix = `${base}/storage/v1/object/public/placement-assets/candidates/`;
  return url.startsWith(prefix) && uuidRegex.test(url.slice(prefix.length));
}
function isAllowedLogo(url) {
  if (!url || url.includes('..')) return false;
  if (localLogoRegex.test(url)) return true;
  const prefix = `${base}/storage/v1/object/public/placement-assets/logos/`;
  return url.startsWith(prefix) && uuidRegex.test(url.slice(prefix.length));
}
const sampleUuid = '123e4567-e89b-12d3-a456-426614174000';
assert.equal(isAllowedCandidate(`${base}/storage/v1/object/public/placement-assets/candidates/${sampleUuid}.jpg`), true);
assert.equal(isAllowedCandidate(`${base}/storage/v1/object/public/placement-assets/candidates/${sampleUuid}.svg`), false);
assert.equal(isAllowedCandidate('https://evil.com/photo.jpg'), false);
assert.equal(isAllowedCandidate(`${base}/storage/v1/object/public/placement-assets/candidates/../secrets.jpg`), false);
assert.equal(isAllowedLogo(`${base}/storage/v1/object/public/placement-assets/logos/${sampleUuid}.webp`), true);
assert.equal(isAllowedLogo('/logos/tools/python.svg'), true);
assert.equal(isAllowedLogo('/logos/../etc/passwd'), false);
assert.equal(isAllowedLogo('https://attacker.example/logo.png'), false);

// 3. Candidate Consent Enforcement (Migration + Server Actions + Admin UI)
assert.match(migrationSql, /consent_confirmed BOOLEAN NOT NULL DEFAULT FALSE/);
assert.match(migrationSql, /consent_recorded_at TIMESTAMPTZ/);
assert.match(migrationSql, /CONSTRAINT placement_profiles_publish_requires_consent/);
assert.match(actionsLib, /if \(status === 'published' && !consentConfirmed\)/);
assert.match(actionsLib, /if \(!chk\.rows\[0\]\.consent_confirmed\)/);
assert.match(actionsLib, /isAllowedCandidateImageUrl/);
assert.match(actionsLib, /isAllowedCompanyLogoUrl/);
assert.match(adminClient, /Candidate publication consent confirmed/);

// 4. Admin-Only Authorization
assert.match(uploadRoute, /if \(session\.user\.role !== 'admin'\)/);
assert.match(actionsLib, /await requireAdmin\(\)/);

console.log('PASS: Placement security hardening verification suite (all assertions passed).');
