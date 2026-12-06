import { mailConfig } from '../config/mail.config.js';

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function layout(content) {
  const brand = escapeHtml(mailConfig.brand.name);
  const support = escapeHtml(mailConfig.brand.supportEmail);
  const { primary, background, border, text, muted } = mailConfig.brand.theme;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;padding:24px 12px;background:${background};font-family:Arial,Helvetica,sans-serif;color:${text}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid ${border};border-radius:16px">
      <tr><td style="padding:28px 32px 12px;font-size:22px;font-weight:bold;letter-spacing:-.03em;color:${primary}">${brand}</td></tr>
      <tr><td style="padding:12px 32px 28px;font-size:15px;line-height:1.65">${content}</td></tr>
      <tr><td style="padding:18px 32px;border-top:1px solid ${border};font-size:12px;line-height:1.5;color:${muted}">${brand} · <a href="mailto:${support}" style="color:${primary}">${support}</a></td></tr>
    </table>
  </body></html>`;
}

export function createOtpEmail({ ownerName, code, expiresMinutes = 10 }) {
  const name = escapeHtml(ownerName);
  const brand = mailConfig.brand.name;
  const { primary, primaryLight } = mailConfig.brand.theme;
  return {
    subject: `Your ${brand} verification code: ${code}`,
    text: `Hello ${ownerName},\n\nYour ${brand} verification code is ${code}. It expires in ${expiresMinutes} minutes.\n\nIf you did not request this code, you can ignore this email.`,
    html: layout(`<p>Hello ${name},</p><p>Use this verification code to continue:</p>
      <p style="margin:24px 0;padding:16px;text-align:center;background:${primaryLight};border-radius:10px;font-size:28px;font-weight:bold;letter-spacing:8px;color:${primary}">${escapeHtml(code)}</p>
      <p>This code expires in ${expiresMinutes} minutes.</p><p>If you did not request this code, you can ignore this email.</p>`),
  };
}

function formatInr(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount));
}

function formatTrialEnd(value) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'long',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(value));
}

export function createWelcomeEmail({
  ownerName,
  restaurantName,
  consoleUrl = mailConfig.brand.consoleUrl,
  trialMonths,
  trialPriceInr,
  standardPriceInr,
  gst,
  trialEnd,
}) {
  const name = escapeHtml(ownerName);
  const restaurant = escapeHtml(restaurantName);
  const loginUrl = escapeHtml(`${consoleUrl.replace(/\/+$/, '')}/login`);
  const brand = mailConfig.brand.name;
  const primary = mailConfig.brand.theme.primary;
  const safeTrialMonths = escapeHtml(trialMonths);
  const safeTrialPrice = escapeHtml(formatInr(trialPriceInr));
  const safeStandardPrice = escapeHtml(formatInr(standardPriceInr));
  const safeGst = escapeHtml(gst);
  const formattedTrialEnd = formatTrialEnd(trialEnd);
  const safeTrialEnd = escapeHtml(formattedTrialEnd);
  const paymentDetails = `No monthly subscription charge is due during your trial. Your first recurring charge of ${formatInr(standardPriceInr)} per month plus GST ${gst} is scheduled after the trial ends on ${formattedTrialEnd}.`;
  return {
    subject: `Welcome to ${brand}, ${ownerName}`,
    text: [
      `Hello ${ownerName},`,
      '',
      `Welcome to ${brand}! ${restaurantName} is ready for setup.`,
      '',
      `Next steps:`,
      `1. Sign in to your console: ${consoleUrl.replace(/\/+$/, '')}/login`,
      '2. Add your restaurant profile, tables and menu.',
      '3. Generate table QR codes and invite your staff.',
      '4. Review tax and billing settings, then place a test order.',
      '',
      'Payment details:',
      `Trial: ${formatInr(trialPriceInr)} for ${trialMonths} months.`,
      `After the trial: ${formatInr(standardPriceInr)} per month; GST ${gst}.`,
      `Trial end: ${formattedTrialEnd}.`,
      paymentDetails,
      '',
      `Need help? Contact ${mailConfig.brand.supportEmail}.`,
      'For your security, we never include your password in email.',
    ].join('\n'),
    html: layout(`<h1 style="margin:0 0 12px;font-size:26px;line-height:1.25;color:${primary}">Welcome to ${brand}, ${name}!</h1>
      <p><strong>${restaurant}</strong> is ready. Sign in to your Shyft console to get your restaurant set up.</p>
      <p style="margin:24px 0"><a href="${loginUrl}" style="display:inline-block;padding:12px 20px;background:${primary};color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Open your Shyft console</a></p>
      <h2 style="margin:28px 0 8px;font-size:18px">Your next steps</h2>
      <ol style="padding-left:22px"><li style="margin:8px 0">Complete your restaurant profile and add tables.</li>
      <li style="margin:8px 0">Add menu categories, items and prices.</li>
      <li style="margin:8px 0">Generate table QR codes and invite your staff.</li>
      <li style="margin:8px 0">Review tax and billing settings, then place a test order.</li></ol>
      <h2 style="margin:28px 0 8px;font-size:18px">Your plan and payment details</h2>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
        <tr><td style="padding:10px 0;border-bottom:1px solid ${mailConfig.brand.theme.border}">Free trial (${safeTrialMonths} months)</td><td style="padding:10px 0;border-bottom:1px solid ${mailConfig.brand.theme.border};text-align:right;font-weight:bold">${safeTrialPrice}</td></tr>
        <tr><td style="padding:10px 0;border-bottom:1px solid ${mailConfig.brand.theme.border}">Monthly plan after trial</td><td style="padding:10px 0;border-bottom:1px solid ${mailConfig.brand.theme.border};text-align:right;font-weight:bold">${safeStandardPrice} / month</td></tr>
        <tr><td style="padding:10px 0;border-bottom:1px solid ${mailConfig.brand.theme.border}">GST</td><td style="padding:10px 0;border-bottom:1px solid ${mailConfig.brand.theme.border};text-align:right">${safeGst}</td></tr>
        <tr><td style="padding:10px 0">Trial ends</td><td style="padding:10px 0;text-align:right">${safeTrialEnd}</td></tr>
      </table>
      <p style="margin:16px 0">${escapeHtml(paymentDetails)}</p>
      <p>You can sign in with the email and password you selected during signup. For your security, we never include your password in email.</p>`),
  };
}

export function createStaffCredentialsEmail({ to, staffName, restaurantName, role, tempPassword }) {
  const brand = mailConfig.brand.name;
  const roleLabel = role === 'restaurant_admin'
    ? 'Restaurant Admin'
    : role === 'waiter'
      ? 'Waiter'
      : role === 'chef'
        ? 'Chef'
        : 'Staff';
  const safeName = escapeHtml(staffName);
  const safeRestaurant = escapeHtml(restaurantName);
  const safeEmail = escapeHtml(to);
  const safePassword = escapeHtml(tempPassword);
  const loginUrl = escapeHtml(mailConfig.brand.consoleUrl);
  return {
    subject: `Your ${brand} ${roleLabel} access for ${restaurantName}`,
    text: [
      `Hello ${staffName},`,
      '',
      `You have been added as ${roleLabel} for ${restaurantName}.`,
      `Sign in to Shyft: ${mailConfig.brand.consoleUrl}`,
      `Email: ${to}`,
      `Temporary password: ${tempPassword}`,
      '',
      'Please change your temporary password after your first sign-in.',
    ].join('\n'),
    html: layout(`<p>Hello ${safeName},</p>
      <p>You have been added as <strong>${roleLabel}</strong> for <strong>${safeRestaurant}</strong>.</p>
      <p><strong>Email:</strong> ${safeEmail}<br/><strong>Temporary password:</strong> ${safePassword}</p>
      <p style="margin:24px 0"><a href="${loginUrl}" style="display:inline-block;padding:12px 20px;background:${mailConfig.brand.theme.primary};color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Sign in to Shyft</a></p>
      <p>Please change your temporary password after your first sign-in.</p>`),
  };
}

export function createContactNotificationEmail({ name, email, phone, restaurantName, city, message }) {
  const brand = mailConfig.brand.name;
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safePhone = escapeHtml(phone || 'Not provided');
  const safeRestaurant = escapeHtml(restaurantName);
  const safeCity = escapeHtml(city || 'Not provided');
  const safeMessage = escapeHtml(message || 'No message provided').replace(/\r?\n/g, '<br>');
  return {
    subject: `New ${brand} contact request: ${restaurantName}`,
    text: [
      `A new contact request was submitted on the ${brand} website.`,
      '',
      `Name: ${name}`,
      `Email: ${email}`,
      `Phone: ${phone || 'Not provided'}`,
      `Restaurant: ${restaurantName}`,
      `City: ${city || 'Not provided'}`,
      '',
      'Message:',
      message || 'No message provided',
    ].join('\n'),
    html: layout(`<p>A new contact request was submitted on the ${brand} website.</p>
      <dl><dt><strong>Name</strong></dt><dd>${safeName}</dd>
      <dt><strong>Email</strong></dt><dd>${safeEmail}</dd>
      <dt><strong>Phone</strong></dt><dd>${safePhone}</dd>
      <dt><strong>Restaurant</strong></dt><dd>${safeRestaurant}</dd>
      <dt><strong>City</strong></dt><dd>${safeCity}</dd></dl>
      <p><strong>Message</strong></p><p>${safeMessage}</p>`),
  };
}
