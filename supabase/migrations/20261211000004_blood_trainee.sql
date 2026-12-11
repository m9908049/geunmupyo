-- 신규 병동채혈 교육생: 교육 기간에는 정원 밖 추가 인원(+1)
-- 휴가·야간·오프와 겹치면 대체 없이 빠지고, 휴가 대체·인원 계산(화·수·금 8/7명)에는 들어가지 않음

create table if not exists public.blood_trainee (
  work_date date not null,
  staff_id uuid not null references public.staff(id) on delete cascade,
  primary key (work_date, staff_id)
);
alter table public.blood_trainee enable row level security;
drop policy if exists blood_trainee_read on public.blood_trainee;
create policy blood_trainee_read on public.blood_trainee for select to authenticated using (true);
grant select on public.blood_trainee to authenticated;
grant all on public.blood_trainee to service_role;

create or replace function public.is_trainee(p_staff uuid, p_date date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from blood_trainee where staff_id = p_staff and work_date = p_date);
$$;

create or replace function public.fix_blood_conflicts(s date, e date, p_notify boolean default true)
returns int language plpgsql security definer set search_path = public as $$
declare
  x record; sub uuid; n int := 0; btype text := (select name from shift_types where is_blood order by sort limit 1);
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  nd int; ndl int; cnt int;
begin
  if btype is null or not blood_on() then return 0; end if;
  -- 교육생(정원 밖 추가 인원)은 야간·오프 등과 겹치면 대체 없이 빠짐
  delete from shifts sh using blood_trainee b
   where sh.shift_type = btype and b.work_date = sh.work_date and b.staff_id = sh.staff_id
     and sh.work_date between greatest(s, today_k) and e and blood_busy(sh.staff_id, sh.work_date);
  for x in
    select sh.id, sh.work_date, sh.staff_id from shifts sh
     where sh.shift_type = btype and sh.work_date between greatest(s, today_k) and e
       and blood_busy(sh.staff_id, sh.work_date)
       and not is_trainee(sh.staff_id, sh.work_date)
     order by sh.work_date
  loop
    -- 화·수·금: 원래 인원(8명)에서 1명만 빠지면 대체 없이 7명, 2명부터 다음 순번이 채움
    select coalesce(n.need_full, n.need), n.need_leave into nd, ndl from blood_need n where n.work_date = x.work_date;
    select count(*) into cnt from shifts where work_date = x.work_date and shift_type = btype and not is_trainee(staff_id, work_date);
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

create or replace function public.fix_blood_leaves(s date, e date)
returns int language plpgsql security definer set search_path = public as $$
declare
  x record; sub uuid; n int := 0; btype text := (select name from shift_types where is_blood order by sort limit 1); nd int; ndl int; cnt int;
begin
  -- 교육생은 휴가면 대체 없이 빠짐
  delete from shifts sh using blood_trainee b, leaves l
   where sh.shift_type = btype and b.work_date = sh.work_date and b.staff_id = sh.staff_id
     and l.staff_id = sh.staff_id and l.leave_date = sh.work_date and l.kind not in ('오후반차', '반차(오후)')
     and sh.work_date between s and e;
  for x in
    select sh.id, sh.work_date, sh.staff_id from shifts sh
     where sh.shift_type = btype and sh.work_date between s and e
       and exists (select 1 from blood_base b where b.work_date = sh.work_date)
       and exists (select 1 from leaves l where l.staff_id = sh.staff_id and l.leave_date = sh.work_date and l.kind not in ('오후반차', '반차(오후)'))
       and not is_trainee(sh.staff_id, sh.work_date)
     order by sh.work_date
  loop
    select coalesce(need_full, need), need_leave into nd, ndl from blood_need where work_date = x.work_date;
    select count(*) into cnt from shifts where work_date = x.work_date and shift_type = btype and not is_trainee(staff_id, work_date);
    if ndl is not null and nd is not null and ndl < nd and cnt > ndl then
      delete from shifts where id = x.id;
      update leaves set blood_dropped = true where staff_id = x.staff_id and leave_date = x.work_date;
      n := n + 1;
      continue;
    end if;
    select q.staff_id into sub from blood_queue q join staff st on st.id = q.staff_id
     where q.work_date = x.work_date and st.active
       and not exists (select 1 from leaves l where l.staff_id = q.staff_id and l.leave_date = x.work_date and l.kind not in ('오후반차', '반차(오후)'))
       and not exists (select 1 from shifts s2 where s2.staff_id = q.staff_id and s2.work_date = x.work_date and s2.shift_type = btype)
     order by q.pos limit 1;
    if sub is not null then
      update shifts set staff_id = sub, original_staff_id = x.staff_id, updated_at = now() where id = x.id;
      update leaves set sub_shift_id = x.id, sub_staff_id = sub where staff_id = x.staff_id and leave_date = x.work_date;
      n := n + 1;
    else
      perform notify_admins('병동채혈 대체자 없음', kdate(x.work_date) || ' ' || staff_name(x.staff_id) || ' 휴가 — 대기 순번에 가능한 사람이 없습니다.', './#admin');
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.fix_blood_leaves(date, date) from public, anon, authenticated;

create or replace function public.add_leave(p_date date, p_kind text, p_note text, p_staff uuid default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  who uuid := coalesce(p_staff, auth.uid());
  leaver staff;
  b shifts;
  sub uuid;
  lid bigint;
  other text;
  nd int; ndl int; cnt int;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다'; end if;
  if who <> auth.uid() and not is_admin() then raise exception '본인 휴가만 등록할 수 있습니다'; end if;
  select * into leaver from staff where id = who;
  if not found then raise exception '직원 정보를 찾을 수 없습니다'; end if;
  if exists(select 1 from leaves where staff_id = who and leave_date = p_date) then raise exception '이미 휴가가 등록된 날짜입니다'; end if;

  select string_agg(s.shift_type, ', ') into other
    from shifts s join shift_types t on t.name = s.shift_type
   where s.staff_id = who and s.work_date = p_date and not t.is_blood;
  if other is not null then
    raise exception '%에 % 근무가 있습니다. 근무변경을 먼저 신청하세요', kdate(p_date), other;
  end if;

  insert into leaves(staff_id, leave_date, kind, note) values (who, p_date, coalesce(nullif(trim(p_kind),''),'연차'), nullif(trim(p_note),''))
  returning id into lid;

  -- 오후반차: 오전 병동채혈은 그대로 하므로 대체자 없음
  if blood_on() and coalesce(trim(p_kind), '') not in ('오후반차', '반차(오후)') then
    select s.* into b from shifts s join shift_types t on t.name = s.shift_type
     where s.staff_id = who and s.work_date = p_date and t.is_blood limit 1;
    if found and is_trainee(who, p_date) then
      -- 교육생(정원 밖 추가 인원): 대체 없이 빠짐
      delete from shifts where id = b.id;
      perform write_log('leave_add', jsonb_build_object('id', lid, 'staff', who, 'date', p_date, 'trainee', true));
      return lid;
    end if;
    if found then
      -- 화·수·금처럼 '휴가자 있으면 인원 줄임' 날: 아직 휴가 전 인원(8명)이면 대체 없이 빼서 7명
      select coalesce(n.need_full, n.need), n.need_leave into nd, ndl from blood_need n where n.work_date = p_date;
      select count(*) into cnt from shifts s join shift_types t on t.name = s.shift_type where s.work_date = p_date and t.is_blood and not is_trainee(s.staff_id, s.work_date);
      if ndl is not null and nd is not null and ndl < nd and cnt > ndl then
        delete from shifts where id = b.id;
        update leaves set blood_dropped = true where id = lid;
        perform notify(who, '휴가 등록 완료', kdate(p_date) || ' 휴가가 등록되었습니다. 그날 병동채혈은 대체 없이 ' || (cnt - 1) || '명으로 합니다.', './');
        perform notify_admins('휴가·병동채혈', kdate(p_date) || ' ' || leaver.name || ' 휴가 → 병동채혈 ' || (cnt - 1) || '명 (대체 없음)', './');
        perform write_log('leave_add', jsonb_build_object('id', lid, 'staff', who, 'date', p_date, 'blood_dropped', true));
        return lid;
      end if;
      if exists(select 1 from blood_queue where work_date = p_date) then
        select q.staff_id into sub from blood_queue q join staff st on st.id = q.staff_id
         where q.work_date = p_date and st.active and q.staff_id <> who
           and not exists(select 1 from leaves l where l.staff_id = q.staff_id and l.leave_date = p_date)
           and not exists(select 1 from shifts s2 where s2.staff_id = q.staff_id and s2.work_date = p_date and s2.shift_type = b.shift_type)
         order by q.pos limit 1;
      else
        select st.id into sub from staff st
         where st.active and st.blood_order is not null and st.id <> who
           and not exists(select 1 from leaves l where l.staff_id = st.id and l.leave_date = p_date)
           and not exists(select 1 from shifts s2 where s2.staff_id = st.id and s2.work_date = p_date and s2.shift_type = b.shift_type)
         order by case when st.blood_order > coalesce(leaver.blood_order, 0) then 0 else 1 end, st.blood_order
         limit 1;
      end if;
      if sub is not null then
        update shifts set staff_id = sub, original_staff_id = coalesce(original_staff_id, who), updated_at = now() where id = b.id;
        update leaves set sub_shift_id = b.id, sub_staff_id = sub where id = lid;
        perform notify(sub, '병동채혈 대체 근무', kdate(p_date) || ' ' || leaver.name || '님 대신 병동채혈 근무입니다.', './');
        perform notify(who, '휴가 등록 완료', kdate(p_date) || ' 휴가가 등록되었습니다. 병동채혈은 ' || staff_name(sub) || '님이 대신합니다.', './');
        perform notify_admins('휴가·병동채혈 대체', kdate(p_date) || ' ' || leaver.name || ' 휴가 → 병동채혈 ' || staff_name(sub) || ' 대체', './');
      else
        perform notify_admins('병동채혈 대체자 없음', kdate(p_date) || ' ' || leaver.name || ' 휴가 — 대기 순번에 가능한 사람이 없습니다. 대체자를 지정해 주세요.', './#admin');
      end if;
    end if;
  end if;

  perform write_log('leave_add', jsonb_build_object('id', lid, 'staff', who, 'date', p_date));
  return lid;
end $$;
grant execute on function public.add_leave(date, text, text, uuid) to authenticated;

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
  -- 신규 병동채혈 교육생: 정원 밖 추가 인원 (오늘 이후 날짜는 프로그램 명단대로)
  delete from blood_trainee where work_date between greatest(s, today_k) and e;
  if jsonb_typeof(p->'wardTrainees') = 'object' then
    insert into blood_trainee(work_date, staff_id)
    select t.k::date, st.id from jsonb_each(p->'wardTrainees') t(k, v)
      cross join lateral jsonb_array_elements_text(t.v) g(nm) join staff st on st.name = g.nm
     where t.k::date between greatest(s, today_k) and e
    on conflict do nothing;
    insert into shifts(work_date, shift_type, staff_id)
    select b.work_date, bt.name, b.staff_id
      from blood_trainee b cross join (select name from shift_types where is_blood order by sort limit 1) bt
     where b.work_date between greatest(s, today_k) and e
       and not exists (select 1 from leaves l where l.staff_id = b.staff_id and l.leave_date = b.work_date and l.kind not in ('오후반차', '반차(오후)'))
       and not blood_busy(b.staff_id, b.work_date)
    on conflict (work_date, shift_type, staff_id) do nothing;
  end if;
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
      select staff_id, string_agg(case when k = '+' then (case when is_trainee(staff_id, work_date) then '병동채혈 교육 ' else '병동채혈 추가 ' end) else '병동채혈 빠짐 ' end || kdate(work_date), ', ' order by work_date) msg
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
         and not is_trainee(sh.staff_id, sh.work_date)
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
