'use client';

export function buildRecoveryCodesText(codes: string[], issuedAt = new Date()): string {
  const lines = [
    'YSM INFOTECH LMS — TWO-FACTOR AUTHENTICATION RECOVERY CODES',
    '==========================================================',
    `Generated: ${issuedAt.toISOString()}`,
    `Remaining Single-Use Codes: ${codes.length}`,
    '',
    'IMPORTANT SECURITY INSTRUCTIONS:',
    '- These recovery codes are shown ONLY ONCE during MFA enrollment.',
    '- Once you close the enrollment screen, these codes cannot be viewed or downloaded again.',
    '- Each recovery code can be used ONLY ONCE to sign in if you lose access to your authenticator app.',
    '- Store this file in a secure password manager or offline safe location.',
    '',
    'YOUR RECOVERY CODES:',
    ...codes.map((code, idx) => `${String(idx + 1).padStart(2, ' ')}. ${code}`),
    '',
  ];
  return lines.join('\n');
}

function escapePdfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Generates a valid, self-contained PDF 1.4 document in memory containing the
 * 8 recovery codes and security instructions using built-in Type1 fonts.
 */
export function buildRecoveryCodesPdfBytes(codes: string[], issuedAt = new Date()): Uint8Array {
  const streamLines: string[] = [
    'BT',
    '/F2 18 Tf',
    '54 740 Td',
    `(${escapePdfText('YSM INFOTECH LMS')}) Tj`,
    '/F1 13 Tf',
    '0 -22 Td',
    `(${escapePdfText('Two-Factor Authentication (MFA) Recovery Codes')}) Tj`,
    '/F1 9.5 Tf',
    '0 -18 Td',
    `(${escapePdfText(`Generated: ${issuedAt.toUTCString()}   |   Remaining Codes: ${codes.length}`)}) Tj`,
    '0 -22 Td',
    '/F2 10.5 Tf',
    `(${escapePdfText('IMPORTANT SECURITY INSTRUCTIONS:')}) Tj`,
    '/F1 9.5 Tf',
    '0 -15 Td',
    `(${escapePdfText('- Shown ONLY ONCE. Once closed, these codes cannot be downloaded again.')}) Tj`,
    '0 -14 Td',
    `(${escapePdfText('- Each recovery code is single-use and becomes invalid immediately after use.')}) Tj`,
    '0 -14 Td',
    `(${escapePdfText('- Keep this printout in a secure location. Do not share with anyone.')}) Tj`,
    '0 -26 Td',
    '/F2 11 Tf',
    `(${escapePdfText('SINGLE-USE RECOVERY CODES:')}) Tj`,
    '/F3 13 Tf',
    '0 -8 Td',
  ];

  codes.forEach((code, idx) => {
    streamLines.push('0 -20 Td');
    streamLines.push(`(${escapePdfText(`${String(idx + 1).padStart(2, ' ')}.  ${code}`)}) Tj`);
  });

  streamLines.push('ET');
  const contentStream = streamLines.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n',
    `7 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}

function triggerClientDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function downloadRecoveryCodesTxt(codes: string[]): void {
  const content = buildRecoveryCodesText(codes);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerClientDownload(blob, 'YSM-INFOTECH-Recovery-Codes.txt');
}

export function downloadRecoveryCodesPdf(codes: string[]): void {
  const bytes = buildRecoveryCodesPdfBytes(codes);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  triggerClientDownload(blob, 'YSM-INFOTECH-Recovery-Codes.pdf');
}
