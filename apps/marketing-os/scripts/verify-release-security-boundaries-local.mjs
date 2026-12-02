const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  throw new Error('Missing local Supabase environment; verifier fails closed');
}

// Enforce the local-only boundary in the verifier itself, not just its CI caller.
// This script creates test users and workspaces using a service credential.
const localTarget = new URL(url);
if (
  localTarget.protocol !== 'http:' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(localTarget.hostname) ||
  localTarget.username || localTarget.password ||
  localTarget.pathname !== '/' || localTarget.search || localTarget.hash
) {
  throw new Error('Refusing non-local Supabase security verification');
}

const testPassword = 'Local-Release-Security-2026!';
const runId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

async function request(path, { method = 'GET', token, apikey = anonKey, body } = {}) {
  const response = await fetch(`${localTarget.origin}${path}`, {
    redirect: 'error',
    method,
    headers: {
      apikey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return { response, data };
}

function check(condition, message, detail) {
  if (!condition) throw new Error(`${message}${detail === undefined ? '' : `\n${JSON.stringify(detail, null, 2)}`}`);
}

async function createUser(label) {
  const email = `release-security-${label}-${runId}@example.test`;
  const result = await request('/auth/v1/admin/users', {
    method: 'POST', token: serviceKey, apikey: serviceKey,
    body: { email, password: testPassword, email_confirm: true },
  });
  check(result.response.ok, `create local user ${label} failed`, result.data);
  return { id: result.data.id, email };
}

async function signIn(user) {
  const result = await request('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email: user.email, password: testPassword },
  });
  check(result.response.ok && result.data?.access_token, `local sign-in failed for ${user.email}`, result.data);
  return result.data.access_token;
}

function rpc(fn, body, token, apikey = anonKey) {
  return request(`/rest/v1/rpc/${fn}`, { method: 'POST', body, token, apikey });
}

// A generic HTTP error is not proof of authorization enforcement.
function isExplicitDenial(result, allowUnexposed = false) {
  const status = result.response.status;
  const code = result.data?.code;
  return ((status === 401 || status === 403) && code === '42501') ||
    (allowUnexposed && status === 404 && code === 'PGRST202');
}

async function expectRejected(label, result, allowUnexposed = false) {
  check(isExplicitDenial(result, allowUnexposed), `${label}: explicit authorization denial not established`, {
    status: result.response.status,
    code: result.data?.code ?? null,
  });
}

// Run the denial-classifier regression matrix before any test user is created.
for (const [status, code, allowUnexposed, expected] of [[401,"42501",false,true],[403,"42501",false,true],[404,"PGRST202",true,true],[404,"PGRST202",false,false],[500,"42501",true,false],[503,"PGRST202",true,false],[400,"22P02",false,false],[401,"PGRST301",false,false],[403,null,false,false],[200,"42501",false,false],[404,"42P01",true,false],[429,"42501",false,false]]) {
  check(isExplicitDenial({ response: { status }, data: { code } }, allowUnexposed) === expected,
    'authorization denial classifier regression', { status, code, allowUnexposed, expected });
}

const ownerA = await createUser('owner-a');
const ownerB = await createUser('owner-b');
const tokenA = await signIn(ownerA);
const tokenB = await signIn(ownerB);

const a = await rpc('create_workspace', { p_name: `Security-A-${runId}` }, tokenA);
const b = await rpc('create_workspace', { p_name: `Security-B-${runId}` }, tokenB);
check(a.response.ok && b.response.ok, 'authenticated workspace bootstrap failed', { a: a.data, b: b.data });
const wsA = a.data;
const wsB = b.data;
check(typeof wsA === 'string' && typeof wsB === 'string' && wsA !== wsB, 'expected distinct local workspaces', { wsA, wsB });

const publicDenied = [
  ['create_workspace', { p_name: `Public-${runId}` }],
  ['ensure_default_workspace', {}],
  ['list_members', { p_workspace: wsA }],
  ['set_member_role', { p_workspace: wsA, p_user: ownerB.id, p_role: 'viewer' }],
  ['remove_member', { p_workspace: wsA, p_user: ownerB.id }],
  ['is_member', { ws: wsA }],
];
for (const [fn, body] of publicDenied) await expectRejected(`unauthenticated RPC ${fn}`, await rpc(fn, body));

// Internal-only primitives must not be callable directly by authenticated clients.
for (const [fn, body] of [
  ['update_updated_at', {}],
  ['is_service_role', {}],
  ['guard_org_credits', {}],
  ['touch_updated_at', {}],
]) {
  await expectRejected(`authenticated direct internal RPC ${fn}`, await rpc(fn, body, tokenA), true);
}

// Representative service-only RPCs must reject authenticated clients before any mutation occurs.
for (const [fn, body] of [
  ['claim_job', { p_worker_id: `client-${runId}`, p_kinds: null }],
  ['reserve_quota_from_pool', { p_units: 1 }],
  ['channel_refresh_token', { p_channel_id: '00000000-0000-0000-0000-000000000000' }],
]) {
  await expectRejected(`authenticated service-only RPC ${fn}`, await rpc(fn, body, tokenA));
}

// YouTube credential/quota tables are intentionally backend-only: anon/authenticated Data API denied,
// while service_role can read them. No production-like data is created by this verifier.
for (const table of ['youtube_projects', 'youtube_quota']) {
  await expectRejected(`anonymous backend-only table ${table}`, await request(`/rest/v1/${table}?select=*`, { apikey: anonKey }));
  await expectRejected(`authenticated backend-only table ${table}`, await request(`/rest/v1/${table}?select=*`, { token: tokenA }));
  const serviceRead = await request(`/rest/v1/${table}?select=*`, { token: serviceKey, apikey: serviceKey });
  check(serviceRead.response.ok, `service_role cannot read backend-only table ${table}`, serviceRead.data);
}

const role = await rpc('workspace_role_for', { p_workspace: wsB }, tokenA);
check(role.response.ok && role.data === null, 'cross-workspace role disclosure', role.data);
for (const helper of ['can_edit_workspace', 'can_review_workspace', 'can_manage_workspace']) {
  const result = await rpc(helper, { p_workspace: wsB }, tokenA);
  check(result.response.ok && result.data === false, `${helper} granted cross-workspace access`, result.data);
}
const members = await rpc('list_members', { p_workspace: wsB }, tokenA);
check(isExplicitDenial(members) || (members.response.ok && Array.isArray(members.data) && members.data.length === 0), 'cross-workspace member denial not established', { status: members.response.status, code: members.data?.code ?? null });

console.log(JSON.stringify({
  gate: 'RELEASE_SECURITY_BOUNDARIES_LOCAL',
  status: 'PASS',
  users: 2,
  workspaces: 2,
  publicRpcDenials: publicDenied.map(([fn]) => fn),
  internalDirectInvocation: 'DENIED',
  authenticatedServiceOnlyRpcInvocation: 'DENIED',
  youtubeBackendOnlyAccess: {
    anon: 'DENIED',
    authenticated: 'DENIED',
    serviceRoleRead: 'ALLOWED'
  },
  crossWorkspaceAuthorization: 'DENIED',
  remoteSupabaseTouched: false,
  productionTouched: false
}, null, 2));
