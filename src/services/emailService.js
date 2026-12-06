import nodemailer from 'nodemailer';
import { createTransport as createVerifiedTransport, formatBrandedFrom } from '../mailer/transport.js';
import { createStaffCredentialsEmail } from '../mailer/templates.js';

function buildTransporter() {
  try {
    return createVerifiedTransport();
  } catch (error) {
    if (process.env.SMTP_HOST) throw error;
    return nodemailer.createTransport({ jsonTransport: true });
  }
}

export async function sendAdminCredentialsEmail({
  to,
  adminName,
  restaurantName,
  tempPassword,
}) {
  return sendStaffCredentialsEmail({
    to,
    staffName: adminName,
    restaurantName,
    role: 'restaurant_admin',
    tempPassword,
  });
}

export async function sendStaffCredentialsEmail({
  to,
  staffName,
  restaurantName,
  role,
  tempPassword,
}) {
  const transporter = buildTransporter();
  const from = formatBrandedFrom(process.env.SMTP_FROM || process.env.MAIL_FROM || 'no-reply@rms.local');
  const message = createStaffCredentialsEmail({ to, staffName, restaurantName, role, tempPassword });

  const result = await transporter.sendMail({
    from,
    ...((process.env.SMTP_REPLY_TO || process.env.MAIL_REPLY_TO) && {
      replyTo: process.env.SMTP_REPLY_TO || process.env.MAIL_REPLY_TO,
    }),
    to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });

  return {
    sent: true,
    messageId: result.messageId || null,
    transport: process.env.SMTP_HOST ? 'smtp' : 'json',
    preview: typeof result.message === 'string' ? result.message : null,
  };
}
