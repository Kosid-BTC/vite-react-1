import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
function load(path, env, deps = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const exports = {};
  runInNewContext(outputText, {exports,process:{env},console:{error(){}},require(id){assert.ok(Object.hasOwn(deps,id),id);return deps[id];}});
  return exports;
}
const legacy='https://roprejhnhoaqlctltwfs.supabase.co';
const base={VERCEL_ENV:'preview',NEXT_PUBLIC_SUPABASE_URL:legacy,NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_mock',NEXT_PUBLIC_SUPABASE_SCHEMA:'public'};
let pass=0,total=0;
async function test(name, fn){total++;try{await fn();pass++;console.log('PASS',name)}catch(e){console.log('FAIL',name,e.message)}}
for(const [label,changes] of Object.entries({legacy:{},implicitSchema:{NEXT_PUBLIC_SUPABASE_SCHEMA:undefined},recovery:{NEXT_PUBLIC_SUPABASE_URL:'https://tdcamkqnwyktowedxhhi.supabase.co'},productionTarget:{NEXT_PUBLIC_SUPABASE_URL:'https://bjozpwdtqbpwcxnqguka.supabase.co'},websiteTarget:{NEXT_PUBLIC_SUPABASE_URL:'https://waigsnxhrlwtiotspaim.supabase.co'},missingKey:{NEXT_PUBLIC_SUPABASE_ANON_KEY:undefined},wrongSchema:{NEXT_PUBLIC_SUPABASE_SCHEMA:'marketing_os'},hostSuffix:{NEXT_PUBLIC_SUPABASE_URL:legacy+'.invalid'}, hostedValid:{VERCEL:'1',VERCEL_TARGET_ENV:'preview'}, hostedMissingEnv:{VERCEL_ENV:undefined,VERCEL:'1'}, targetMissingEnv:{VERCEL_ENV:undefined,VERCEL_TARGET_ENV:'preview'}, hostedUnknown:{VERCEL_ENV:'staging',VERCEL:'1'}, hostedDevelopment:{VERCEL_ENV:'development',VERCEL:'1'}, productionMismatch:{VERCEL_ENV:'production',VERCEL_TARGET_ENV:'preview'}, previewMismatch:{VERCEL_TARGET_ENV:'production'}})){
  const env={...base,...changes};let clients=0,cookies=0,auth=0;
  const bindings=load('../src/lib/supabase/preview-binding.ts',env);
  const db={createServerClient(){clients++;return {auth:{async getUser(){auth++;return {data:{user:{id:'mock'}}}}}}}};
  const server=load('../src/lib/supabase/server.ts',env,{'@/lib/supabase/preview-binding':bindings,'@supabase/ssr':db,'next/headers':{async cookies(){cookies++;return {getAll(){return []}}}}});
  await test(label+' server',async()=>{clients=cookies=0;await assert.rejects(server.createSupabaseServerClient(),e=>e.message==='MARKETING_OS_PREVIEW_BINDING_DENIED');assert.equal(clients,0);assert.equal(cookies,0)});
  class Response{constructor(body,init={}){this.status=init.status??200;this.headers=init.headers??{}}static next(){return new Response(null)}static redirect(){return new Response(null,{status:307})}}
  const {middleware}=load('../src/middleware.ts',env,{'@/lib/supabase/preview-binding':bindings,'@supabase/ssr':db,'next/server':{NextResponse:Response}});
  for(const path of ['/login','/auth/confirm','/tenant-a/home?visualQa=mock']) await test(label+' '+path,async()=>{clients=auth=0;const nextUrl=new URL(path,'https://example.invalid');nextUrl.clone=()=>new URL(nextUrl.href);const res=await middleware({nextUrl,cookies:{getAll:()=>[]}});assert.equal(res.status,503);assert.equal(res.headers['Cache-Control'],'no-store');assert.equal(clients,0);assert.equal(auth,0)});
}
console.log(`UNQUALIFIED_PREVIEW_DENIAL=${pass}/${total}`);assert.equal(pass,total);
