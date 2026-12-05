import assert from 'node:assert/strict';
import { isPreviewBindingAllowed } from '../src/lib/supabase/preview-binding';
const cases: [string, Parameters<typeof isPreviewBindingAllowed>, boolean][] = [
  [
    "authorized public contract",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co",
      "sb_publishable_synthetic_test",
      "public"
    ],
    true
  ],
  [
    "implicit public contract",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co",
      "sb_publishable_synthetic_test",
      undefined
    ],
    true
  ],
  [
    "old production",
    [
      "preview",
      "https://bjozpwdtqbpwcxnqguka.supabase.co",
      "sb_publishable_synthetic_test",
      "public"
    ],
    false
  ],
  [
    "shared website auth target",
    [
      "preview",
      "https://waigsnxhrlwtiotspaim.supabase.co",
      "sb_publishable_synthetic_test",
      "public"
    ],
    false
  ],
  [
    "recovery sandbox not runtime authorized",
    [
      "preview",
      "https://tdcamkqnwyktowedxhhi.supabase.co",
      "sb_publishable_synthetic_test",
      "public"
    ],
    false
  ],
  [
    "missing url",
    [
      "preview",
      undefined,
      "sb_publishable_synthetic_test",
      "public"
    ],
    false
  ],
  [
    "missing key",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co",
      undefined,
      "public"
    ],
    false
  ],
  [
    "secret key",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co",
      "sb_secret_synthetic",
      "public"
    ],
    false
  ],
  [
    "schema mismatch",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co",
      "sb_publishable_synthetic_test",
      "marketing_os"
    ],
    false
  ],
  [
    "host suffix",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co.example.com",
      "sb_publishable_synthetic_test",
      "public"
    ],
    false
  ],
  [
    "local unchanged",
    [
      "development",
      "http://127.0.0.1:54321",
      "synthetic",
      "public"
    ],
    true
  ],
  [
    "production unchanged",
    [
      "production",
      undefined,
      undefined,
      undefined
    ],
    true
  ]
];
for (const [name, args, expected] of cases) assert.equal(isPreviewBindingAllowed(...args), expected, name);
console.log('PREVIEW_RUNTIME_BINDING_ASSERTIONS=' + cases.length);
