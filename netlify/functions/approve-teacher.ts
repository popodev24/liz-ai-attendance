import type { Handler } from '@netlify/functions';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
  process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
);

export const handler: Handler = async (event) => {
  const token = event.queryStringParameters?.token;
  const action = event.queryStringParameters?.action;

  if (!token || !action) {
    return { statusCode: 400, body: 'Missing required token or action.' };
  }

  const newStatus = action === 'approve' ? 'approved' : 'rejected';

  const { error } = await supabase
    .from('teachers')
    .update({ status: newStatus })
    .eq('approval_token', token);

  if (error) {
    return { statusCode: 500, body: `Database Update Error: ${error.message}` };
  }

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'text/html' },
    body: `
      <html>
        <body style="font-family: sans-serif; text-align: center; padding: 60px; background-color: #0f172a; color: white;">
          <h2>Lecturer Status Updated: <span style="color: ${newStatus === 'approved' ? '#4ade80' : '#f87171'};">${newStatus.toUpperCase()}</span></h2>
          <p>The record in Supabase has been updated. You can safely close this tab now.</p>
        </body>
      </html>
    `,
  };
};