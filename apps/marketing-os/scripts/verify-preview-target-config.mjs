import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

// Development Preview only. No network, credentials, database access or deployment.
// Require explicit project + schema; do not silently fall back to public or legacy.
export function qualifyPreviewTarget({ environment, url, schema } = {}) {
  if (environment !== 'preview') throw new Error('MARKETING_OS_PREVIEW_ONLY');
  if (schema !== 'marketing_os') throw new Error('MARKETING_OS_SCHEMA_MISMATCH');
  const origin = 'https://waigsnxhrlwtiotspaim.supabase.co';
  if (url !== origin && url !== `${origin}/`) {
    throw new Error('MARKETING_OS_PROJECT_MISMATCH');
  }
  return { url: origin, schema: 'marketing_os' };
}

export function runRegression() {
  const good = { environment: 'preview', url: 'https://waigsnxhrlwtiotspaim.supabase.co', schema: 'marketing_os' };
  const expected = { url: good.url, schema: good.schema };
  assert.deepEqual(qualifyPreviewTarget(good), expected);
  assert.deepEqual(qualifyPreviewTarget({ ...good, url: `${good.url}/` }), expected);
  const cases = [
    ['environment', 'production', 'MARKETING_OS_PREVIEW_ONLY'],
    ['environment', 'development', 'MARKETING_OS_PREVIEW_ONLY'],
    ['environment', undefined, 'MARKETING_OS_PREVIEW_ONLY'],
    ['schema', undefined, 'MARKETING_OS_SCHEMA_MISMATCH'],
    ['schema', '', 'MARKETING_OS_SCHEMA_MISMATCH'],
    ['schema', 'public', 'MARKETING_OS_SCHEMA_MISMATCH'],
    ['schema', 'marketing_os ', 'MARKETING_OS_SCHEMA_MISMATCH'],
    ['url', undefined, 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', 'https://bjozpwdtqbpwcxnqguka.supabase.co', 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', 'https://roprejhnhoaqlctltwfs.supabase.co', 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', 'http://waigsnxhrlwtiotspaim.supabase.co', 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', `${good.url}.example.org`, 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', `${good.url}/rest/v1`, 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', `${good.url}?x=1`, 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', `${good.url}#x`, 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', 'https://user@waigsnxhrlwtiotspaim.supabase.co', 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', `${good.url}:443`, 'MARKETING_OS_PROJECT_MISMATCH'],
    ['url', ` ${good.url}`, 'MARKETING_OS_PROJECT_MISMATCH'],
  ];
  for (const [key, value, code] of cases) {
    assert.throws(() => qualifyPreviewTarget({ ...good, [key]: value }), { message: code });
  }
  console.log(`Preview target guard: ${cases.length + 2}/${cases.length + 2} PASS (offline synthetic cases)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) runRegression();
