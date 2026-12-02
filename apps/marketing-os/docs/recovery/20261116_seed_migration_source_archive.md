# Recorded migration source archive (non-executable)

Source: Supabase Production migration history, read-only retrieval on 2026-12-02. This is historical evidence, not a migration or authorization to run it. Do not copy into an active migrations directory or execute until Development identity, verified backup, isolated PostgreSQL 17 restore, rollback parity, owner-attested workspace/brand mapping and security review pass. No synthetic workspace/brand creation. In particular, the historical strategy function can create a brand and updates existing hypotheses; evaluate current alias contract and effective privileges before proposing a correction. These statements are preserved verbatim, not a proposed new release.

## 20261116014116 — seed_ceo_ai_thailand_seller_audience_hypothesis

```sql
do $$
declare
  target_workspace_id uuid;
  target_brand_id uuid;
begin
  select w.id
    into strict target_workspace_id
  from public.workspaces w
  where w.slug = 'ceo-ai-thailand';

  select b.id
    into strict target_brand_id
  from public.marketing_brands b
  where b.workspace_id = target_workspace_id
    and b.name = 'CEO AI Thailand';

  insert into public.marketing_audience_segments (
    workspace_id,
    brand_id,
    code,
    name,
    description,
    evidence_status,
    active
  )
  values (
    target_workspace_id,
    target_brand_id,
    'seller',
    'เจ้าของที่มีของขายแล้ว แต่ลูกค้าหาไม่เจอ',
    'Pain: การถูกค้นพบและเข้าถึงลูกค้า แตกต่างจาก growth ซึ่งเน้นการเติบโตอย่างมีระบบและลดการพึ่งพาเจ้าของ',
    'hypothesis',
    true
  )
  on conflict (brand_id, code) do update
  set
    workspace_id = excluded.workspace_id,
    name = excluded.name,
    description = excluded.description,
    evidence_status = excluded.evidence_status,
    active = excluded.active,
    updated_at = now();
end
$$;
```

## 20261116014321 — harden_and_extend_ceo_ai_marketing_strategy_seed

```sql
create or replace function public.seed_ceo_ai_marketing_strategy(p_workspace uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_brand uuid;
begin
  if not public.can_manage_workspace(p_workspace) then
    raise exception 'forbidden';
  end if;

  select id into v_brand
  from public.marketing_brands
  where workspace_id = p_workspace
    and name = 'CEO AI Thailand'
  limit 1;

  if v_brand is null then
    insert into public.marketing_brands(
      workspace_id, name, website_url, description, positioning, voice
    ) values (
      p_workspace,
      'CEO AI Thailand',
      'https://ceoaithailand.org',
      'AI-assisted business builder and marketing operating system for people starting and growing a business.',
      'ช่วยจากอยากมีธุรกิจ → ทดลองตลาด → ลูกค้าคนแรก → เติบโตอย่างเป็นระบบ',
      '{"language":"th","tone":"direct, practical, evidence-first"}'::jsonb
    ) returning id into v_brand;
  end if;

  insert into public.marketing_audience_segments(
    workspace_id, brand_id, code, name, description, evidence_status, active
  )
  values
    (p_workspace,v_brand,'employee','คนทำงานประจำที่ต้องการเริ่มธุรกิจ','ต้องการรายได้เพิ่มแต่มีเวลาและความเสี่ยงที่จำกัด','hypothesis',true),
    (p_workspace,v_brand,'graduate','นักศึกษาจบใหม่ที่ต้องการเริ่มธุรกิจ','มีไอเดียหรือแรงจูงใจแต่ประสบการณ์และเงินทุนจำกัด','hypothesis',true),
    (p_workspace,v_brand,'newbie','คนที่ต้องการเริ่มทำธุรกิจ','ต้องการเส้นทางจากไอเดียไปสู่การทดลองตลาดและลูกค้าคนแรก','hypothesis',true),
    (p_workspace,v_brand,'seller','เจ้าของที่มีของขายแล้ว แต่ลูกค้าหาไม่เจอ','Pain: การถูกค้นพบและเข้าถึงลูกค้า แตกต่างจาก growth ซึ่งเน้นการเติบโตอย่างมีระบบและลดการพึ่งพาเจ้าของ','hypothesis',true),
    (p_workspace,v_brand,'growth','เจ้าของธุรกิจที่ต้องการเติบโต','กลุ่มรองสำหรับ margin, process, KPI และ scale','hypothesis',true),
    (p_workspace,v_brand,'audit','ISO / Audit intent','Side-door สำหรับ search/trigger ด้านมาตรฐานและ compliance','hypothesis',true)
  on conflict (brand_id, code) do update
    set name = excluded.name,
        description = excluded.description,
        evidence_status = excluded.evidence_status,
        active = excluded.active,
        updated_at = now();

  insert into public.marketing_message_pillars(
    workspace_id, brand_id, code, name, problem, promise, priority
  )
  values
    (p_workspace,v_brand,'start','Start a Business','อยากมีธุรกิจแต่ไม่รู้เริ่มตรงไหน','เปลี่ยนความตั้งใจเป็นแผนทดลองที่ทำได้',100),
    (p_workspace,v_brand,'side-income','Side Income','อยากเพิ่มรายได้แต่ไม่อยากเสี่ยงก้อนใหญ่','เริ่มเล็กและตรวจตลาดก่อนลงทุน',95),
    (p_workspace,v_brand,'validate','Validate Before Invest','ไม่รู้ว่าจะมีใครซื้อหรือไม่','ตรวจลูกค้าและสมมติฐานก่อนขยาย',90),
    (p_workspace,v_brand,'first-customer','First Customer','มีไอเดียแต่ยังไม่มีลูกค้าจริง','ออกแบบข้อเสนอเพื่อหาลูกค้าคนแรก',85),
    (p_workspace,v_brand,'money','Money','ขายได้แต่ไม่เห็นกำไรจริง','เข้าใจราคา ต้นทุน กำไร และจุดคุ้มทุน',75),
    (p_workspace,v_brand,'marketing','Marketing','ทำคอนเทนต์แต่ไม่รู้ว่าอะไรสร้างความสนใจ','วัดจาก evidence และปรับรอบถัดไป',70),
    (p_workspace,v_brand,'systemize','Systemize & Scale','ธุรกิจเริ่มโตแต่พึ่งเจ้าของมากเกินไป','เปลี่ยนงานซ้ำให้เป็น process, KPI และระบบ',60)
  on conflict (brand_id, code) do update
    set name = excluded.name,
        problem = excluded.problem,
        promise = excluded.promise,
        priority = excluded.priority;

  insert into public.marketing_brand_rules(
    workspace_id, brand_id, rule_type, severity, pattern, description
  )
  select p_workspace, v_brand, x.rule_type, x.severity, x.pattern, x.description
  from (values
    ('forbidden_claim','blocking','การันตี','ห้ามใช้คำรับประกันผลโดยไม่มีฐานทางกฎหมายและหลักฐาน'),
    ('forbidden_claim','blocking','อันดับ 1','ห้ามอ้างอันดับหนึ่งโดยไม่มีหลักฐานตรวจสอบได้'),
    ('forbidden_claim','blocking','ดีที่สุด','ห้ามใช้ superlative ที่ไม่มีหลักฐาน'),
    ('testimonial','blocking',null,'ห้ามสร้าง testimonial หรือ case success ที่ไม่มีลูกค้าจริงและหลักฐาน'),
    ('dark_pattern','blocking',null,'ห้าม fake urgency และ fake scarcity'),
    ('message','warning',null,'สำหรับ general traffic ห้ามใช้ ISO/Audit เป็นสารนำ'),
    ('evidence','blocking',null,'ห้ามใช้สถิติที่ไม่มี source/date/sample/methodology ที่ตรวจสอบได้')
  ) as x(rule_type,severity,pattern,description)
  where not exists (
    select 1
    from public.marketing_brand_rules r
    where r.workspace_id = p_workspace
      and r.brand_id = v_brand
      and r.description = x.description
  );

  return v_brand;
end;
$function$;
```
