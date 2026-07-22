import type { Handler } from '@netlify/functions';

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const SITE_URL = process.env.URL;

export const handler: Handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  const { first_name, last_name, teacher_id, approval_token } = JSON.parse(event.body || '{}');

  const approveLink = `${SITE_URL}/.netlify/functions/approve-teacher?token=${approval_token}&action=approve`;
  const rejectLink = `${SITE_URL}/.netlify/functions/approve-teacher?token=${approval_token}&action=reject`;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'Liz AI <onboarding@resend.dev>',
        to: ADMIN_EMAIL,
        subject: `New lecturer registration pending: ${first_name} ${last_name}`,
        html: `
          <div style="font-family: sans-serif; padding: 20px; color: #1e293b;">
            <h2 style="color: #0f172a;">Lecturer Approval Required</h2>
            <p>A new lecturer has registered on <strong>Liz AI</strong> and requires authorization:</p>
            <p><strong>Name:</strong> ${first_name} ${last_name}</p>
            <p><strong>Teacher ID:</strong> ${teacher_id}</p>
            <div style="margin-top: 25px;">
              <a href="${approveLink}" style="background:#166534;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;margin-right:12px;font-weight:bold;display:inline-block;">Approve</a>
              <a href="${rejectLink}" style="background:#991b1b;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:bold;display:inline-block;">Reject</a>
            </div>
          </div>
        `,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return { statusCode: 500, body: JSON.stringify({ error: errText }) };
    }

    return { statusCode: 200, body: JSON.stringify({ sent: true }) };
  } catch (err: any) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};