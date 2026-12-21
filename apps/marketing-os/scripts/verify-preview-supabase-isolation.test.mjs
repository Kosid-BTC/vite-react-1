import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyPreviewEnv } from './verify-preview-supabase-isolation.mjs';

const cases = [
  [
    "valid Development config",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://roprejhnhoaqlctltwfs.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\n",
    {},
    true
  ],
  [
    "missing config",
    "",
    {},
    false
  ],
  [
    "Production URL",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://bjozpwdtqbpwcxnqguka.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\n",
    {},
    false
  ],
  [
    "unapproved Recovery Sandbox",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://tdcamkqnwyktowedxhhi.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\n",
    {},
    false
  ],
  [
    "arbitrary URL",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://example.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\n",
    {},
    false
  ],
  [
    "secret client key",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://roprejhnhoaqlctltwfs.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_secret_synthetic_test_only\"\n",
    {},
    false
  ],
  [
    "duplicate URL",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://roprejhnhoaqlctltwfs.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\nNEXT_PUBLIC_SUPABASE_URL=https://roprejhnhoaqlctltwfs.supabase.co\n",
    {},
    false
  ],
  [
    "missing key",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://roprejhnhoaqlctltwfs.supabase.co\"",
    {},
    false
  ],
  [
    "Production secondary variable",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://roprejhnhoaqlctltwfs.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\nOTHER_DB_URL=https://bjozpwdtqbpwcxnqguka.supabase.co\n",
    {},
    false
  ],
  [
    "process URL conflict",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://roprejhnhoaqlctltwfs.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\n",
    {
      "NEXT_PUBLIC_SUPABASE_URL": "https://bjozpwdtqbpwcxnqguka.supabase.co"
    },
    false
  ],
  [
    "process key conflict",
    "NEXT_PUBLIC_SUPABASE_URL=\"https://roprejhnhoaqlctltwfs.supabase.co\"\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\"sb_publishable_synthetic_test_only\"\n",
    {
      "NEXT_PUBLIC_SUPABASE_ANON_KEY": "different"
    },
    false
  ]
];
for (const [name, source, env, expected] of cases) {
  test(name, () => {
    if (expected) assert.equal(verifyPreviewEnv(source, env), true);
    else assert.throws(() => verifyPreviewEnv(source, env));
  });
}
