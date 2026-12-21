import { notFound, redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { callEbook, isQaEnabled } from './gateway';

async function checkout(form: FormData) {
  'use server';
  const tenant = String(form.get('tenant_id') ?? '');
  let target = '/ebook-qa?result=unavailable';
  try {
    const response = await callEbook('checkout', tenant);
    if (response.ok) {
      const data = await response.json();
      if (data.state === 'paid') target = '/ebook-qa?result=paid';
      else if (data.mode === 'test' && typeof data.url === 'string') {
        const url = new URL(data.url);
        if (url.protocol === 'https:' && url.hostname === 'checkout.stripe.com' && url.pathname.includes('cs_test_')) target = url.href;
      }
    }
  } catch { /* fail closed; no live checkout */ }
  redirect(target);
}
export const dynamic = 'force-dynamic';
export default async function EbookQA({searchParams}: {searchParams: Promise<{checkout?: string; result?: string}>}) {
  if (!isQaEnabled()) notFound();
  const client = await createSupabaseServerClient();
  const {data:{user}} = await client.auth.getUser();
  if (!user || user.is_anonymous) redirect('/login?next=%2Febook-qa');
  const {data: workspaces, error} = await client.from('workspaces').select('id,name').order('name');
  const status = await searchParams;
  return <main className="shell" style={{maxWidth:740,paddingTop:40}}>
    <section className="card stack">
      <p className="eyebrow">SANDBOX • ระบบทดสอบเท่านั้น</p>
      <h1>BIO-STRATEGY × Black Hole Marketing</h1>
      <p>คู่มือภาษาไทย 79 หน้า พร้อมอภิธานศัพท์ 90 รายการ</p>
      <h2>299 บาท (จำลองการชำระเงิน)</h2>
      <p>ห้ามใช้บัตรจริง ใช้บัญชีสมาชิก QA ที่ได้รับอนุญาตเท่านั้น</p>
      {status.checkout === 'success' && <p>กลับจาก Stripe แล้ว ยังต้องตรวจ Webhook ก่อนดาวน์โหลด</p>}
      {status.checkout === 'cancel' && <p>การชำระเงินถูกยกเลิก</p>}
      {status.result === 'paid' && <p>พบสิทธิ์ซื้อแล้ว โปรดใช้ปุ่มดาวน์โหลดของ Workspace ที่ซื้อ</p>}
      {status.result === 'unavailable' && <p>ระบบทดสอบยังไม่พร้อม กรุณาตรวจ configuration</p>}
      {error && <p>ตรวจ Workspace ไม่สำเร็จ</p>}
      {!error && (workspaces ?? []).length === 0 && <p>ไม่พบ Workspace ที่มีสิทธิ์</p>}
      {(workspaces ?? []).map(w => <section key={w.id} className="card stack">
        <h3>{w.name}</h3>
        <form action={checkout}><input type="hidden" name="tenant_id" value={w.id}/><button type="submit">ทดสอบชำระเงิน</button></form>
        <form method="post" action="/ebook-qa/download"><input type="hidden" name="tenant_id" value={w.id}/><button type="submit" className="secondary">ตรวจสิทธิ์และดาวน์โหลด PDF</button></form>
      </section>)}
    </section>
  </main>;
}
