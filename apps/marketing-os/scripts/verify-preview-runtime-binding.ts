import assert from 'node:assert/strict';
import { isPreviewBindingAllowed } from '../src/lib/supabase/preview-binding';
const cases: [string, Parameters<typeof isPreviewBindingAllowed>, boolean][] = [
  [
    "unqualified explicit public contract",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co",
      "sb_publishable_synthetic_test",
      "public"
    ],
    false
  ],
  [
    "unqualified implicit public contract",
    [
      "preview",
      "https://roprejhnhoaqlctltwfs.supabase.co",
      "sb_publishable_synthetic_test",
      undefined
    ],
    false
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
  ],
  ["local no metadata", [undefined, undefined, undefined, undefined], true],
  ["hosted missing env", [undefined, "https://bjozpwdtqbpwcxnqguka.supabase.co", "sb_publishable_synthetic_test", "public", "1"], false],
  ["target preview missing env", [undefined, "https://bjozpwdtqbpwcxnqguka.supabase.co", "sb_publishable_synthetic_test", "public", undefined, "preview"], false],
  ["hosted unknown env", ["staging", "https://bjozpwdtqbpwcxnqguka.supabase.co", "sb_publishable_synthetic_test", "public", "1", "staging"], false],
  ["hosted development env", ["development", "https://bjozpwdtqbpwcxnqguka.supabase.co", "sb_publishable_synthetic_test", "public", "1"], false],
  ["preview with production target", ["preview", "https://roprejhnhoaqlctltwfs.supabase.co", "sb_publishable_synthetic_test", "public", "1", "production"], false],
  ["preview custom target", ["preview", "https://roprejhnhoaqlctltwfs.supabase.co", "sb_publishable_synthetic_test", "public", "1", "staging"], false],
  ["production with preview target", ["production", "https://bjozpwdtqbpwcxnqguka.supabase.co", "sb_publishable_synthetic_test", "public", "1", "preview"], false],
  ["explicit hosted preview unqualified", ["preview", "https://roprejhnhoaqlctltwfs.supabase.co", "sb_publishable_synthetic_test", "public", "1", "preview"], false],
  ["explicit production unchanged", ["production", "https://bjozpwdtqbpwcxnqguka.supabase.co", "sb_publishable_synthetic_test", "public", "1", "production"], true],
];
for (const [name, args, expected] of cases) assert.equal(isPreviewBindingAllowed(...args), expected, name);
console.log('PREVIEW_RUNTIME_BINDING_ASSERTIONS=' + cases.length);
