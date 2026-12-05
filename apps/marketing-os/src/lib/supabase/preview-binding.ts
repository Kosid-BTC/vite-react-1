// Preview-only runtime defence in depth. This candidate's Database contract is public.
// A Recovery Sandbox is not an authorized runtime target. Key/project attestation is a separate gate.
export function isPreviewBindingAllowed(environment: string | undefined, url: string | undefined, key: string | undefined, schema: string | undefined) {
  if (environment !== 'preview') return true;
  return url === 'https://roprejhnhoaqlctltwfs.supabase.co'
    && typeof key === 'string'
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
    && (schema === undefined || schema === 'public');
}
