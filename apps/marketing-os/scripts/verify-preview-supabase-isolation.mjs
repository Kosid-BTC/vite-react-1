import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// This preflight only validates source configuration. It does not attest the
// opaque key's project binding, remote Auth, Data API, or deployment safety.
// Recovery Sandbox authorization is not authorization to deploy against it.
export function verifyPreviewEnv(source, runtimeEnv = {}) {
  const expected = 'https://roprejhnhoaqlctltwfs.supabase.co';
  const forbidden = 'bjozpwdtqbpwcxnqguka';
  const keys = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'];
  if (typeof source !== 'string' || source.includes(forbidden)) throw new Error('Preview configuration contains forbidden production project or is unavailable');
  const values = Object.create(null);
  for (const line of source.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!match || !keys.includes(match[1])) continue;
    const name = match[1];
    if (Object.hasOwn(values, name)) throw new Error('Duplicate required Preview variable');
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    values[name] = value;
  }
  if (values[keys[0]] !== expected) throw new Error('Preview URL does not match authorized Development project');
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(values[keys[1]] ?? '')) throw new Error('Preview requires a publishable client key');
  for (const key of keys) {
    if (Object.hasOwn(runtimeEnv, key) && runtimeEnv[key] !== values[key]) throw new Error('Conflicting process environment');
  }
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const source = readFileSync(process.argv[2], 'utf8');
    verifyPreviewEnv(source, process.env);
    console.log('PREVIEW_DEVELOPMENT_CONFIG_PREFLIGHT=PASS');
  } catch {
    console.error('PREVIEW_DEVELOPMENT_CONFIG_PREFLIGHT=FAIL; verify Development-only Vercel Preview configuration');
    process.exitCode = 1;
  }
}
