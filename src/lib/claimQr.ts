import type { SupabaseClient } from '@supabase/supabase-js';

// Returns a ticket, or null if the QR has expired
export async function claimQr(supabase: SupabaseClient, token: string): Promise<string | null> {
  const key = `lizai-ticket-${token}`;
  const saved = sessionStorage.getItem(key); // survives a page refresh
  if (saved) return saved;

  const { data, error } = await supabase.rpc('claim_qr', { p_token: token });
  if (error) throw error;
  if (data) sessionStorage.setItem(key, data);
  return data ?? null;
}
