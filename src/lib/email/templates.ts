/**
 * Brand-Aligned HTML & Plain-Text Transactional Email Templates for YSM Infotech LMS.
 * Source of truth: YSM Infotech website design system (src/app/globals.css, Navbar.tsx, Button.tsx).
 * - Palette: Primary Teal (#16B6B8), Deep Teal (#176B68), Dark Charcoal-Teal (#102E2D),
 *   Primary Ink (#111817), Secondary Text (#586765), Soft Surface (#F5F9F8), Hairline Border (#E3ECEA).
 * - Logo: Uses the official YSM Infotech logo (ysm-brand-logo.png, 1002x262) via CID attachment
 *   (`cid:ysm-brand-logo@ysminfotech.com`) by default for universal email-client reliability.
 * - Security: Every dynamic/user-controlled field is escaped via escapeHtml() and URLs via sanitizeUrl().
 */

export const YSM_EMAIL_LOGO_CID = 'cid:ysm-brand-logo@ysminfotech.com';

const FONT_SANS =
  "'Plus Jakarta Sans','Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif";
const FONT_MONO = "'SFMono-Regular',Menlo,Monaco,Consolas,'Courier New',monospace";

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fall through to safe anchor
  }
  return '#';
}

export interface EmailTemplateOutput {
  subject: string;
  html: string;
  text: string;
}

function renderPrimaryButton(label: string, url: string): string {
  const safeUrl = escapeHtml(sanitizeUrl(url));
  const safeLabel = escapeHtml(label);
  return `
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 20px;">
  <tr>
    <td align="center" bgcolor="#176B68" style="border-radius:8px;background-color:#176B68;">
      <a href="${safeUrl}" target="_blank" style="display:inline-block;padding:12px 24px;font-family:${FONT_SANS};font-size:14px;font-weight:600;line-height:1.25;color:#FFFFFF;text-decoration:none;border-radius:8px;">
        ${safeLabel}
      </a>
    </td>
  </tr>
</table>`.trim();
}

function renderKeyValueTable(rows: Array<{ label: string; value: string; mono?: boolean }>): string {
  const rowsHtml = rows
    .map((r, idx) => {
      const borderBottom = idx === rows.length - 1 ? '0' : '1px solid #E3ECEA';
      const valueFont = r.mono ? FONT_MONO : FONT_SANS;
      return `
      <tr>
        <td style="padding:11px 16px;font-family:${FONT_SANS};font-size:13px;color:#586765;border-bottom:${borderBottom};width:36%;vertical-align:top;">
          ${escapeHtml(r.label)}
        </td>
        <td style="padding:11px 16px;font-family:${valueFont};font-size:13.5px;font-weight:600;color:#111817;border-bottom:${borderBottom};word-break:break-word;vertical-align:top;">
          ${escapeHtml(r.value)}
        </td>
      </tr>`;
    })
    .join('');

  return `
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0;background-color:#F5F9F8;border:1px solid #E3ECEA;border-radius:6px;border-collapse:separate;">
  ${rowsHtml}
</table>`.trim();
}

function renderNotice(text: string, tone: 'neutral' | 'warning' = 'neutral'): string {
  const borderLeft = tone === 'warning' ? '#D97706' : '#176B68';
  const bg = tone === 'warning' ? '#FFFBEB' : '#F5F9F8';
  const textColor = tone === 'warning' ? '#92400E' : '#586765';
  return `
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 0;background-color:${bg};border-left:3px solid ${borderLeft};border-radius:4px;">
  <tr>
    <td style="padding:12px 16px;font-family:${FONT_SANS};font-size:13px;line-height:1.55;color:${textColor};">
      ${escapeHtml(text)}
    </td>
  </tr>
</table>`.trim();
}

function wrapBrandLayout(params: {
  title: string;
  preheader: string;
  categoryLabel: string;
  heading: string;
  bodyHtml: string;
  logoSrc?: string;
  operational?: boolean;
  includeSignature?: boolean;
}): string {
  const safeTitle = escapeHtml(params.title);
  const safePreheader = escapeHtml(params.preheader);
  const safeCategory = escapeHtml(params.categoryLabel);
  const safeHeading = escapeHtml(params.heading);
  const safeLogoSrc = escapeHtml(params.logoSrc || YSM_EMAIL_LOGO_CID);
  const topBorderColor = params.operational ? '#102E2D' : '#16B6B8';
  const signatureHtml =
    params.includeSignature === false
      ? ''
      : `<p style="margin:26px 0 0;font-family:${FONT_SANS};font-size:14px;line-height:1.6;color:#586765;">
          Regards,<br />
          <strong style="color:#111817;font-weight:600;">YSM Infotech</strong>
        </p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${safeTitle}</title>
  <style type="text/css">
    @media only screen and (max-width: 620px) {
      .ysm-outer-pad { padding: 14px 8px !important; }
      .ysm-container { width: 100% !important; max-width: 100% !important; }
      .ysm-head-pad { padding: 16px 18px !important; }
      .ysm-body-pad { padding: 24px 18px !important; }
      .ysm-foot-pad { padding: 16px 18px !important; }
      .ysm-logo-img { width: 144px !important; height: auto !important; }
      .ysm-otp-code { font-size: 24px !important; letter-spacing: 5px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#F5F9F8;font-family:${FONT_SANS};color:#586765;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#F5F9F8;">
    ${safePreheader}
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F5F9F8;">
    <tr>
      <td class="ysm-outer-pad" align="center" style="padding:28px 12px;">
        <!--[if mso]>
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" align="center"><tr><td>
        <![endif]-->
        <table role="presentation" class="ysm-container" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background-color:#FFFFFF;border:1px solid #E3ECEA;border-top:3px solid ${topBorderColor};border-radius:6px;overflow:hidden;">
          <!-- Official Website-Aligned Header -->
          <tr>
            <td class="ysm-head-pad" bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:20px 36px;border-bottom:1px solid #E3ECEA;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" style="vertical-align:middle;">
                    <img class="ysm-logo-img" src="${safeLogoSrc}" alt="YSM Infotech" width="168" height="44" style="display:block;width:168px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;" />
                  </td>
                  <td align="right" style="vertical-align:middle;font-family:${FONT_SANS};font-size:12px;font-weight:600;color:#586765;padding-left:12px;">
                    ${safeCategory}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Message Body -->
          <tr>
            <td class="ysm-body-pad" style="padding:32px 36px;font-family:${FONT_SANS};font-size:15px;line-height:1.65;color:#586765;">
              <h1 style="margin:0 0 18px;font-family:${FONT_SANS};font-size:21px;font-weight:700;line-height:1.3;letter-spacing:-0.01em;color:#111817;">
                ${safeHeading}
              </h1>
              ${params.bodyHtml}
              ${signatureHtml}
            </td>
          </tr>

          <!-- Restrained Brand Footer -->
          <tr>
            <td class="ysm-foot-pad" bgcolor="#F5F9F8" style="background-color:#F5F9F8;padding:18px 36px;border-top:1px solid #E3ECEA;font-family:${FONT_SANS};font-size:12px;line-height:1.55;color:#586765;">
              <div style="font-weight:600;color:#111817;margin-bottom:3px;">YSM Infotech &mdash; Learning Management System</div>
              <div>This is an automated notification. Never share your password or verification codes with anyone.</div>
            </td>
          </tr>
        </table>
        <!--[if mso]>
        </td></tr></table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildPasswordResetTemplate(params: {
  recipientName: string;
  otpCode: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const safeName = escapeHtml(name);
  const safeOtp = escapeHtml(params.otpCode.trim());
  const subject = 'Password reset verification';

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <p style="margin:0 0 18px;">We received a request to reset the password for your YSM Infotech Learning Management System account. Enter the six-digit verification code below to continue.</p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0;background-color:#F5F9F8;border:1px solid #E3ECEA;border-left:3px solid #176B68;border-radius:6px;">
      <tr>
        <td style="padding:18px 20px;">
          <div style="font-family:${FONT_SANS};font-size:12px;font-weight:600;color:#586765;margin-bottom:8px;">
            Verification code
          </div>
          <div class="ysm-otp-code" style="font-family:${FONT_MONO};font-size:28px;font-weight:700;letter-spacing:6px;color:#111817;line-height:1.25;">
            ${safeOtp}
          </div>
          <div style="font-family:${FONT_SANS};font-size:12.5px;color:#586765;margin-top:10px;">
            Valid for <strong style="color:#111817;font-weight:600;">10 minutes</strong>. This code can only be used once.
          </div>
        </td>
      </tr>
    </table>

    ${renderNotice(
      'Security notice: Never share this verification code with anyone, including YSM Infotech staff. If you did not request a password reset, you can safely ignore this message—your current password remains unchanged.',
      'warning'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: 'Your 6-digit password reset verification code (valid for 10 minutes).',
    categoryLabel: 'Account security',
    heading: 'Password reset verification',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM Infotech — Learning Management System',
    'Password reset verification',
    '',
    `Hello ${name},`,
    '',
    'We received a request to reset the password for your YSM Infotech LMS account.',
    'Enter the six-digit verification code below to continue:',
    '',
    `    ${params.otpCode.trim()}`,
    '',
    'Valid for 10 minutes. This code can only be used once.',
    '',
    'Security notice: Never share this verification code with anyone, including YSM Infotech staff.',
    'If you did not request a password reset, you can safely ignore this message.',
    '',
    'Regards,',
    'YSM Infotech',
  ].join('\n');

  return { subject, html, text };
}



export function buildWelcomeTemplate(params: {
  recipientName: string;
  loginUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const safeName = escapeHtml(name);
  const subject = 'Welcome to YSM Infotech Learning Portal';

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <p style="margin:0 0 14px;">Welcome to the YSM Infotech Learning Management System. Your student account is active and ready for use.</p>
    ${renderKeyValueTable([
      { label: 'Portal', value: 'Student Learning Portal' },
      { label: 'Access', value: 'Live Instructor-Led & Self-Paced Courses' },
    ])}
    ${renderPrimaryButton('Sign in to learning portal', params.loginUrl)}
    ${renderNotice(
      'Keep your account credentials confidential. If you need to reset your password later, use the Forgot Password option on the sign-in page.'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: 'Your YSM Infotech LMS student account is ready.',
    categoryLabel: 'Welcome',
    heading: 'Welcome to YSM Infotech',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM Infotech — Learning Management System',
    '',
    `Hello ${name},`,
    '',
    'Welcome to the YSM Infotech Learning Management System. Your student account is active.',
    `Sign in to your portal: ${params.loginUrl}`,
    '',
    'Regards,',
    'YSM Infotech',
  ].join('\n');

  return { subject, html, text };
}



export function buildEnrollmentConfirmationTemplate(params: {
  recipientName: string;
  courseTitle: string;
  portalUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const course = params.courseTitle?.trim() || 'Selected Program';
  const safeName = escapeHtml(name);
  const safeCourse = escapeHtml(course);
  const subject = `Enrollment confirmed: ${course}`.slice(0, 140);

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <p style="margin:0 0 14px;">Your enrollment has been confirmed. You now have active access to <strong style="color:#111817;">${safeCourse}</strong> in the YSM Infotech Learning Portal.</p>
    ${renderKeyValueTable([
      { label: 'Program', value: course },
      { label: 'Status', value: 'Active' },
    ])}
    ${renderPrimaryButton('Open learning portal', params.portalUrl)}
    ${renderNotice(
      'Sign in with your registered email address to view modules, schedules, and learning materials.'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Your enrollment in ${course} is active.`,
    categoryLabel: 'Enrollment',
    heading: 'Enrollment confirmed',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM Infotech — Learning Management System',
    '',
    `Hello ${name},`,
    '',
    `Your enrollment in "${course}" is now active.`,
    `Open your learning portal: ${params.portalUrl}`,
    '',
    'Regards,',
    'YSM Infotech',
  ].join('\n');

  return { subject, html, text };
}





export function buildPaymentConfirmationTemplate(params: {
  recipientName: string;
  orderNumber: string;
  amountInr: number;
  courseTitles: string[];
  portalUrl: string;
  receiptUrl?: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const orderNumber = params.orderNumber?.trim() || 'N/A';
  const amountText = `INR ${Number(params.amountInr || 0).toLocaleString('en-IN')}`;
  const titles = (params.courseTitles || []).filter((t) => Boolean(t && t.trim()));
  const safeName = escapeHtml(name);
  const subject = 'Your YSM Infotech Enrollment is Confirmed!';

  const courseListHtml = titles.length
    ? `<div style="margin:18px 0 8px;font-size:13.5px;font-weight:600;color:#111817;">Enrolled programs</div>
       <ul style="margin:0 0 18px;padding-left:20px;color:#586765;font-size:14px;">
         ${titles.map((t) => `<li style="margin:4px 0;">${escapeHtml(t)}</li>`).join('')}
       </ul>`
    : '';

  const receiptLinkHtml = params.receiptUrl
    ? `<p style="margin:0 0 16px;font-size:13.5px;line-height:1.55;color:#586765;">
        <a href="${escapeHtml(sanitizeUrl(params.receiptUrl))}" target="_blank" style="color:#094860;font-weight:600;text-decoration:underline;">Download your PDF Payment Receipt</a>
        (sign in required for your account security).
      </p>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <p style="margin:0 0 14px;">Thank you for your payment. Your transaction has been verified and your course enrollment is now active.</p>
    ${renderKeyValueTable([
      { label: 'Order reference', value: orderNumber, mono: true },
      { label: 'Amount paid', value: amountText },
      { label: 'Payment status', value: 'Verified & completed' },
      { label: 'Enrollment status', value: 'Active' },
    ])}
    ${courseListHtml}
    ${renderPrimaryButton('Go to My Courses', params.portalUrl)}
    ${receiptLinkHtml}
    ${renderNotice('Please retain your order reference for any future billing or support inquiries.')}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Payment of ${amountText} confirmed for order ${orderNumber}.`,
    categoryLabel: 'Payment receipt',
    heading: 'Enrollment confirmed',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM Infotech — Learning Management System',
    '',
    `Hello ${name},`,
    '',
    `Your payment of ${amountText} for order ${orderNumber} has been verified and your enrollment is active.`,
    titles.length ? `Programs: ${titles.join(', ')}` : '',
    `Access your courses: ${params.portalUrl}`,
    params.receiptUrl ? `Download your PDF Payment Receipt (sign in required): ${params.receiptUrl}` : '',
    '',
    'Regards,',
    'YSM Infotech',
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, text };
}



export function buildPaymentFailureTemplate(params: {
  recipientName: string;
  orderNumber: string;
  reason?: string;
  checkoutUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const orderNumber = params.orderNumber?.trim() || 'N/A';
  const reason = params.reason?.trim() || 'The payment attempt could not be completed.';
  const safeName = escapeHtml(name);
  const subject = `Payment unsuccessful for order ${orderNumber}`.slice(0, 140);

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <p style="margin:0 0 14px;">Your recent payment attempt did not complete. No course access has been activated for this order.</p>
    ${renderKeyValueTable([
      { label: 'Order reference', value: orderNumber, mono: true },
      { label: 'Status', value: 'Payment incomplete' },
      { label: 'Details', value: reason },
    ])}
    ${renderPrimaryButton('Return to checkout', params.checkoutUrl)}
    ${renderNotice(
      'If an amount was debited by your bank or card issuer, it is typically reversed automatically according to your payment provider’s settlement timeline.',
      'warning'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Payment did not complete for order ${orderNumber}.`,
    categoryLabel: 'Payment notice',
    heading: 'Payment could not be completed',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM Infotech — Learning Management System',
    '',
    `Hello ${name},`,
    '',
    `Your payment attempt for order ${orderNumber} did not complete (${reason}).`,
    `Return to checkout: ${params.checkoutUrl}`,
    '',
    'Regards,',
    'YSM Infotech',
  ].join('\n');

  return { subject, html, text };
}



export function buildCourseNotificationTemplate(params: {
  recipientName: string;
  courseTitle: string;
  headline: string;
  message: string;
  actionUrl?: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const course = params.courseTitle?.trim() || 'Course Update';
  const headline = params.headline?.trim() || 'Course notification';
  const message = params.message?.trim() || '';
  const safeName = escapeHtml(name);
  const safeCourse = escapeHtml(course);
  const safeMessage = escapeHtml(message);
  const subject = `${course}: ${headline}`.slice(0, 140);

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <div style="margin:0 0 16px;padding:10px 14px;background-color:#F5F9F8;border:1px solid #E3ECEA;border-radius:6px;font-size:13px;color:#586765;">
      Course: <strong style="color:#111817;font-weight:600;">${safeCourse}</strong>
    </div>
    <p style="margin:0 0 16px;">${safeMessage}</p>
    ${params.actionUrl ? renderPrimaryButton('View in learning portal', params.actionUrl) : ''}
    ${renderNotice('Sign in to your YSM Learning Portal to view the latest course updates.')}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `${course} — ${headline}`,
    categoryLabel: 'Course update',
    heading: headline,
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM Infotech — Learning Management System',
    '',
    `Hello ${name},`,
    `Course: ${course}`,
    headline,
    '',
    message,
    params.actionUrl ? `View in portal: ${params.actionUrl}` : '',
    '',
    'Regards,',
    'YSM Infotech',
  ]
    .filter(Boolean)
    .join('\n');

  return { subject, html, text };
}



export function buildAdminNotificationTemplate(params: {
  subject: string;
  headline: string;
  summaryLines: string[];
  logoSrc?: string;
}): EmailTemplateOutput {
  const subject = (params.subject?.trim() || 'YSM LMS Operational Notification').slice(0, 140);
  const headline = params.headline?.trim() || 'Operational summary';
  const lines = (params.summaryLines || []).filter((l) => Boolean(l && l.trim()));

  const listHtml = lines.length
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0;background-color:#F5F9F8;border:1px solid #E3ECEA;border-radius:6px;">
        <tr>
          <td style="padding:14px 18px;">
            <ul style="margin:0;padding-left:18px;font-family:${FONT_SANS};font-size:13.5px;line-height:1.65;color:#111817;">
              ${lines.map((l) => `<li style="margin:4px 0;word-break:break-word;">${escapeHtml(l)}</li>`).join('')}
            </ul>
          </td>
        </tr>
      </table>`
    : `<p style="margin:0 0 14px;">No additional summary details were provided.</p>`;

  const bodyHtml = `
    <p style="margin:0 0 12px;font-size:14px;color:#586765;">Automated operational summary from YSM Infotech LMS:</p>
    ${listHtml}
    ${renderNotice('Review full operational details in the YSM Admin Control Center.')}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: headline,
    categoryLabel: 'Operations',
    heading: headline,
    bodyHtml,
    logoSrc: params.logoSrc,
    operational: true,
    includeSignature: false,
  });

  const text = ['YSM Infotech LMS — Operations', headline, '', ...lines].join('\n');
  return { subject, html, text };
}



export function buildWebsiteEnquiryTemplate(params: {
  name: string;
  mobile: string;
  email: string;
  submittedAt: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const subject = 'New Website Enquiry – YSM Infotech';
  const name = params.name.trim();
  const mobile = params.mobile.trim();
  const email = params.email.trim();
  const submittedAt = params.submittedAt.trim();

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;font-weight:600;">YSM INFOTECH &ndash; NEW ADMISSION ENQUIRY</p>
    <p style="margin:0 0 16px;">A new enquiry has been submitted through the website.</p>
    <div style="margin:0 0 8px;font-size:13.5px;font-weight:600;color:#111817;">Student Details:</div>
    ${renderKeyValueTable([
      { label: 'Name', value: name },
      { label: 'Mobile Number', value: mobile, mono: true },
      { label: 'Email Address', value: email },
      { label: 'Submission Date', value: submittedAt },
      { label: 'Source', value: 'YSM Infotech Website Contact Form' },
    ])}
    ${renderNotice(
      'Please contact the prospective student regarding course details, admissions and available training batches.'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `New admission enquiry from ${name} (${mobile}).`,
    categoryLabel: 'Admissions Enquiry',
    heading: 'New Website Enquiry',
    bodyHtml,
    logoSrc: params.logoSrc,
    operational: true,
    includeSignature: false,
  });

  const text = [
    'YSM INFOTECH – NEW ADMISSION ENQUIRY',
    '',
    'A new enquiry has been submitted through the website.',
    '',
    'Student Details:',
    '',
    `Name: ${name}`,
    '',
    `Mobile Number: ${mobile}`,
    '',
    `Email Address: ${email}`,
    '',
    `Submission Date: ${submittedAt}`,
    '',
    'Source: YSM Infotech Website Contact Form',
    '',
    'Please contact the prospective student regarding course details, admissions and available training batches.',
  ].join('\n');

  return { subject, html, text };
}

export type EngagementCampaignKey =
  | 'welcome_start'
  | 'inactivity_7d'
  | 'inactivity_14d'
  | 'completion_encouragement'
  | 'expiry_reminder';

export interface EngagementCampaignTemplateParams {
  campaignKey: EngagementCampaignKey;
  studentName: string;
  courseTitle?: string;
  progressPercentage?: number;
  daysSinceActivity?: number | null;
  expiryDateText?: string | null;
  learningUrl: string;
  logoSrc?: string;
}

export function buildEngagementCampaignTemplate(
  params: EngagementCampaignTemplateParams
): EmailTemplateOutput {
  const name = params.studentName.trim() || 'Learner';
  const courseTitle = params.courseTitle?.trim() || 'your enrolled YSM Infotech program';
  const progress = Math.max(0, Math.min(100, Math.round(params.progressPercentage ?? 0)));
  const learningUrl = sanitizeUrl(params.learningUrl);

  const meta: Record<
    EngagementCampaignKey,
    {
      subject: string;
      categoryLabel: string;
      heading: string;
      preheader: string;
      intro: string;
      ctaLabel: string;
      notice: string;
    }
  > = {
    welcome_start: {
      subject: `Begin your learning journey in ${courseTitle}`,
      categoryLabel: 'Learning Onboarding',
      heading: 'Start your enrolled course',
      preheader: `Your access to ${courseTitle} is active in the YSM Infotech LMS.`,
      intro: `Your enrollment in ${courseTitle} is active. Log in to the learning portal to begin your first module and track your lesson progress.`,
      ctaLabel: 'Start Learning Now',
      notice:
        'If you need assistance with portal login or course navigation, reply to this email to reach our academic support team.',
    },
    inactivity_7d: {
      subject: `Continue your progress in ${courseTitle}`,
      categoryLabel: 'Learning Check-In',
      heading: 'Pick up where you left off',
      preheader: `You are at ${progress}% in ${courseTitle}.`,
      intro: `We noticed there has been no recorded learning activity in ${courseTitle} over the past week. Even one focused session this week will keep your momentum steady.`,
      ctaLabel: 'Resume Your Course',
      notice:
        'Consistent weekly progress helps reinforce practical concepts and prepares you for module assessments.',
    },
    inactivity_14d: {
      subject: `Academic support check-in: ${courseTitle}`,
      categoryLabel: 'Retention Follow-Up',
      heading: 'We are here to help you stay on track',
      preheader: `It has been ${params.daysSinceActivity ?? 14}+ days since your last recorded activity.`,
      intro: `It has been ${params.daysSinceActivity ?? 14} days since your last recorded session in ${courseTitle}. If you are facing technical issues, scheduling constraints, or curriculum questions, our team is ready to assist.`,
      ctaLabel: 'Return to Learning Portal',
      notice:
        'Reply directly to this email if you would like a mentor or coordinator to help plan your study schedule.',
    },
    completion_encouragement: {
      subject: `You are ${progress}% complete in ${courseTitle}`,
      categoryLabel: 'Course Completion',
      heading: 'Finish strong and complete your course',
      preheader: `You are close to completing ${courseTitle} (${progress}%).`,
      intro: `You have already completed ${progress}% of ${courseTitle}. Complete the remaining lessons to finish the curriculum and unlock your completion eligibility.`,
      ctaLabel: 'Complete Remaining Lessons',
      notice:
        'Once all required lessons are completed, your completion status updates automatically in My Learning.',
    },
    expiry_reminder: {
      subject: `Upcoming access expiry reminder: ${courseTitle}`,
      categoryLabel: 'Access Notice',
      heading: 'Your course access expires soon',
      preheader: `Complete ${courseTitle} before your scheduled access expiry.`,
      intro: `Your access to ${courseTitle} is scheduled to expire${params.expiryDateText ? ` on ${params.expiryDateText}` : ' soon'}. You are currently at ${progress}% progress—please resume your lessons before the access window closes.`,
      ctaLabel: 'Resume Before Expiry',
      notice:
        'If you require an enrollment extension, please contact YSM Infotech Admissions before your expiry date.',
    },
  };

  const cfg = meta[params.campaignKey];
  const tableRows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: 'Program', value: courseTitle },
    { label: 'Current Progress', value: `${progress}%`, mono: true },
  ];
  if (params.daysSinceActivity !== null && params.daysSinceActivity !== undefined) {
    tableRows.push({
      label: 'Days Since Activity',
      value: `${params.daysSinceActivity} day(s)`,
      mono: true,
    });
  }
  if (params.expiryDateText) {
    tableRows.push({ label: 'Access Expiry', value: params.expiryDateText, mono: true });
  }

  const bodyHtml = `
    <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 16px;">${escapeHtml(cfg.intro)}</p>
    ${renderKeyValueTable(tableRows)}
    ${renderPrimaryButton(cfg.ctaLabel, learningUrl)}
    ${renderNotice(cfg.notice)}
  `;

  const html = wrapBrandLayout({
    title: cfg.subject,
    preheader: cfg.preheader,
    categoryLabel: cfg.categoryLabel,
    heading: cfg.heading,
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    `Hello ${name},`,
    '',
    cfg.intro,
    '',
    `Program: ${courseTitle}`,
    `Current Progress: ${progress}%`,
    ...(params.expiryDateText ? [`Access Expiry: ${params.expiryDateText}`] : []),
    '',
    `${cfg.ctaLabel}: ${learningUrl}`,
    '',
    cfg.notice,
  ].join('\n');

  return { subject: cfg.subject, html, text };
}

export function buildOrderConfirmationTemplate(params: {
  recipientName: string;
  orderNumber: string;
  amountInr: number;
  courseTitles: string[];
  ordersUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName.trim() || 'Learner';
  const coursesLabel = params.courseTitles.join(', ') || 'YSM Infotech Training Program';
  const amountText = `INR ${Number(params.amountInr).toLocaleString('en-IN')}`;
  const ordersUrl = sanitizeUrl(params.ordersUrl);
  const subject = `Order created: ${params.orderNumber} – YSM Infotech LMS`;

  const bodyHtml = `
    <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 16px;">Your order has been created and is awaiting verified payment confirmation.</p>
    ${renderKeyValueTable([
      { label: 'Order Reference', value: params.orderNumber, mono: true },
      { label: 'Programs', value: coursesLabel },
      { label: 'Payable Amount', value: amountText, mono: true },
      { label: 'Order Status', value: 'Pending Payment' },
    ])}
    ${renderPrimaryButton('View Order & Complete Payment', ordersUrl)}
    ${renderNotice('Course access is activated automatically once Razorpay payment confirmation is verified.')}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Order ${params.orderNumber} created for ${amountText}.`,
    categoryLabel: 'Order Summary',
    heading: 'Order Created – Awaiting Payment',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    `Hello ${name},`,
    '',
    'Your order has been created and is awaiting verified payment confirmation.',
    `Order Reference: ${params.orderNumber}`,
    `Programs: ${coursesLabel}`,
    `Payable Amount: ${amountText}`,
    '',
    `View Order: ${ordersUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildPaymentVerificationPendingTemplate(params: {
  recipientName: string;
  orderNumber: string;
  ordersUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName.trim() || 'Learner';
  const ordersUrl = sanitizeUrl(params.ordersUrl);
  const subject = `Payment verification in progress (${params.orderNumber})`;

  const bodyHtml = `
    <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 16px;">Payment verification is in progress for order <strong>${escapeHtml(params.orderNumber)}</strong>. Please do not make another payment until the transaction status is confirmed.</p>
    ${renderKeyValueTable([
      { label: 'Order Reference', value: params.orderNumber, mono: true },
      { label: 'Verification State', value: 'Pending Gateway Confirmation' },
    ])}
    ${renderPrimaryButton('Check Order Status', ordersUrl)}
    ${renderNotice('Our system reconciles authorized or delayed payments automatically from verified Razorpay records.', 'warning')}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Verification in progress for ${params.orderNumber}.`,
    categoryLabel: 'Payment Verification',
    heading: 'Payment Verification in Progress',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    `Hello ${name},`,
    '',
    `Payment verification is in progress for order ${params.orderNumber}.`,
    'Please do not make another payment until the transaction is checked.',
    '',
    `Check Order Status: ${ordersUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildRefundInitiatedTemplate(params: {
  recipientName: string;
  orderNumber: string;
  amountInr: number;
  reason?: string;
  ordersUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName.trim() || 'Learner';
  const amountText = `INR ${Number(params.amountInr).toLocaleString('en-IN')}`;
  const ordersUrl = sanitizeUrl(params.ordersUrl);
  const subject = `Refund initiated for order ${params.orderNumber}`;

  const bodyHtml = `
    <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 16px;">A refund has been initiated for your order.</p>
    ${renderKeyValueTable([
      { label: 'Order Reference', value: params.orderNumber, mono: true },
      { label: 'Refund Amount', value: amountText, mono: true },
      ...(params.reason ? [{ label: 'Reason', value: params.reason }] : []),
    ])}
    ${renderPrimaryButton('View Refund Status', ordersUrl)}
    ${renderNotice('Bank settlement timelines depend on your card issuer or UPI provider.')}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Refund initiated for ${params.orderNumber} (${amountText}).`,
    categoryLabel: 'Refund Notice',
    heading: 'Refund Initiated',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    `Hello ${name},`,
    '',
    `A refund of ${amountText} has been initiated for order ${params.orderNumber}.`,
    ...(params.reason ? [`Reason: ${params.reason}`] : []),
    `View Status: ${ordersUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildRefundCompletedTemplate(params: {
  recipientName: string;
  orderNumber: string;
  amountInr: number;
  ordersUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName.trim() || 'Learner';
  const amountText = `INR ${Number(params.amountInr).toLocaleString('en-IN')}`;
  const ordersUrl = sanitizeUrl(params.ordersUrl);
  const subject = `Refund completed for order ${params.orderNumber}`;

  const bodyHtml = `
    <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 16px;">Your refund for order <strong>${escapeHtml(params.orderNumber)}</strong> has been marked completed.</p>
    ${renderKeyValueTable([
      { label: 'Order Reference', value: params.orderNumber, mono: true },
      { label: 'Refunded Amount', value: amountText, mono: true },
      { label: 'Status', value: 'Refunded' },
    ])}
    ${renderPrimaryButton('View Order History', ordersUrl)}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Refund completed for ${params.orderNumber}.`,
    categoryLabel: 'Refund Confirmation',
    heading: 'Refund Completed',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    `Hello ${name},`,
    '',
    `Your refund of ${amountText} for order ${params.orderNumber} is completed.`,
    `Order History: ${ordersUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildSupportRequestReceivedTemplate(params: {
  recipientName: string;
  referenceCode: string;
  orderNumber: string;
  categoryLabel: string;
  ordersUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName.trim() || 'Learner';
  const ordersUrl = sanitizeUrl(params.ordersUrl);
  const subject = `Payment support request received (${params.referenceCode})`;

  const bodyHtml = `
    <p style="margin:0 0 16px;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 16px;">We have received your payment assistance request. Our billing and administration team will review it using verified gateway records.</p>
    ${renderKeyValueTable([
      { label: 'Support Reference', value: params.referenceCode, mono: true },
      { label: 'Order Reference', value: params.orderNumber, mono: true },
      { label: 'Category', value: params.categoryLabel },
      { label: 'Status', value: 'Submitted' },
    ])}
    ${renderPrimaryButton('Track Request Status', ordersUrl)}
    ${renderNotice('Never share card numbers, CVV, passwords, or OTPs with anyone.')}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Support request ${params.referenceCode} submitted.`,
    categoryLabel: 'Payment Support',
    heading: 'Payment Support Request Received',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    `Hello ${name},`,
    '',
    `Support Reference: ${params.referenceCode}`,
    `Order Reference: ${params.orderNumber}`,
    `Category: ${params.categoryLabel}`,
    `Status: Submitted`,
    '',
    `Track Status: ${ordersUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildStudentInvitationTemplate(params: {
  recipientName: string;
  activationUrl: string;
  portalUrl: string;
  supportEmail?: string;
  expiresInHours?: number;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Student';
  const safeName = escapeHtml(name);
  const activationUrl = sanitizeUrl(params.activationUrl);
  const portalUrl = sanitizeUrl(params.portalUrl);
  const supportEmail = params.supportEmail?.trim() || 'support@ysminfotech.com';
  const expiresHours = params.expiresInHours ?? 24;
  const subject = 'Welcome to YSM INFOTECH — Activate Your Student Account';

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <p style="margin:0 0 14px;">Welcome to <strong style="color:#111817;">YSM INFOTECH</strong>. An administrator has created your student account so you can access your enrolled training programs.</p>
    <p style="margin:0 0 14px;">To activate your account, confirm your email address, and set your password securely, use the button below within <strong>${expiresHours} hours</strong>.</p>
    ${renderPrimaryButton('Activate Your Student Account', activationUrl)}
    ${renderKeyValueTable([
      { label: 'Student Portal', value: portalUrl },
      { label: 'Link Validity', value: `${expiresHours} hours (single-use)` },
      { label: 'Support Contact', value: supportEmail },
    ])}
    ${renderNotice(
      'For your security, YSM INFOTECH never sends passwords by email. After activating your account, you will complete two-factor authentication setup on your first sign-in.'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: 'Activate your YSM INFOTECH student account and set your password.',
    categoryLabel: 'Account Activation',
    heading: 'Welcome to YSM INFOTECH',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM INFOTECH — Student Learning Portal',
    '',
    `Hello ${name},`,
    '',
    'Welcome to YSM INFOTECH. Your student account has been created.',
    `Activate your account and set your password (valid for ${expiresHours} hours, single-use):`,
    activationUrl,
    '',
    `Student Portal: ${portalUrl}`,
    `Support: ${supportEmail}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildEmailConfirmationTemplate(params: {
  recipientName: string;
  confirmationUrl: string;
  portalUrl: string;
  supportEmail?: string;
  expiresInHours?: number;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Student';
  const safeName = escapeHtml(name);
  const confirmationUrl = sanitizeUrl(params.confirmationUrl);
  const portalUrl = sanitizeUrl(params.portalUrl);
  const supportEmail = params.supportEmail?.trim() || 'support@ysminfotech.com';
  const expiresHours = params.expiresInHours ?? 24;
  const subject = 'Confirm Your Email — YSM INFOTECH';

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${safeName},</p>
    <p style="margin:0 0 14px;">Please confirm your email address to activate your YSM INFOTECH Student Learning Portal account and set your password.</p>
    ${renderPrimaryButton('Confirm Email & Activate Account', confirmationUrl)}
    ${renderKeyValueTable([
      { label: 'Link Expiry', value: `${expiresHours} hours (single-use)` },
      { label: 'Student Portal', value: portalUrl },
      { label: 'Support', value: supportEmail },
    ])}
    ${renderNotice(
      `If this link expires, contact ${supportEmail} or ask your administrator to resend a fresh confirmation link.`
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: 'Confirm your email address to activate your YSM INFOTECH account.',
    categoryLabel: 'Email Verification',
    heading: 'Confirm Your Email Address',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM INFOTECH — Email Verification',
    '',
    `Hello ${name},`,
    '',
    `Confirm your email and activate your account (single-use, expires in ${expiresHours} hours):`,
    confirmationUrl,
    '',
    `If the link expires, ask your administrator to resend confirmation or contact ${supportEmail}.`,
    `Student Portal: ${portalUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildELearningEnrollmentTemplate(params: {
  recipientName: string;
  courseTitle: string;
  portalUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const course = params.courseTitle?.trim() || 'Selected Program';
  const portalUrl = sanitizeUrl(params.portalUrl);
  const subject = 'Your E-Learning Enrollment Is Confirmed — YSM INFOTECH';

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">Your self-paced E-Learning enrollment for <strong style="color:#111817;">${escapeHtml(course)}</strong> is confirmed.</p>
    ${renderKeyValueTable([
      { label: 'Course', value: course },
      { label: 'Learning Mode', value: 'E-Learning (Self-Paced)' },
      { label: 'Enrollment Status', value: 'Active' },
    ])}
    ${renderPrimaryButton('Start Learning in Student Portal', portalUrl)}
    ${renderNotice(
      'Sign in to your Student Portal, open My Courses, and select the Recorded E-Learning tab to watch lessons, download resources, and track your completion progress.'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `E-Learning access confirmed for ${course}.`,
    categoryLabel: 'E-Learning Enrollment',
    heading: 'E-Learning Enrollment Confirmed',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM INFOTECH — E-Learning Confirmation',
    '',
    `Hello ${name},`,
    '',
    `Your E-Learning enrollment for "${course}" is confirmed.`,
    'Learning Mode: E-Learning (Self-Paced)',
    `Open Student Portal: ${portalUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildLiveTrainingEnrollmentTemplate(params: {
  recipientName: string;
  courseTitle: string;
  batchCode: string;
  batchTitle: string;
  instructorName?: string;
  scheduleDescription?: string;
  portalUrl: string;
  logoSrc?: string;
}): EmailTemplateOutput {
  const name = params.recipientName?.trim() || 'Learner';
  const course = params.courseTitle?.trim() || 'Selected Program';
  const batchLabel = `${params.batchCode} — ${params.batchTitle}`;
  const instructor = params.instructorName?.trim() || 'Assigned YSM Faculty';
  const schedule = params.scheduleDescription?.trim() || 'Available inside your Student Portal';
  const portalUrl = sanitizeUrl(params.portalUrl);
  const subject = 'Your Live Training Enrollment Is Confirmed — YSM INFOTECH';

  const bodyHtml = `
    <p style="margin:0 0 14px;color:#111817;">Hello ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">Your Live Training enrollment for <strong style="color:#111817;">${escapeHtml(course)}</strong> is confirmed and linked to your cohort batch.</p>
    ${renderKeyValueTable([
      { label: 'Course', value: course },
      { label: 'Learning Mode', value: 'Live Training (Instructor-Led Cohort)' },
      { label: 'Batch / Cohort', value: batchLabel },
      { label: 'Instructor', value: instructor },
      { label: 'Schedule', value: schedule },
    ])}
    ${renderPrimaryButton('Open Live Training Portal', portalUrl)}
    ${renderNotice(
      'Sign in to your Student Portal, open My Courses → Live Training, and view upcoming live session links, cohort announcements, and recorded replays.'
    )}
  `;

  const html = wrapBrandLayout({
    title: subject,
    preheader: `Live Training cohort confirmed for ${course} (${params.batchCode}).`,
    categoryLabel: 'Live Training Enrollment',
    heading: 'Live Training Enrollment Confirmed',
    bodyHtml,
    logoSrc: params.logoSrc,
  });

  const text = [
    'YSM INFOTECH — Live Training Confirmation',
    '',
    `Hello ${name},`,
    '',
    `Your Live Training enrollment for "${course}" is confirmed.`,
    'Learning Mode: Live Training (Instructor-Led Cohort)',
    `Batch / Cohort: ${batchLabel}`,
    `Instructor: ${instructor}`,
    `Schedule: ${schedule}`,
    `Student Portal: ${portalUrl}`,
  ].join('\n');

  return { subject, html, text };
}
