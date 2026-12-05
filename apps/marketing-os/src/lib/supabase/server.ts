import { isPreviewBindingAllowed } from '@/lib/supabase/preview-binding';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/types/database.types';

export async function createSupabaseServerClient() {
  if (!isPreviewBindingAllowed(process.env.VERCEL_ENV, process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, process.env.NEXT_PUBLIC_SUPABASE_SCHEMA, process.env.VERCEL, process.env.VERCEL_TARGET_ENV)) {
    throw new Error('MARKETING_OS_PREVIEW_BINDING_DENIED');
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
