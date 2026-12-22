import 'server-only';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const QA_URL = 'https://waigsnxhrlwtiotspaim.supabase.co';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isQaEnabled() {
  return process.env.VERCEL_ENV === 'preview' && process.env.NEXT_PUBLIC_SUPABASE_URL === QA_URL;
}
export async function callEbook(kind: 'checkout' | 'download', tenant: string) {
  if (!isQaEnabled() || !UUID.test(tenant)) return new Response(null, { status: 403 });
  const client = await createSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user || user.is_anonymous) return new Response(null, { status: 401 });
  const { data: { session } } = await client.auth.getSession();
  if (!session || session.user.id !== user.id) return new Response(null, { status: 401 });
  // Edge function re-verifies token and authorization. Never pass service role to client.
  return fetch(QA_URL + '/functions/v1/btc-bio-ebook-' + kind + '-qa', {
    method: 'POST', cache: 'no-store',
    headers: { authorization: 'Bearer ' + session.access_token, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenant })
  });
}
