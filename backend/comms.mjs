// Preston Automotive Group — Pluggable SMS (Twilio) & Outbound Email Dispatcher + Persistent Outbox

export async function dispatchSms(db, { toPhone, message, category = '2fa_otp', metadata = {} }) {
  const cleanPhone = String(toPhone || '').trim() || '(Not Provided)';
  const sid = db.getSetting('twilio_account_sid') || process.env.TWILIO_ACCOUNT_SID || '';
  const authToken = db.getSetting('twilio_auth_token') || process.env.TWILIO_AUTH_TOKEN || '';
  const fromNumber = db.getSetting('twilio_from_number') || process.env.TWILIO_FROM_NUMBER || '';

  let deliveryStatus = 'logged_outbox';
  if (sid && authToken && fromNumber && cleanPhone.replace(/\D/g, '').length >= 10) {
    try {
      const e164 = cleanPhone.startsWith('+')
        ? cleanPhone
        : `+1${cleanPhone.replace(/\D/g, '').slice(-10)}`;
      const form = new URLSearchParams({ To: e164, From: fromNumber, Body: message });
      const basicAuth = Buffer.from(`${sid}:${authToken}`).toString('base64');
      const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: form.toString()
      });
      if (resp.ok) {
        deliveryStatus = 'sent_live';
      }
    } catch {
      deliveryStatus = 'logged_outbox';
    }
  }

  return db.logOutboxMessage({
    channel: 'sms',
    recipient: cleanPhone,
    subject: 'Preston Onboarding SMS Verification',
    body: message,
    category,
    deliveryStatus,
    metadata
  });
}

export async function dispatchEmail(db, { toEmail, subject, body, category = 'notification', metadata = {} }) {
  const cleanEmail = String(toEmail || '').trim().toLowerCase();
  const webhookUrl = db.getSetting('email_webhook_url') || process.env.EMAIL_WEBHOOK_URL || '';
  const resendKey = db.getSetting('resend_api_key') || process.env.RESEND_API_KEY || '';
  const fromEmail = db.getSetting('email_from') || process.env.EMAIL_FROM || 'onboarding@prestonmotor.com';

  let deliveryStatus = 'logged_outbox';
  if (resendKey && cleanEmail.includes('@')) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [cleanEmail],
          subject,
          text: body
        })
      });
      if (resp.ok) deliveryStatus = 'sent_live';
    } catch {
      deliveryStatus = 'logged_outbox';
    }
  } else if (webhookUrl && cleanEmail.includes('@')) {
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: cleanEmail, subject, body, category, metadata })
      });
      if (resp.ok) deliveryStatus = 'sent_live';
    } catch {
      deliveryStatus = 'logged_outbox';
    }
  }

  return db.logOutboxMessage({
    channel: 'email',
    recipient: cleanEmail,
    subject,
    body,
    category,
    deliveryStatus,
    metadata
  });
}

export function buildWelcomePacketEmail({ name, employeeNumber, location, role, startDate, supervisorName, mentorName }) {
  const subject = `Welcome to Preston Automotive Group, ${name}! Your Day 1 Readiness Packet (${location})`;
  const body = `Welcome to the Preston Automotive Group family, ${name}!

We are thrilled to have you joining ${location} as a ${role} (Employee #${employeeNumber}) starting on ${startDate}.

============================================================
1. YOUR DAY 1 SCHEDULE
============================================================
• 8:30 AM — Arrive at ${location} Main Reception Desk
• 8:45 AM — Join Morning Store Huddle & Team Introduction
• 9:15 AM — HR I-9, Payroll Direct Deposit & 401(k) Orientation
• 10:30 AM — System Login Verification (CDK Unify SSO, VinSolutions, DMS, Dialer & Call Recording)
• 12:00 PM — Welcome Lunch with Your Assigned Culture Mentor (${mentorName})
• 1:15 PM — Showroom Tour, KeyTrak Orientation & 12-Step Deal Shadowing
• 4:00 PM — End-of-Day Debrief with ${supervisorName}

============================================================
2. WHO TO ASK FOR ON ARRIVAL
============================================================
• Direct Supervisor: ${supervisorName}
• Peer Buddy / Culture Mentor: ${mentorName}

============================================================
3. DRESS CODE STANDARDS
============================================================
• Preston Signature Stores: Crisp Preston branded polo or collared button-down shirt, tailored dress slacks/chinos, clean closed-toe dress/casual footwear, and name badge.
• Boulevard Lincoln: Elevated white-glove business attire / blazer aligned with the Lincoln Luxury Experience.
• Fixed Ops / Technicians: Provided PAG uniform shirt and safety-rated footwear.

============================================================
4. WHAT TO BRING ON DAY 1
============================================================
[ ] Valid Driver's License (for lot, demo & insurance verification)
[ ] I-9 Identification (Passport OR Driver's License + Social Security Card / Birth Certificate)
[ ] Voided Check or Bank Routing & Account Number for Direct Deposit
[ ] State Motor Vehicle Salesperson Licensing Documents (if in Sales)
[ ] Smartphone (to install CDK Modern Retail CRM, CRM Video & Preston Onboarding App)

============================================================
5. SYSTEM PROVISIONING INITIATED
============================================================
IT & Store Operations have queued your credentials for:
• CRM: CDK Modern Retail CRM (launch.cdkunify.com / Mobile "Unify") & VinSolutions
• DMS & Desking: CDK Drive / Dealertrack / AutoFi
• Phone Dialer & Recorded-Line Quality Assurance Portal

See you on Day 1!
— Preston Automotive Group People & AI Operations`;

  return { subject, body };
}
