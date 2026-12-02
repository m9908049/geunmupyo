-- 화·수·금: 휴가·야간근무 등으로 1명 빠지면 7명(대체 없음), 2명부터 다음 순번이 채움
-- 변동 기준(원래 채혈자)은 프로그램이 보낸 '휴가·근무변경 전' 명단(wardBase)으로
-- 근무변경으로 새로 채혈자가 된 사람에게 아직 알림이 안 갔으면 게시 때 알림

-- 알림 보낸 채혈 변동 (중복 알림 방지)
create table if not exists public.blood_noted (
  work_date date not null,
  staff_id uuid not null references public.staff(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (work_date, staff_id)
);
alter table public.blood_noted enable row level security;
grant all on public.blood_noted to service_role;

create or replace function public.fix_blood_conflicts(s date, e date, p_notify boolean default true)
returns int language plpgsql security definer set search_path = public as $$
declare
  x record; sub uuid; n int := 0; btype text := (select name from shift_types where is_blood order by sort limit 1);
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  nd int; ndl int; cnt int;
begin
  if btype is null or not blood_on() then return 0; end if;
  for x in
    select sh.id, sh.work_date, sh.staff_id from shifts sh
     where sh.shift_type = btype and sh.work_date between greatest(s, today_k) and e
       and blood_busy(sh.staff_id, sh.work_date)
     order by sh.work_date
  loop
    -- 화·수·금: 원래 인원(8명)에서 1명만 빠지면 대체 없이 7명, 2명부터 다음 순번이 채움
    select coalesce(n.need_full, n.need), n.need_leave into nd, ndl from blood_need n where n.work_date = x.work_date;
    select count(*) into cnt from shifts where work_date = x.work_date and shift_type = btype;
    if ndl is not null and nd is not null and ndl < nd and cnt > ndl then
      delete from shifts where id = x.id;
      insert into blood_noted(work_date, staff_id) values (x.work_date, x.staff_id) on conflict do nothing;
      n := n + 1;
      if p_notify then
        perform notify(x.staff_id, '병동채혈 빠짐', kdate(x.work_date) || ' 근무변경(야간·오프)으로 병동채혈에서 빠집니다. 그날은 대체 없이 ' || (cnt - 1) || '명으로 합니다.', './');
        perform notify_admins('근무변경·병동채혈', kdate(x.work_date) || ' ' || staff_name(x.staff_id) || ' 빠짐 → ' || (cnt - 1) || '명 (대체 없음)', './');
      end if;
      continue;
    end if;
    select q.staff_id into sub from blood_queue q join staff st on st.id = q.staff_id
     where q.work_date = x.work_date and st.active and q.staff_id <> x.staff_id
       and not exists (select 1 from leaves l where l.staff_id = q.staff_id and l.leave_date = x.work_date and l.kind not in ('오후반차', '반차(오후)'))
       and not exists (select 1 from shifts s2 where s2.staff_id = q.staff_id and s2.work_date = x.work_date and s2.shift_type = btype)
       and not blood_busy(q.staff_id, x.work_date)
     order by q.pos limit 1;
    if sub is null then
      select st.id into sub from staff st
       where st.active and st.blood_order is not null and st.id <> x.staff_id
         and not exists (select 1 from leaves l where l.staff_id = st.id and l.leave_date = x.work_date and l.kind not in ('오후반차', '반차(오후)'))
         and not exists (select 1 from shifts s2 where s2.staff_id = st.id and s2.work_date = x.work_date and s2.shift_type = btype)
         and not blood_busy(st.id, x.work_date)
         and not exists (select 1 from blood_queue q where q.work_date = x.work_date)
       order by st.blood_order limit 1;
    end if;
    if sub is not null then
      update shifts set staff_id = sub, original_staff_id = coalesce(original_staff_id, x.staff_id), updated_at = now() where id = x.id;
      insert into blood_noted(work_date, staff_id) values (x.work_date, sub) on conflict do nothing;
      n := n + 1;
      if p_notify then
        perform notify(sub, '병동채혈 대체 근무', kdate(x.work_date) || ' ' || staff_name(x.staff_id) || '님 근무변경(야간·오프)으로 병동채혈 근무입니다.', './');
        perform notify(x.staff_id, '병동채혈 빠짐', kdate(x.work_date) || ' 근무변경(야간·오프)으로 병동채혈에서 빠집니다. 대신 ' || staff_name(sub) || '님이 합니다.', './');
        perform notify_admins('근무변경·병동채혈 대체', kdate(x.work_date) || ' ' || staff_name(x.staff_id) || ' → ' || staff_name(sub) || ' (근무변경)', './');
      end if;
    elsif p_notify then
      perform notify_admins('병동채혈 대체자 없음', kdate(x.work_date) || ' ' || staff_name(x.staff_id) || ' 근무변경 — 대기 순번에 가능한 사람이 없습니다. 대체자를 지정해 주세요.', './#admin');
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.fix_blood_conflicts(date, date, boolean) from public, anon, authenticated;

create or replace function public.update_blood_base(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  s date := (p->'period'->>'start')::date;
  e date := (p->'period'->>'end')::date;
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  dt text; lst jsonb; d date; need int; grp text[]; avail text[]; lv text[];
begin
  if jsonb_typeof(p->'wardBase') = 'object' then
    -- 프로그램이 계산한 원래 채혈자 (생성 근무 + 사전변경, 휴가·근무변경 전)
    for dt, lst in select key, value from jsonb_each(p->'wardBase') loop
      d := dt::date;
      continue when d not between s and e or d < today_k;
      delete from blood_base where work_date = d;
      insert into blood_base(work_date, staff_id)
      select d, st.id from jsonb_array_elements_text(lst) g(nm) join staff st on st.name = g.nm
      on conflict do nothing;
    end loop;
  else
    if p ? 'wardGroup' then
      grp := array(select jsonb_array_elements_text(p->'wardGroup'));
    end if;
    for dt, lst in select key, value from jsonb_each(coalesce(p->'wardList', '{}'::jsonb)) loop
      d := dt::date;
      continue when d not between s and e or d < today_k;
      need := coalesce((p->'ward'->'need'->>dt)::int, 0);
      avail := array(select jsonb_array_elements_text(lst));
      lv := array(select staff_name(l.staff_id) from leaves l where l.leave_date = d);
      delete from blood_base where work_date = d;
      if grp is not null then
        insert into blood_base(work_date, staff_id)
        select d, st.id from (
          select g, o from unnest(grp) with ordinality u(g, o) where g = any(avail) or g = any(lv) order by o limit need
        ) x join staff st on st.name = x.g
        on conflict do nothing;
      else
        insert into blood_base(work_date, staff_id)
        select d, st.id from (select g, o from unnest(avail) with ordinality u(g, o) order by o limit need) x join staff st on st.name = x.g
        on conflict do nothing;
      end if;
    end loop;
  end if;
  insert into blood_base(work_date, staff_id)
  select sh.work_date, sh.staff_id from shifts sh join shift_types t on t.name = sh.shift_type
   where t.is_blood and sh.work_date between s and e
     and not exists (select 1 from blood_base b where b.work_date = sh.work_date)
  on conflict do nothing;
end $$;
revoke execute on function public.update_blood_base(jsonb) from public, anon, authenticated;

create or replace function public.publish_schedule_v2(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  x record;
  s date := (p->'period'->>'start')::date;
  e date := (p->'period'->>'end')::date;
begin
  delete from blood_need where work_date between s and e;
  -- need: 지금(휴가 반영) 인원, need_leave: 휴가자 있을 때 인원, need_full: 휴가자 없을 때 인원
  insert into blood_need(work_date, need, need_leave, need_full)
  select k::date, (v #>> '{}')::int, nullif(p->'ward'->'needLeave'->>k, '')::int, nullif(p->'ward'->'needNoLeave'->>k, '')::int
    from jsonb_each(coalesce(p->'ward'->'need', '{}'::jsonb)) as t(k, v)
   where k::date between s and e;
  -- 공휴일: 근무표 날짜 정보(reg=등록 휴일)와 holidays 목록을 앱 달력용으로 저장
  delete from holidays where day between s and e;
  insert into holidays(day)
  select distinct (jd->>'key')::date from jsonb_array_elements(coalesce(p->'dates', '[]'::jsonb)) jd
   where coalesce((jd->>'reg')::boolean, false) and (jd->>'key')::date between s and e
  on conflict do nothing;
  if jsonb_typeof(p->'holidays') = 'array' then
    insert into holidays(day)
    select distinct (hd #>> '{}')::date from jsonb_array_elements(p->'holidays') hd
     where (hd #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'
    on conflict do nothing;
  end if;
  r := publish_schedule(p);
  if blood_on() then
    perform fix_blood_leaves(s, e);
    perform fix_blood_conflicts(s, e, true);
  end if;
  perform apply_blood_overrides(greatest(today_k, s), e);
  if coalesce((p->>'notify')::boolean, true) and blood_on() then
    for x in
      with nw as (select sh.work_date, sh.staff_id from shifts sh join shift_types t on t.name = sh.shift_type
                   where t.is_blood and sh.work_date between s and e),
           od as (select o.work_date, o.staff_id from _old o join shift_types t on t.name = o.shift_type where t.is_blood),
           diff as ((select staff_id, work_date, '+'::text k from nw except select staff_id, work_date, '+' from od)
                    union all
                    (select staff_id, work_date, '-'::text from od except select staff_id, work_date, '-' from nw))
      select staff_id, string_agg(case when k = '+' then '병동채혈 추가 ' else '병동채혈 빠짐 ' end || kdate(work_date), ', ' order by work_date) msg
        from diff where work_date >= today_k group by staff_id
    loop
      perform notify(x.staff_id, '병동채혈 변경', left(x.msg, 300), './');
    end loop;
    insert into blood_noted(work_date, staff_id)
    select sh.work_date, sh.staff_id from shifts sh join shift_types t on t.name = sh.shift_type
     where t.is_blood and sh.work_date between greatest(s, today_k) and e
       and not exists (select 1 from _old o where o.work_date = sh.work_date and o.staff_id = sh.staff_id and o.shift_type = sh.shift_type)
    on conflict do nothing;
  end if;
  -- 변동 기준(원래 채혈자)은 '휴가자 없을 때' 인원으로 → 휴가로 빠진 사람이 변동에 보임
  if p->'ward' ? 'needNoLeave' then
    perform update_blood_base(jsonb_set(p, '{ward,need}', p->'ward'->'needNoLeave'));
  else
    perform update_blood_base(p);
  end if;
  -- 원래 채혈자가 아닌데 들어온 사람(근무변경·휴가 대체) 중 아직 알림 안 간 사람에게 알림
  if coalesce((p->>'notify')::boolean, true) and blood_on() then
    for x in
      select sh.staff_id, string_agg(kdate(sh.work_date), ', ' order by sh.work_date) ds
        from shifts sh join shift_types t on t.name = sh.shift_type
       where t.is_blood and sh.work_date between greatest(s, today_k) and e
         and exists (select 1 from blood_base b where b.work_date = sh.work_date)
         and not exists (select 1 from blood_base b where b.work_date = sh.work_date and b.staff_id = sh.staff_id)
         and not exists (select 1 from blood_noted n where n.work_date = sh.work_date and n.staff_id = sh.staff_id)
         and not exists (select 1 from leaves l where l.leave_date = sh.work_date and l.sub_staff_id = sh.staff_id)
         and not exists (select 1 from blood_override o where o.work_date = sh.work_date and o.in_id = sh.staff_id)
       group by sh.staff_id
    loop
      perform notify(x.staff_id, '병동채혈 대체 근무', left(x.ds || ' 근무변경으로 병동채혈 근무입니다.', 300), './');
    end loop;
    insert into blood_noted(work_date, staff_id)
    select sh.work_date, sh.staff_id from shifts sh join shift_types t on t.name = sh.shift_type
     where t.is_blood and sh.work_date between greatest(s, today_k) and e
    on conflict do nothing;
  end if;
  return r;
end $$;
revoke execute on function public.publish_schedule_v2(jsonb) from public, anon;
grant execute on function public.publish_schedule_v2(jsonb) to authenticated, service_role;
