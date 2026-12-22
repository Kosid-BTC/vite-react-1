import { callEbook, isQaEnabled } from '../gateway';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  if (!isQaEnabled()) return new Response('Not found', {status:404});
  if (request.headers.get('origin') !== new URL(request.url).origin) return new Response('Forbidden', {status:403});
  try {
    const form = await request.formData();
    const upstream = await callEbook('download', String(form.get('tenant_id') ?? ''));
    if (!upstream.ok || upstream.headers.get('content-type') !== 'application/pdf' || !upstream.body) return new Response('ยังไม่มีสิทธิ์ดาวน์โหลด หรือระบบทดสอบไม่พร้อม', {status: upstream.ok ? 503 : upstream.status,headers:{'cache-control':'no-store','content-type':'text/plain; charset=utf-8'}});
    return new Response(upstream.body,{headers:{'content-type':'application/pdf','content-disposition':'attachment; filename=BTC-BIO-BHM-Practical-Playbook-Kanit-R03-A1-Glossary.pdf','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
  } catch { return new Response('Unavailable', {status:503}); }
}
