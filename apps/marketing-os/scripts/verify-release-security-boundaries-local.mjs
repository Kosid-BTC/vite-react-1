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

// A SQL NULL composite may be represented as null, [], or one all-null jobs row.
const jobColumns = ['id','org_id','kind','payload','status','attempts','max_attempts','run_after','claimed_at','claimed_by','last_error','created_at','updated_at'];
function isNoClaim(data) {
  if (data === null) return true;
  if (Array.isArray(data) && (data.length === 0 || (data.length === 1 && data[0] === null))) return true;
  const row = Array.isArray(data) && data.length === 1 ? data[0] : data;
  return row !== null && typeof row === 'object' && !Array.isArray(row)
    && Object.keys(row).length === jobColumns.length
    && jobColumns.every(key => Object.hasOwn(row, key) && row[key] === null);
}
const nullRow = Object.fromEntries(jobColumns.map(key => [key, null]));
for (const [value, expected] of [[null,true],[[],true],[[null],true],[nullRow,true],[[nullRow],true],[{},false],[{id:null},false],[{...nullRow,id:'unexpected'},false],[[nullRow,nullRow],false],['',false]]) {
  check(isNoClaim(value) === expected, 'claim_job no-op response classifier regression');
}
async function jobSnapshot() {
  const result = await request('/rest/v1/jobs?select=id,status,attempts,claimed_at,claimed_by&order=id.asc', { token: serviceKey, apikey: serviceKey });
  check(result.response.ok && Array.isArray(result.data), 'service job snapshot failed', {status: result.response.status,code: result.data?.code});
  return result.data;
}
const jobsBefore = await jobSnapshot();
const workerNoop = await rpc('claim_job', { p_worker_id: `service-control-${runId}`, p_kinds: [] }, serviceKey, serviceKey);
check(workerNoop.response.status === 200 && isNoClaim(workerNoop.data), 'service-only claim_job positive no-op control failed', {
  status: workerNoop.response.status, code: workerNoop.data?.code ?? null,
  shape: Array.isArray(workerNoop.data) ? `array:${workerNoop.data.length}` : typeof workerNoop.data,
  keys: Object.keys(Array.isArray(workerNoop.data) ? workerNoop.data[0] ?? {} : workerNoop.data ?? {}),
});
check(JSON.stringify(await jobSnapshot()) === JSON.stringify(jobsBefore), 'empty kind claim changed job state');

// All eight service-only business RPCs must reject both anonymous and authenticated clients.
// This verifier is local-only; use no-op/invalid arguments and an absent fixture ID.
const absentFixtureId = '00000000-0000-0000-0000-000000000000';
const serviceOnlyCalls = [
  ['claim_job', { p_worker_id: `client-${runId}`, p_kinds: [] }],
  ['complete_job', { p_job_id: absentFixtureId, p_ok: false }],
  ['defer_job', { p_job_id: absentFixtureId, p_run_after: '2099-01-01T00:00:00Z' }],
  ['reserve_quota', { p_project_key: `denial-${runId}`, p_units: 0, p_daily_limit: 10 }],
  ['release_quota', { p_project_key: `denial-${runId}`, p_units: 0 }],
  ['reserve_quota_from_pool', { p_units: 1 }],
  ['reserve_quota_for_channel', { p_channel_id: absentFixtureId, p_units: 0 }],
  ['channel_refresh_token', { p_channel_id: absentFixtureId }],
];
for (const [fn, body] of serviceOnlyCalls) {
  await expectRejected(`anonymous service-only RPC ${fn}`, await rpc(fn, body));
  await expectRejected(`authenticated service-only RPC ${fn}`, await rpc(fn, body, tokenA));
}

// Invalid service-role quota inputs must fail before any quota ledger mutation.
const invalidQuotaCalls = [];
for (const units of [null, 0, -1]) {
  invalidQuotaCalls.push(
    ['reserve_quota', { p_project_key: `invalid-quota-${runId}`, p_units: units, p_daily_limit: 10 }],
    ['release_quota', { p_project_key: `invalid-quota-${runId}`, p_units: units }],
    ['reserve_quota_from_pool', { p_units: units }],
    ['reserve_quota_for_channel', { p_channel_id: '00000000-0000-0000-0000-000000000000', p_units: units }],
  );
}
for (const limit of [null, 0, -1]) {
  invalidQuotaCalls.push(['reserve_quota', { p_project_key: `invalid-quota-${runId}`, p_units: 1, p_daily_limit: limit }]);
}
for (const [fn, body] of invalidQuotaCalls) {
  const result = await rpc(fn, body, serviceKey, serviceKey);
  check(result.response.status === 400 && result.data?.code === '22023',
    `invalid quota input not rejected by ${fn}`, { status: result.response.status, code: result.data?.code ?? null });
}
const invalidQuotaLedger = await request(`/rest/v1/youtube_quota?select=project_key&project_key=eq.invalid-quota-${runId}`, {
  token: serviceKey, apikey: serviceKey,
});
check(invalidQuotaLedger.response.ok && Array.isArray(invalidQuotaLedger.data) && invalidQuotaLedger.data.length === 0,
  'invalid quota requests created a ledger row');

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
for (const [ownWs, otherWs, owner, token] of [[wsA,wsB,ownerA,tokenA],[wsB,wsA,ownerB,tokenB]]) {
  const ownMembers = await rpc('list_members', {p_workspace:ownWs}, token);
  check(ownMembers.response.ok && Array.isArray(ownMembers.data) && ownMembers.data.some(m => m.user_id === owner.id && m.role === 'owner'), 'own workspace member listing failed');
  const otherMembers = await rpc('list_members', {p_workspace:otherWs}, token);
  await expectRejected('cross-workspace list_members explicit SQLSTATE 42501', otherMembers);
}

// Positive and negative row-level tests in both independent tenant models.
async function readRows(table, filter, token) {
  const result = await request(`/rest/v1/${table}?${filter}`, { token });
  check(result.response.ok && Array.isArray(result.data), `read ${table} failed`, { status: result.response.status, code: result.data?.code });
  return result.data;
}

async function createBrand(workspaceId, token, name) {
  // Request representation (without relying on a client-side filter).
  const result = await fetch(`${localTarget.origin}/rest/v1/marketing_brands?select=id,workspace_id,name`, {
    method: 'POST', redirect: 'error',
    headers: { apikey: anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify({ workspace_id: workspaceId, name }),
  });
  return { response: result, data: await result.json() };
}

const brandA = await createBrand(wsA, tokenA, 'Local brand A');
const brandB = await createBrand(wsB, tokenB, 'Local brand B');
check(brandA.response.ok && brandA.data?.length === 1 && brandA.data[0].workspace_id === wsA, 'owner A own-brand insert failed');
check(brandB.response.ok && brandB.data?.length === 1 && brandB.data[0].workspace_id === wsB, 'owner B own-brand insert failed');

for (const [own, other, ownWs, otherWs, token, otherToken] of [
  [brandA.data[0], brandB.data[0], wsA, wsB, tokenA, tokenB],
  [brandB.data[0], brandA.data[0], wsB, wsA, tokenB, tokenA],
]) {
  check((await readRows('marketing_brands', `select=id&id=eq.${own.id}`, token)).length === 1, 'own brand not visible');
  check((await readRows('marketing_brands', `select=id&id=eq.${other.id}`, token)).length === 0, 'cross-tenant brand visible');
  await expectRejected('cross-tenant brand insert', await createBrand(otherWs, token, 'Forbidden brand'));
  for (const method of ['PATCH', 'DELETE']) {
    const response = await fetch(`${localTarget.origin}/rest/v1/marketing_brands?id=eq.${other.id}`, {
      method, redirect: 'error',
      headers: { apikey: anonKey, Authorization: `Bearer ${token}`, Prefer: 'return=representation', 'Content-Type': 'application/json' },
      ...(method === 'PATCH' ? { body: JSON.stringify({ name: 'Forbidden edit' }) } : {}),
    });
    const data = await response.json();
    check((response.ok && Array.isArray(data) && data.length === 0) || isExplicitDenial({ response, data }), `cross-tenant ${method} not denied`);
    const unchanged = await readRows('marketing_brands', `select=id,name&id=eq.${other.id}`, otherToken);
    check(unchanged.length === 1 && unchanged[0].name === other.name, `cross-tenant ${method} mutated other brand`);
  }
  check((await readRows('workspaces', `select=id&id=eq.${ownWs}`, token)).length === 1, 'owner workspace not visible');
  check((await readRows('workspaces', `select=id&id=eq.${otherWs}`, token)).length === 0, 'cross-workspace row visible');
}

const uniqueSlug = runId.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 26);
const orgA = await rpc('create_org', { p_name: 'Local org A', p_slug: `qa-a-${uniqueSlug}`, p_starting_credits: 0 }, tokenA);
const orgB = await rpc('create_org', { p_name: 'Local org B', p_slug: `qa-b-${uniqueSlug}`, p_starting_credits: 0 }, tokenB);
function singleComposite(data) {
  const row = Array.isArray(data) && data.length === 1 ? data[0] : data;
  return row && typeof row === 'object' && !Array.isArray(row) ? row : null;
}
const orgRowA = singleComposite(orgA.data);
const orgRowB = singleComposite(orgB.data);
check(orgA.response.ok && orgRowA?.id && orgB.response.ok && orgRowB?.id && orgRowA.id !== orgRowB.id, 'organization bootstrap failed');
for (const [own, other, user, token] of [[orgRowA, orgRowB, ownerA, tokenA], [orgRowB, orgRowA, ownerB, tokenB]]) {
  check((await readRows('organizations', `select=id&id=eq.${own.id}`, token)).length === 1, 'own org not visible');
  check((await readRows('organizations', `select=id&id=eq.${other.id}`, token)).length === 0, 'cross-org row visible');
  const members = await readRows('org_members', `select=user_id,role&org_id=eq.${own.id}`, token);
  check(members.some(m => m.user_id === user.id && m.role === 'owner'), 'organization owner membership was not established');
  check((await readRows('org_members', `select=user_id&org_id=eq.${other.id}`, token)).length === 0, 'cross-org members visible');
  const ownRole = await rpc('is_org_member', { p_org_id: own.id }, token);
  const otherRole = await rpc('is_org_member', { p_org_id: other.id }, token);
  check(ownRole.response.ok && ownRole.data === true && otherRole.response.ok && otherRole.data === false, 'org membership RPC boundary failed');
}

// Actual service-only positive: claim exactly one disposable fixture and verify persisted state.
const fixtureJobId = crypto.randomUUID();
const fixtureKind = `local-security-fixture-${runId}`;
const seededJob = await request('/rest/v1/jobs', {
  method: 'POST', token: serviceKey, apikey: serviceKey,
  body: {id: fixtureJobId, org_id: orgRowA.id, kind: fixtureKind, status: 'queued'},
});
check(seededJob.response.ok, 'service job fixture insert failed', {status: seededJob.response.status,code: seededJob.data?.code});
const fixtureWorker = `local-fixture-worker-${runId}`;
const claimed = await rpc('claim_job', {p_worker_id: fixtureWorker,p_kinds:[fixtureKind]}, serviceKey, serviceKey);
const claimedRow = singleComposite(claimed.data);
check(claimed.response.ok && claimedRow?.id === fixtureJobId && claimedRow.status === 'claimed' && claimedRow.attempts === 1 && claimedRow.claimed_by === fixtureWorker, 'actual worker claim control failed');
const persisted = (await jobSnapshot()).filter(row => row.id === fixtureJobId);
check(persisted.length === 1 && persisted[0].status === 'claimed' && persisted[0].attempts === 1 && persisted[0].claimed_by === fixtureWorker, 'actual worker claim not persisted');
const completed = await rpc('complete_job', {p_job_id:fixtureJobId,p_ok:true},serviceKey,serviceKey);
check(completed.response.ok && singleComposite(completed.data)?.id === fixtureJobId && singleComposite(completed.data)?.status === 'done', 'actual worker completion failed');
check((await jobSnapshot()).some(row => row.id === fixtureJobId && row.status === 'done'), 'worker completion not persisted');

console.log(JSON.stringify({
  gate: 'RELEASE_SECURITY_BOUNDARIES_LOCAL',
  status: 'PASS',
  users: 2,
  workspaces: 2,
  publicRpcDenials: publicDenied.map(([fn]) => fn),
  internalDirectInvocation: 'DENIED',
  anonymousServiceOnlyRpcInvocation: 'DENIED',
  authenticatedServiceOnlyRpcInvocation: 'DENIED',
  serviceOnlyRpcDenialCoverage: serviceOnlyCalls.map(([fn]) => fn),
  serviceClaimJobNoopControl: 'PASS',
  serviceJobClaimAndCompletionControl: 'PASS',
  invalidQuotaInputDenials: invalidQuotaCalls.length,
  invalidQuotaLedgerUnchanged: true,
  youtubeBackendOnlyAccess: {
    anon: 'DENIED',
    authenticated: 'DENIED',
    serviceRoleRead: 'ALLOWED'
  },
  crossWorkspaceAuthorization: 'DENIED',
  workspaceBrandRls: 'BIDIRECTIONAL_READ_INSERT_UPDATE_DELETE_PASS',
  organizationRlsAndOwnerRpc: 'BIDIRECTIONAL_PASS',
  remoteSupabaseTouched: false,
  productionTouched: false
}, null, 2));
