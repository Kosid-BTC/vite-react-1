import { isPreviewBindingAllowed } from '@/lib/supabase/preview-binding';
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = new Set(['/login', '/auth/confirm']);

export async function middleware(request: NextRequest) {
  if (!isPreviewBindingAllowed(process.env.VERCEL_ENV, process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, process.env.NEXT_PUBLIC_SUPABASE_SCHEMA, process.env.VERCEL, process.env.VERCEL_TARGET_ENV)) {
    return new NextResponse('MARKETING_OS_PREVIEW_BINDING_DENIED', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  let response = NextResponse.next({ request });

  const pathname = request.nextUrl.pathname;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  // Missing public configuration must never crash Edge Middleware. Public routes
  // remain renderable, while protected Production routes fail closed at /login.
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('MARKETING_OS_AUTH_CONFIG=UNAVAILABLE');
    if (PUBLIC_PATHS.has(pathname)) return response;

    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    loginUrl.searchParams.set('error', 'configuration_unavailable');
    loginUrl.searchParams.set('next', `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  const supabase = createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getUser() verifies the session with Supabase Auth and also refreshes stale cookies.
  const { data: { user } } = await supabase.auth.getUser();

  // A commit SHA is public provenance, never a credential. Fixture routes
  // must pass the same authentication boundary as every protected route.
  if (!user && !PUBLIC_PATHS.has(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    const nextPath = `${request.nextUrl.pathname}${request.nextUrl.search}`;
    loginUrl.search = '';
    loginUrl.searchParams.set('next', nextPath);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
