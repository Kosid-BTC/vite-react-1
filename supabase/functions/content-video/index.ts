// content-video — Text→Video แบบ async สำหรับ Content Factory (fal.ai queue API) · verify_jwt = true
// ฝั่ง server เท่านั้น: FAL_KEY อยู่ใน Supabase secrets · จำกัดโควตาต่อผู้ใช้ต่อวัน (ตาราง content_video_jobs)
// ⚠️ ยังไม่ได้ยืนยันกับ fal.ai จริง (ไม่มี key ตอนพัฒนา) — ต้องตั้ง secret + smoke test ก่อนเปิด flag
//    ฝั่ง client เปิดด้วย INTEGRATIONS.videoGenLive (src/config.ts) — ปิดเป็นค่าเริ่มต้น
//
// Deploy:  supabase functions deploy content-video --project-ref waigsnxhrlwtiotspaim
// Secrets: FAL_KEY · (ออปชัน) VIDEO_MODEL (default fal-ai/ltx-video) · VIDEO_DAILY_LIMIT (default 3)
// Migration: 20261126000000_content_video_jobs.sql ต้อง apply ก่อน
//
// หมายเหตุ: กฎ "สร้างได้เฉพาะเนื้อหาที่อนุมัติแล้ว" + guardrail เป็นกฎ workflow ฝั่ง client (เนื้อหาเก็บใน AppData ฝั่งผู้ใช้)
//   server บังคับเฉพาะ: ล็อกอิน · ความยาว prompt · โควตา/วัน/ผู้ใช้ — ผู้ใช้ที่เรียก API ตรงข้าม workflow อนุมัติได้ แต่ไม่เกินโควตา
//
// Body:   { action: "start", prompt: string }
//      |  { action: "poll", jobId: string }   (URL ของ provider เก็บฝั่ง server ผูกกับ user_id)
// Return: start → { ok: true, jobId, remaining }
//         poll  → { ok: true, status: "IN_QUEUE"|"IN_PROGRESS"|"COMPLETED"|"FAILED", videoUrl?: string }
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const FAL_KEY = Deno.env.get("FAL_KEY") ?? "";
const MODEL = Deno.env.get("VIDEO_MODEL") ?? "fal-ai/ltx-video";
// 0 = ปิดการสร้างวิดีโอ (ใช้เป็นสวิตช์ฉุกเฉินได้) · ค่าว่าง/ไม่ใช่ตัวเลข = ค่าเริ่มต้น 3
const LIMIT_RAW = (Deno.env.get("VIDEO_DAILY_LIMIT") ?? "").trim();
const DAILY_LIMIT = LIMIT_RAW !== "" && Number.isFinite(Number(LIMIT_RAW)) ? Math.max(0, Math.floor(Number(LIMIT_RAW))) : 3;
const MAX_PROMPT = 800;
const FAL_QUEUE = "https://queue.fal.run/";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", ...cors } });

/** กัน SSRF: รับเฉพาะ URL ของ fal queue (https) เท่านั้น */
const isFalUrl = (u: unknown): u is string => typeof u === "string" && u.startsWith(FAL_QUEUE) && u.length < 500;

function findVideoUrl(o: unknown): string | null {
  if (!o || typeof o !== "object") return null;
  const rec = o as Record<string, unknown>;
  const v = rec.video as Record<string, unknown> | undefined;
  if (v && typeof v.url === "string" && v.url.startsWith("https://")) return v.url;
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!FAL_KEY) return json({ error: "video_provider_not_configured" }, 503);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: authErr } = await admin.auth.getUser(jwt);
  if (authErr || !userData?.user) return json({ error: "unauthorized" }, 401);
  const userId = userData.user.id;

  let body: { action?: string; prompt?: string; jobId?: string };
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const headers = { "Content-Type": "application/json", Authorization: `Key ${FAL_KEY}` };

  if (body.action === "start") {
    const prompt = String(body.prompt ?? "").trim();
    if (!prompt || prompt.length > MAX_PROMPT) return json({ error: "invalid_prompt" }, 400);

    // จองสิทธิ์ก่อนเรียก provider: insert แถวจอง → นับรวมแถวตัวเอง → เกินโควตา = ลบแถวแล้วปฏิเสธ
    // (ถ้าส่งพร้อมกันหลายคำขอ อาจถูกปฏิเสธเกินจริง แต่ไม่มีทางหลุดเกินโควตา = fail-closed)
    const { data: resv, error: resvErr } = await admin.from("content_video_jobs")
      .insert({ user_id: userId, model: MODEL }).select("id").single();
    if (resvErr || !resv) { console.error("content-video reserve failed"); return json({ error: "quota_unavailable" }, 503); }
    const release = () => admin.from("content_video_jobs").delete().eq("id", resv.id);
    const since = new Date(); since.setUTCHours(0, 0, 0, 0);
    const { count, error: cntErr } = await admin.from("content_video_jobs")
      .select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", since.toISOString());
    if (cntErr || count === null) { await release(); console.error("content-video quota read failed"); return json({ error: "quota_unavailable" }, 503); }
    if (count > DAILY_LIMIT) { await release(); return json({ error: "daily_limit_reached", limit: DAILY_LIMIT }, 429); }

    let r: Response;
    try {
      r = await fetch(`${FAL_QUEUE}${MODEL}`, { method: "POST", headers, body: JSON.stringify({ prompt }), signal: AbortSignal.timeout(20_000) });
    } catch { await release(); return json({ error: "provider_unreachable" }, 502); }
    const j = await r.json().catch(() => ({})) as Record<string, unknown>;
    if (!r.ok || typeof j.request_id !== "string" || !isFalUrl(j.status_url) || !isFalUrl(j.response_url)) {
      await release();
      console.error("content-video submit failed", r.status);
      return json({ error: "provider_error", status: r.status }, 502);
    }
    // งานถูกส่งไป provider แล้ว: แถวจองคงอยู่เป็นการนับโควตา แม้บันทึก URL พลาดก็ไม่คืนโควตา (กันเสียเงินเกิน)
    const { error: updErr } = await admin.from("content_video_jobs")
      .update({ request_id: j.request_id, status_url: j.status_url, response_url: j.response_url }).eq("id", resv.id);
    if (updErr) { console.error("content-video job log failed"); return json({ error: "job_log_failed" }, 502); }
    return json({ ok: true, jobId: j.request_id, remaining: Math.max(0, DAILY_LIMIT - count) });
  }

  if (body.action === "poll") {
    // URL ของ provider ไม่รับจาก client: ค้นจากงานของผู้ใช้คนนี้เท่านั้น (กันดู/ใช้ FAL_KEY กับงานคนอื่น)
    const jobId = String(body.jobId ?? "");
    if (!jobId || jobId.length > 200) return json({ error: "invalid_job" }, 400);
    const { data: job } = await admin.from("content_video_jobs")
      .select("status_url,response_url").eq("user_id", userId).eq("request_id", jobId).maybeSingle();
    if (!job || !isFalUrl(job.status_url) || !isFalUrl(job.response_url)) return json({ error: "job_not_found" }, 404);
    let s: Response;
    try { s = await fetch(job.status_url, { headers, signal: AbortSignal.timeout(15_000) }); } catch { return json({ error: "provider_unreachable" }, 502); }
    const sj = await s.json().catch(() => ({})) as Record<string, unknown>;
    if (!s.ok) return json({ error: "provider_error", status: s.status }, 502);
    const status = String(sj.status ?? "");
    if (status === "IN_QUEUE" || status === "IN_PROGRESS") return json({ ok: true, status });
    // สถานะอื่นที่ไม่ใช่ COMPLETED (FAILED/CANCELED/ไม่รู้จัก) = งานจบแบบไม่สำเร็จ → บอก client ให้หยุดรอ ไม่ใช่รอคิวต่อ
    if (status !== "COMPLETED") return json({ ok: true, status: "FAILED" });
    let rr: Response;
    try { rr = await fetch(job.response_url, { headers, signal: AbortSignal.timeout(20_000) }); } catch { return json({ error: "provider_unreachable" }, 502); }
    const out = await rr.json().catch(() => null);
    const videoUrl = rr.ok ? findVideoUrl(out) : null;
    if (!videoUrl) return json({ ok: true, status: "FAILED" });
    return json({ ok: true, status: "COMPLETED", videoUrl });
  }

  return json({ error: "unknown_action" }, 400);
});
