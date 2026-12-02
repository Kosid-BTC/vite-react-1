import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/types/database.types';

export async function createSupabaseServerClient() {
  // This branch still uses the public-schema Database contract. Never let an
  // explicitly configured marketing_os Preview silently query public tables.
  // The target lacks required tables/RPCs; remove this denial only after
  // schema-aware reconciliation and authenticated tenant qualification.
  if (process.env.VERCEL_ENV === 'preview') {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const schema = process.env.NEXT_PUBLIC_SUPABASE_SCHEMA;
    const target = 'https://waigsnxhrlwtiotspaim.supabase.co';
    if ((url !== target && url !== target + '/') || schema !== 'marketing_os') {
      throw new Error('MARKETING_OS_PREVIEW_TARGET_MISMATCH');
    }
    throw new Error('MARKETING_OS_TARGET_CLIENT_NOT_RECONCILED');
  }

  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server Components cannot always mutate cookies. Middleware/route handlers refresh sessions.
          }
        },
      },
    },
  );
}
