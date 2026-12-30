import type { AuthoritativePricingSummary } from './pricing-summary';

export interface ReceiptLineItem {
  courseTitle: string;
  deliveryType?: string;
  /** Historical order_items.unit_price (original MRP at order time), if known. */
  unitPrice: number;
  /** Historical order_items.discount_amount (course discount at order time). */
  discountAmount: number;
  /** Historical order_items.final_price (net price after course discount). */
  finalPrice: number;
}

export interface PaymentReceiptData {
  receiptNumber: string;
  orderNumber: string;
  razorpayPaymentId: string;
  paymentDateIst: string;
  paymentTimeIst: string;
  studentName: string;
  studentEmail: string;
  items: ReceiptLineItem[];
  pricing: AuthoritativePricingSummary;
  paymentMethod: string;
  generatedAtIst: string;
  supportEmail?: string;
  officialWebsite?: string;
}

function pdfEscape(input: string): string {
  // Replace non-ASCII symbols safely for built-in Type1 Helvetica (WinAnsiEncoding)
  const sanitized = String(input || '')
    .replace(/₹/g, 'INR ')
    .replace(/[•·]/g, '|')
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
  return sanitized.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function formatMoney(amount: number, currency: string): string {
  const code = (currency || 'INR').toUpperCase();
  const formatted = Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${code} ${formatted}`;
}

function truncateText(text: string, maxLen: number): string {
  const s = String(text || '').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 3)}...` : s;
}

function deliveryLabel(raw?: string): string {
  if (raw === 'LIVE_INSTRUCTOR_LED') return 'Live Training';
  if (raw === 'RECORDED_SELF_PACED') return 'E-Learning';
  return 'Course';
}

/**
 * Measure string width accurately enough for built-in Type1 Helvetica,
 * Helvetica-Bold, and Courier-Bold to keep right-aligned columns crisp.
 */
function measureTextWidth(str: string, font: 'F1' | 'F2' | 'F3', size: number): number {
  if (font === 'F3') {
    return str.length * size * 0.6;
  }
  const narrow = ' iIljtfr.,:;|\'!()[]';
  const wide = 'mwMWGOQD@%';
  let units = 0;
  for (const ch of str) {
    if (narrow.includes(ch)) units += 0.28;
    else if (wide.includes(ch)) units += 0.78;
    else if (ch >= 'A' && ch <= 'Z') units += font === 'F2' ? 0.66 : 0.62;
    else if (ch >= '0' && ch <= '9') units += 0.56;
    else units += font === 'F2' ? 0.54 : 0.5;
  }
  return units * size;
}

/**
 * Generates an authoritative, A4 (595 x 842 pt) PDF 1.4 Payment Receipt
 * styled with YSM Infotech's Ocean Teal-Blue brand identity.
 * Strictly a PAYMENT RECEIPT (not a GST tax invoice — no invented GSTIN/tax/address).
 */
export function buildPaymentReceiptPdf(data: PaymentReceiptData): Uint8Array {
  const W = 595;
  const H = 842;
  const M = 44;
  const contentW = W - M * 2;
  const cmds: string[] = [];

  const fillRgb = (r: number, g: number, b: number) =>
    cmds.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`);
  const strokeRgb = (r: number, g: number, b: number) =>
    cmds.push(`${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} RG`);
  const rectFill = (x: number, y: number, w: number, h: number) =>
    cmds.push(`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
  const rectStroke = (x: number, y: number, w: number, h: number, lw = 0.75) => {
    cmds.push(`${lw} w`);
    cmds.push(`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S`);
  };
  const hLine = (x1: number, y: number, x2: number, lw = 0.6) => {
    cmds.push(`${lw} w`);
    cmds.push(`${x1.toFixed(1)} ${y.toFixed(1)} m ${x2.toFixed(1)} ${y.toFixed(1)} l S`);
  };
  const text = (
    str: string,
    x: number,
    y: number,
    font: 'F1' | 'F2' | 'F3',
    size: number,
    align: 'left' | 'right' = 'left'
  ) => {
    const safe = pdfEscape(str);
    const drawX = align === 'right' ? x - measureTextWidth(safe, font, size) : x;
    cmds.push(`BT /${font} ${size} Tf 1 0 0 1 ${drawX.toFixed(1)} ${y.toFixed(1)} Tm (${safe}) Tj ET`);
  };

  // Top Header Band — Deep Ocean Teal-Blue (#082F3A)
  fillRgb(8, 47, 58);
  rectFill(0, H - 114, W, 114);

  // Accent Strip — Bright Teal (#0EA5B7)
  fillRgb(14, 165, 183);
  rectFill(0, H - 119, W, 5);

  // Header Brand
  fillRgb(255, 255, 255);
  text('YSM INFOTECH', M, H - 50, 'F2', 22);
  fillRgb(186, 230, 253);
  text('Professional IT Training & Technology Education', M, H - 70, 'F1', 9.5);

  // Header Right Document Title
  fillRgb(255, 255, 255);
  text('PAYMENT RECEIPT', W - M, H - 48, 'F2', 16, 'right');
  fillRgb(34, 211, 238);
  text('STATUS: PAID  |  VERIFIED', W - M, H - 68, 'F2', 8.5, 'right');
  fillRgb(215, 231, 237);
  text(`Receipt No: ${data.receiptNumber}`, W - M, H - 86, 'F3', 8, 'right');

  // Metadata Card Row
  let y = H - 150;
  fillRgb(242, 248, 250);
  rectFill(M, y - 92, contentW, 102);
  strokeRgb(215, 231, 237);
  rectStroke(M, y - 92, contentW, 102, 0.8);

  // Left Column: Received From
  fillRgb(9, 72, 96);
  text('RECEIVED FROM', M + 16, y - 10, 'F2', 8);
  fillRgb(8, 39, 52);
  text(truncateText(data.studentName || 'Student', 36), M + 16, y - 28, 'F2', 12);
  fillRgb(76, 102, 112);
  text(truncateText(data.studentEmail || 'Registered Student Account', 42), M + 16, y - 45, 'F1', 9.5);
  text('Payment Gateway: Razorpay', M + 16, y - 64, 'F1', 9);
  text(`Payment Method: ${truncateText(data.paymentMethod || 'Razorpay', 30)}`, M + 16, y - 78, 'F1', 9);

  // Right Column: Transaction Details
  const col2X = M + 270;
  fillRgb(9, 72, 96);
  text('TRANSACTION DETAILS', col2X, y - 10, 'F2', 8);
  fillRgb(76, 102, 112);
  text('Order Reference:', col2X, y - 28, 'F1', 8.5);
  fillRgb(8, 39, 52);
  text(data.orderNumber, W - M - 16, y - 28, 'F3', 8.2, 'right');

  fillRgb(76, 102, 112);
  text('Razorpay Payment ID:', col2X, y - 45, 'F1', 8.5);
  fillRgb(8, 39, 52);
  text(data.razorpayPaymentId || 'Verified', W - M - 16, y - 45, 'F3', 8.2, 'right');

  fillRgb(76, 102, 112);
  text('Payment Date:', col2X, y - 62, 'F1', 8.5);
  fillRgb(8, 39, 52);
  text(data.paymentDateIst, W - M - 16, y - 62, 'F1', 8.5, 'right');

  fillRgb(76, 102, 112);
  text('Payment Time:', col2X, y - 78, 'F1', 8.5);
  fillRgb(8, 39, 52);
  text(data.paymentTimeIst, W - M - 16, y - 78, 'F1', 8.5, 'right');

  // Courses Itemized Table Header
  const colDeliveryX = M + 188;
  const colMrpRightX = M + 322;
  const colDiscRightX = M + 412;
  const colNetRightX = W - M - 12;

  y = y - 130;
  fillRgb(9, 72, 96);
  rectFill(M, y, contentW, 28);
  fillRgb(255, 255, 255);
  text('COURSE / PROGRAM', M + 12, y + 10, 'F2', 8);
  text('DELIVERY', colDeliveryX, y + 10, 'F2', 8);
  text('MRP', colMrpRightX, y + 10, 'F2', 8, 'right');
  text('COURSE DISC.', colDiscRightX, y + 10, 'F2', 8, 'right');
  text('NET PRICE', colNetRightX, y + 10, 'F2', 8, 'right');

  const pricing = data.pricing;
  const visibleItems = data.items.slice(0, 10);
  for (let i = 0; i < visibleItems.length; i++) {
    const it = visibleItems[i];
    y -= 36;
    if (i % 2 === 1) {
      fillRgb(242, 248, 250);
      rectFill(M, y, contentW, 36);
    }
    strokeRgb(215, 231, 237);
    hLine(M, y, W - M, 0.5);

    fillRgb(8, 39, 52);
    text(truncateText(it.courseTitle, 30), M + 12, y + 18, 'F2', 9.2);
    fillRgb(9, 72, 96);
    text('ENROLLED', M + 12, y + 7, 'F2', 6.8);

    fillRgb(76, 102, 112);
    text(deliveryLabel(it.deliveryType), colDeliveryX, y + 14, 'F1', 8.2);

    fillRgb(76, 102, 112);
    text(
      pricing.hasItemizedPricing ? formatMoney(it.unitPrice, pricing.currency) : 'N/A',
      colMrpRightX,
      y + 14,
      'F3',
      7.8,
      'right'
    );

    fillRgb(it.discountAmount > 0 ? 14 : 100, it.discountAmount > 0 ? 116 : 126, it.discountAmount > 0 ? 144 : 135);
    text(
      pricing.hasItemizedPricing
        ? it.discountAmount > 0
          ? `- ${formatMoney(it.discountAmount, pricing.currency)}`
          : formatMoney(0, pricing.currency)
        : 'N/A',
      colDiscRightX,
      y + 14,
      'F3',
      7.8,
      'right'
    );

    fillRgb(8, 39, 52);
    text(formatMoney(it.finalPrice, pricing.currency), colNetRightX, y + 14, 'F3', 8.2, 'right');
  }

  strokeRgb(215, 231, 237);
  hLine(M, y, W - M, 0.8);

  // Itemized Financial Breakdown Box
  y -= 24;
  const boxW = 308;
  const boxX = W - M - boxW;
  const labelX = boxX + 14;
  const valRightX = W - M - 14;

  // Section header for pricing summary
  fillRgb(9, 72, 96);
  text('FINANCIAL BREAKDOWN', labelX, y, 'F2', 8);

  const summaryRows: Array<{
    label: string;
    value: string;
    highlight?: boolean;
    accent?: boolean;
  }> = [
    {
      label: 'Original Course Price (MRP)',
      value:
        pricing.originalMrpTotal !== null
          ? formatMoney(pricing.originalMrpTotal, pricing.currency)
          : 'Not recorded',
    },
    {
      label: 'Course Discount',
      value:
        pricing.courseDiscountTotal !== null
          ? pricing.courseDiscountTotal > 0
            ? `- ${formatMoney(pricing.courseDiscountTotal, pricing.currency)}`
            : formatMoney(0, pricing.currency)
          : 'Not recorded',
      accent: (pricing.courseDiscountTotal ?? 0) > 0,
    },
    {
      label: 'Subtotal After Course Discount',
      value: formatMoney(pricing.subtotalAfterCourseDiscount, pricing.currency),
    },
    {
      label: pricing.couponCode ? `Coupon Discount (${truncateText(pricing.couponCode, 14)})` : 'Coupon Discount',
      value:
        pricing.couponDiscount > 0
          ? `- ${formatMoney(pricing.couponDiscount, pricing.currency)}`
          : formatMoney(0, pricing.currency),
      accent: pricing.couponDiscount > 0,
    },
    {
      label: 'Total Discount / Savings',
      value:
        pricing.totalDiscount > 0
          ? `- ${formatMoney(pricing.totalDiscount, pricing.currency)}`
          : formatMoney(0, pricing.currency),
      highlight: true,
      accent: pricing.totalDiscount > 0,
    },
    {
      label: 'Final Payable Amount',
      value: formatMoney(pricing.finalPayableAmount, pricing.currency),
    },
  ];

  // Outer card for breakdown rows
  const rowH = 19;
  const boxTopY = y - 8;
  const boxBodyH = summaryRows.length * rowH + 12;
  fillRgb(248, 252, 253);
  rectFill(boxX, boxTopY - boxBodyH, boxW, boxBodyH);
  strokeRgb(215, 231, 237);
  rectStroke(boxX, boxTopY - boxBodyH, boxW, boxBodyH, 0.7);

  let ry = boxTopY - 17;
  for (let i = 0; i < summaryRows.length; i++) {
    const row = summaryRows[i];
    if (row.highlight) {
      fillRgb(230, 244, 248);
      rectFill(boxX + 1, ry - 5, boxW - 2, rowH);
    }
    fillRgb(row.highlight ? 8 : 76, row.highlight ? 47 : 102, row.highlight ? 58 : 112);
    text(row.label, labelX, ry, row.highlight ? 'F2' : 'F1', 8.5);
    fillRgb(row.accent ? 9 : 8, row.accent ? 72 : 39, row.accent ? 96 : 52);
    text(row.value, valRightX, ry, 'F3', 8.5, 'right');
    if (i < summaryRows.length - 1) {
      strokeRgb(225, 237, 242);
      hLine(boxX + 10, ry - 6, W - M - 10, 0.4);
    }
    ry -= rowH;
  }

  // Highlighted Captured Payment Band
  const paidBandY = boxTopY - boxBodyH - 42;
  fillRgb(8, 47, 58);
  rectFill(boxX, paidBandY, boxW, 34);
  strokeRgb(14, 165, 183);
  rectStroke(boxX, paidBandY, boxW, 34, 0.9);
  fillRgb(255, 255, 255);
  text('ACTUAL CAPTURED PAYMENT', labelX, paidBandY + 13, 'F2', 8.8);
  fillRgb(34, 211, 238);
  text(
    formatMoney(
      pricing.capturedPaymentAmount ?? pricing.finalPayableAmount,
      pricing.currency
    ),
    valRightX,
    paidBandY + 13,
    'F2',
    11,
    'right'
  );

  // Left-side Historical Snapshot Note (aligned with summary box)
  const noteBoxW = contentW - boxW - 14;
  fillRgb(242, 248, 250);
  rectFill(M, paidBandY, noteBoxW, boxTopY - paidBandY);
  strokeRgb(215, 231, 237);
  rectStroke(M, paidBandY, noteBoxW, boxTopY - paidBandY, 0.6);
  fillRgb(9, 72, 96);
  text('PRICING RECORD NOTE', M + 12, boxTopY - 18, 'F2', 7.8);
  fillRgb(76, 102, 112);
  const noteLines = pricing.hasItemizedPricing
    ? [
        'Historical prices shown above',
        'are preserved from the exact',
        'order_items snapshot recorded',
        'at checkout.',
        '',
        'No current course prices are',
        'used to calculate this receipt.',
      ]
    : [
        'Itemized MRP and course',
        'discount fields were not',
        'recorded in order_items for',
        'this legacy transaction.',
        '',
        'Only verified order totals',
        'are displayed.',
      ];
  let ny = boxTopY - 36;
  for (const line of noteLines) {
    if (line) text(line, M + 12, ny, 'F1', 7.7);
    ny -= 12;
  }

  // Verification Notice Box
  const confirmY = paidBandY - 62;
  fillRgb(242, 248, 250);
  rectFill(M, confirmY, contentW, 44);
  strokeRgb(215, 231, 237);
  rectStroke(M, confirmY, contentW, 44, 0.6);
  fillRgb(9, 72, 96);
  text('PAYMENT CONFIRMATION', M + 14, confirmY + 27, 'F2', 8);
  fillRgb(76, 102, 112);
  text(
    'This receipt confirms that the payment above has been verified and course enrollment is active in the YSM Infotech LMS.',
    M + 14,
    confirmY + 13,
    'F1',
    8.1
  );

  // Footer
  strokeRgb(215, 231, 237);
  hLine(M, 78, W - M, 0.7);
  fillRgb(100, 126, 135);
  text(
    'This is a computer-generated payment receipt issued by YSM Infotech and does not require a physical signature.',
    M,
    60,
    'F1',
    8
  );
  text(
    `Generated: ${data.generatedAtIst}   |   Currency: ${pricing.currency}`,
    M,
    46,
    'F1',
    7.6
  );
  const contactLine = [
    data.supportEmail ? `Support: ${data.supportEmail}` : '',
    data.officialWebsite ? data.officialWebsite.replace(/^https?:\/\//i, '') : '',
  ]
    .filter(Boolean)
    .join('   |   ');
  text(contactLine || 'YSM Infotech LMS', W - M, 46, 'F2', 7.6, 'right');

  const stream = cmds.join('\n');
  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n',
    `7 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}
