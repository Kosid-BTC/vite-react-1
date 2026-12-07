import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
const ts = createRequire(import.meta.url)(process.env.M01_TYPESCRIPT_MODULE || 'typescript');
const root = new URL('../', import.meta.url);
function load(path, mocks = {}) {
  const r=ts.transpileModule(readFileSync(new URL(path,root),'utf8'),{fileName:path,reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
  assert.equal(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const exports={}; runInNewContext(r.outputText,{exports,require:n=>{if(!Object.hasOwn(mocks,n))throw Error('unexpected import '+n);return mocks[n];}},{timeout:1000}); return exports;
}
const spaces=[{id:'a1',slug:'alpha',name:'Alpha',owner_id:'A'},{id:'a2',slug:'alpha-two',name:'Alpha Two',owner_id:'A'},{id:'b1',slug:'beta',name:'Beta',owner_id:'B'}];
const memberships=[{workspace_id:'a1',user_id:'A'},{workspace_id:'a2',user_id:'A'},{workspace_id:'b1',user_id:'B'}];
function fixture({user='A',authError=false,failTable, members=memberships, workspaces=spaces}={}) {
 const calls=[]; const client={auth:{getUser:async()=>({data:{user:user?{id:user}:null},error:authError?Error('auth error'):null})},from(table){
  const call={table,filters:[]};calls.push(call); let rows=(table==='workspaces'?workspaces:table==='workspace_members'?members:[]).slice();
  const result=(single=false)=>({data:failTable===table?null:single?rows[0]??null:rows,error:failTable===table?Error('query error'):null});
  const chain={select(){return chain},eq(k,v){call.filters.push(['eq',k,v]);rows=rows.filter(r=>r[k]===v);return chain},in(k,v){call.filters.push(['in',k,Array.from(v)]);rows=rows.filter(r=>v.includes(r[k]));return chain},order(){return chain},limit(n){rows=rows.slice(0,n);return chain},single(){assert.ok(rows.length<=1);return Promise.resolve(result(true))},maybeSingle(){assert.ok(rows.length<=1);return Promise.resolve(result(true))},then(a,b){return Promise.resolve(result()).then(a,b)}}; return chain;}};return{client,calls};
}
const jsx=(type,props,key)=>({type,props,key});
async function render(f){const page=load('src/app/page.tsx',{'next/link':'Link','next/navigation':{redirect:p=>{throw Error('REDIRECT:'+p)}},'react/jsx-runtime':{jsx,jsxs:jsx},'@/lib/supabase/server':{createSupabaseServerClient:async()=>f.client},'./login/actions':{signOut(){throw Error('unexpected signout')}}});const links=[];function walk(n){if(Array.isArray(n)){n.forEach(walk);return}if(!n||typeof n!=='object')return;if(n.type==='Link')links.push(n.props.href);walk(n.props?.children)}walk(await page.default());return links;}
const {MarketingRepository}=load('src/server/repositories/marketing.repository.ts');const resolve=(f,slug)=>new MarketingRepository(f.client).getWorkspaceBySlug(slug);const denied=(f,slug)=>assert.rejects(resolve(f,slug),/Workspace access denied/);
test('zero membership: no workspace query',async()=>{const f=fixture({user:'Z'});assert.deepEqual(await render(f),[]);assert.equal(f.calls.length,1)});
test('one membership: explicit click',async()=>assert.deepEqual(await render(fixture({user:'B'})),['/beta/home']));
test('two memberships: no implicit first choice',async()=>assert.deepEqual(await render(fixture()),['/alpha/home','/alpha-two/home']));
test('duplicates deduplicated',async()=>{const f=fixture({members:[...memberships,memberships[0]]});assert.deepEqual(await render(f),['/alpha/home','/alpha-two/home']);assert.deepEqual(f.calls[1].filters[0],['in','id',['a1','a2']])});
test('missing user: no queries',async()=>{const f=fixture({user:null});await assert.rejects(render(f),/REDIRECT:\/login/);assert.equal(f.calls.length,0)});
test('auth error with user: no queries',async()=>{const f=fixture({authError:true});await assert.rejects(render(f),/REDIRECT:\/login/);assert.equal(f.calls.length,0)});
for(const table of ['workspace_members','workspaces'])test('selector query failure '+table,async()=>assert.rejects(render(fixture({failTable:table})),/query error/));
for(const [user,slug,id] of [['A','alpha','a1'],['A','alpha-two','a2'],['B','beta','b1']])test('resolver own '+id,async()=>{const f=fixture({user});assert.equal((await resolve(f,slug)).id,id);assert.deepEqual(f.calls[1].filters,[['eq','workspace_id',id],['eq','user_id',user]])});
for(const [label,opts,slug] of [['A to B',{},'beta'],['B to A',{user:'B'},'alpha'],['empty slug',{},''],['no user',{user:null},'alpha'],['auth error',{authError:true},'alpha'],['unknown slug',{},'missing'],['workspace error',{failTable:'workspaces'},'alpha'],['membership error',{failTable:'workspace_members'},'alpha'],['revoked membership',{members:memberships.filter(m=>m.workspace_id!=='a1')},'alpha'],['no membership',{user:'Z'},'alpha']])test('resolver denies '+label,async()=>denied(fixture(opts),slug));

test('selector omits empty slug',async()=>{const f=fixture({workspaces:[...spaces,{id:'invalid',slug:'',name:'Invalid',owner_id:'A'}],members:[...memberships,{workspace_id:'invalid',user_id:'A'}]});assert.deepEqual(await render(f),['/alpha/home','/alpha-two/home'])});
test('single membership still denies empty explicit slug',async()=>denied(fixture({user:'B'}),''));
