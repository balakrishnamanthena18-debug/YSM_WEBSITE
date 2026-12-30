import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildQrMatrix } from '../src/lib/certificates/qr-svg.ts';

// 1. Verify QR matrix generation for public verification URL
const url = 'https://ysminfotech.com/verify?code=YSM-CERT-2026-A1B2C3D4';
const matrix = buildQrMatrix(url);
const size = matrix.length;
assert.ok(size >= 29 && (size - 17) % 4 === 0, `Valid QR size expected, got ${size}`);
for (const row of matrix) {
  assert.equal(row.length, size);
}
// Verify 7x7 finder pattern corners are dark
assert.equal(matrix[0][0], true);
assert.equal(matrix[3][3], true);
assert.equal(matrix[0][size - 1], true);
assert.equal(matrix[size - 1][0], true);
assert.equal(matrix[size - 8][8], true);

// 2. Verify YsmBrandedCertificate brand tokens, A4 landscape, logo, QR, and long-name handling
const certSrc = fs.readFileSync(path.resolve('src/components/certificates/YsmBrandedCertificate.tsx'), 'utf8');
for (const hex of ['#102B46', '#1769AA', '#168C83', '#F5F3EE']) {
  assert.ok(certSrc.includes(hex), `Missing brand color ${hex}`);
}
assert.match(certSrc, /aspect-\[297\/210\]/);
assert.match(certSrc, /print:w-\[297mm\] print:h-\[210mm\]/);
assert.match(certSrc, /\/images\/logo\/ysm-brand-logo\.png/);
assert.match(certSrc, /Certificate of Achievement/);
assert.match(certSrc, /Authorized Signatory/);
assert.match(certSrc, /\/verify\?code=/);
assert.match(certSrc, /SCAN TO VERIFY/);
assert.match(certSrc, /Verify this certificate online:/);
assert.match(certSrc, /<a[\s\S]*href=\{verifyUrl\}[\s\S]*underline/);
assert.match(certSrc, /studentName\.length > 34/);

const verifyPageSrc = fs.readFileSync(path.resolve('src/app/verify/page.tsx'), 'utf8');
assert.match(verifyPageSrc, /\/images\/logo\/ysm-brand-logo\.png/);

// 3. Verify A4 landscape print rules in globals.css
const cssSrc = fs.readFileSync(path.resolve('src/app/globals.css'), 'utf8');
assert.match(cssSrc, /size:\s*A4 landscape/);
assert.match(cssSrc, /@media print[\s\S]*aside[\s\S]*display:\s*none !important/);

console.log('ALL_BRANDED_CERTIFICATE_DESIGN_TESTS_PASSED');
