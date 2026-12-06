// Preview-only runtime defence in depth. This candidate's Database contract is public.
// A Recovery Sandbox is not an authorized runtime target. Key/project attestation is a separate gate.
// Hosted environment metadata must not silently fall through to the local-development exception.
// Fail closed until independent key/project, isolation and Actual JWT gates pass.
// Only a separately qualified release may change this constant.
const PREVIEW_RUNTIME_QUALIFIED: boolean = false;

export function isPreviewBindingAllowed(environment: string | undefined, url: string | undefined, key: string | undefined, schema: string | undefined, vercel?: string, targetEnvironment?: string) {
  if (environment === 'production') return targetEnvironment === undefined || targetEnvironment === 'production';
  if (environment !== 'preview') {
    return (environment === undefined || environment === 'development')
      && vercel === undefined && targetEnvironment === undefined;
  }
  if (targetEnvironment !== undefined && targetEnvironment !== 'preview') return false;
  return PREVIEW_RUNTIME_QUALIFIED
    && url === 'https://roprejhnhoaqlctltwfs.supabase.co'
    && typeof key === 'string'
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(key)
    && (schema === undefined || schema === 'public');
}
