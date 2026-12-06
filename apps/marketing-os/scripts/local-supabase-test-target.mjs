// Safety boundary for destructive disposable-local integration verifiers.
// Loopback is necessary, not proof that a database is disposable.
const origin = 'http://127.0.0.1:54321';
export function requireLocalSupabaseUrl(value) {
  if (![origin, `${origin}/`, 'http://localhost:54321', 'http://localhost:54321/'].includes(value)) {
    throw new Error('Refusing non-local Supabase integration verification');
  }
  return origin;
}
export function localSupabaseFetch(input, init = {}) {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.origin !== origin || url.username || url.password) {
    throw new Error('Refusing non-local Supabase integration request');
  }
  return fetch(input, { ...init, redirect: 'error' });
}
