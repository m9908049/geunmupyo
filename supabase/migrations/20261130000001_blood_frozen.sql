-- 발표된 병동채혈은 조편성(순번)이 바뀌어도 그대로 두고, 대기 순번만 새 조편성 순서로 갱신

create or replace function public.publish_schedule(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s date := (p->'period'->>'start')::date;
  e date := (p->'period'->>'end')::date;
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  nm text; dmap jsonb; dt text; code text; c text; sid uuid;
  unknown text[] := '{}'; missing text[] := '{}';
  n_shift int := 0; n_queue int := 0; n_change int := 0; n_leave int := 0; n_notify int := 0;
  x jsonb; lst jsonb; need int; pos int; d date; ex uuid; inc uuid; shid bigint; ts timestamptz; lid text;
  r record;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  if s is null or e is null or e < s then raise exception '게시 기간이 올바르지 않습니다'; end if;

  drop table if exists _old; drop table if exists _new;
  create temp table _old on commit drop as
    select work_date, shift_type, staff_id from shifts where work_date between s and e;
  create temp table _new (work_date date, shift_type text, staff_id uuid) on commit drop;

  -- 1) 근무 (새 근무표를 _new에 모은 뒤, 바뀐 것만 지우고 넣음 → 진행 중인 근무변경 신청이 깨지지 않음)
  for nm, dmap in select key, value from jsonb_each(coalesce(p->'duties', '{}'::jsonb)) loop
    select id into sid from staff where name = nm;
    if sid is null then missing := array_append(missing, nm); continue; end if;
    for dt, code in select key, value #>> '{}' from jsonb_each(dmap) loop
      continue when code is null or code = '' or dt::date not between s and e;
      foreach c in array regexp_split_to_array(code, '\s*[/,]\s*') loop
        continue when c = '' or c = 'D';
        if not exists(select 1 from shift_types where name = c) then
          if not c = any(unknown) then unknown := array_append(unknown, c); end if;
          continue;
        end if;
        insert into _new values (dt::date, c, sid);
        n_shift := n_shift + 1;
      end loop;
    end loop;
  end loop;

  -- 2) 병동채혈
  --    대기 순번(blood_queue)은 항상 프로그램의 현재 조편성 순서로 갱신
  --    실제 채혈자는: 이미 발표된 날짜(blood_base 있음) → 발표된 채혈자 + 승인된 근무변경만 반영(조편성이 바뀌어도 그대로)
  --                  아직 발표 전 날짜 → 순번 앞에서부터 정원만큼
  delete from blood_queue where work_date between s and e;
  for dt, lst in select key, value from jsonb_each(coalesce(p->'wardList', '{}'::jsonb)) loop
    d := dt::date;
    continue when d not between s and e;
    need := coalesce((p->'ward'->'need'->>dt)::int, 0);
    pos := 0;
    for nm in select jsonb_array_elements_text(lst) loop
      select id into sid from staff where name = nm;
      continue when sid is null;
      pos := pos + 1;
      insert into blood_queue(work_date, pos, staff_id) values (d, pos, sid) on conflict do nothing;
      n_queue := n_queue + 1;
      if pos <= need and not exists (select 1 from blood_base b where b.work_date = d) then
        insert into _new select d, name, sid from shift_types where is_blood order by sort limit 1;
      end if;
    end loop;
  end loop;
  -- 발표된 날짜: 발표 기준 + 승인된 병동채혈 근무변경
  insert into _new
  select fz.work_date, (select name from shift_types where is_blood order by sort limit 1), fz.staff_id
    from (
      select b.work_date,
             coalesce((select r2.target_id from swap_requests r2 join shift_types t2 on t2.name = r2.give_type
                        where t2.is_blood and r2.status = 'approved' and r2.give_date = b.work_date and r2.requester_id = b.staff_id
                        order by r2.decided_at desc limit 1), b.staff_id) as staff_id
        from blood_base b where b.work_date between s and e
    ) fz;

  delete from shifts sh where sh.work_date between s and e
    and not exists (select 1 from _new n where n.work_date = sh.work_date and n.shift_type = sh.shift_type and n.staff_id = sh.staff_id);
  insert into shifts(work_date, shift_type, staff_id)
    select distinct work_date, shift_type, staff_id from _new
  on conflict (work_date, shift_type, staff_id) do nothing;
  update shifts set original_staff_id = null where work_date between s and e and original_staff_id is not null;

  -- 3) 근무변경(사전변경 제외, 앱에서 온 것 제외) → 근무변경 목록(승인 이력)
  delete from swap_requests where source in ('근무표 작성 프로그램', '기존 근무표 프로그램')
    and legacy_id not in (select x2->>'id' from jsonb_array_elements(coalesce(p->'changes','[]'::jsonb)) x2
                           where coalesce((x2->>'preChange')::boolean, false) = false);
  for x in select * from jsonb_array_elements(coalesce(p->'changes', '[]'::jsonb)) loop
    continue when coalesce((x->>'preChange')::boolean, false) or coalesce(x->>'srvId', '') <> '';
    select id into ex from staff where name = x->>'exclude';
    select id into inc from staff where name = x->>'include';
    continue when ex is null or inc is null;
    select id into shid from shifts where work_date = (x->>'date')::date and shift_type = x->>'duty' and staff_id = inc limit 1;
    if shid is not null then update shifts set original_staff_id = ex where id = shid; end if;
    ts := coalesce(nullif(x->>'createdAt', '')::date::timestamptz, now());
    insert into swap_requests(requester_id, target_id, give_shift_id, give_date, give_type, reason, status,
                              created_at, target_signed_at, decided_at, decided_by, source, legacy_id)
    values (ex, inc, shid, (x->>'date')::date, x->>'duty', nullif(x->>'reason', ''), 'approved',
            ts, ts, ts, auth.uid(), '근무표 작성 프로그램', x->>'id')
    on conflict (legacy_id) do update set requester_id = excluded.requester_id, target_id = excluded.target_id,
      give_shift_id = excluded.give_shift_id, give_date = excluded.give_date, give_type = excluded.give_type,
      reason = excluded.reason, source = excluded.source;
    n_change := n_change + 1;
  end loop;
  -- 앱 승인 건도 원래 근무자 표시 유지
  update shifts sh set original_staff_id = r2.requester_id
    from swap_requests r2
   where r2.status = 'approved' and r2.source is null and sh.work_date = r2.give_date and sh.shift_type = r2.give_type
     and sh.staff_id = r2.target_id and sh.work_date between s and e;
  update shifts sh set original_staff_id = r2.target_id
    from swap_requests r2
   where r2.status = 'approved' and r2.source is null and r2.take_date is not null and sh.work_date = r2.take_date
     and sh.shift_type = r2.take_type and sh.staff_id = r2.requester_id and sh.work_date between s and e;

  -- 4) 휴가: 프로그램에서 입력한 휴가 반영, 프로그램에서 지운 앱 휴가 삭제
  delete from leaves where id in (
    select substr(v, 2)::bigint from jsonb_array_elements_text(coalesce(p->'dismissed'->'leaves', '[]'::jsonb)) v where v like 'L%');
  delete from leaves where prog_id is not null and leave_date between s and e;
  for x in select * from jsonb_array_elements(coalesce(p->'leaves', '[]'::jsonb)) loop
    continue when coalesce(x->>'srvId', '') <> '';
    select id into sid from staff where name = x->>'name';
    continue when sid is null;
    for d in select generate_series((x->>'start')::date, coalesce(nullif(x->>'end','')::date, (x->>'start')::date), interval '1 day')::date loop
      continue when d not between s and e;
      insert into leaves(staff_id, leave_date, kind, note, prog_id)
      values (sid, d, coalesce(nullif(x->>'type', ''), '연차'), nullif(x->>'reason', ''), x->>'id')
      on conflict (staff_id, leave_date) do nothing;
      n_leave := n_leave + 1;
    end loop;
  end loop;

  -- 5) 바뀐 근무 알림 (오늘 이후, 병동채혈 제외)
  if coalesce((p->>'notify')::boolean, true) then
    for r in
      with nw as (select work_date, shift_type, staff_id from shifts where work_date between s and e),
      diff as (
        (select staff_id, work_date, shift_type, '+'::text as k from nw except select staff_id, work_date, shift_type, '+' from _old)
        union all
        (select staff_id, work_date, shift_type, '-'::text from _old except select staff_id, work_date, shift_type, '-' from nw)
      )
      select df.staff_id,
             string_agg(case when df.k = '+' then '추가 ' else '삭제 ' end || kdate(df.work_date) || ' ' || df.shift_type, ', ' order by df.work_date) as msg
        from diff df join shift_types t on t.name = df.shift_type
       where df.work_date >= today_k and not t.is_blood
       group by df.staff_id
    loop
      perform notify(r.staff_id, '근무표 변경', left(r.msg, 300), './');
      n_notify := n_notify + 1;
    end loop;
  end if;

  perform write_log('publish', jsonb_build_object('start', s, 'end', e, 'shifts', n_shift, 'queue', n_queue));
  return jsonb_build_object('ok', true, 'shifts', n_shift, 'queue', n_queue, 'changes', n_change, 'leaves', n_leave,
                            'notified', n_notify, 'unknown', to_jsonb(unknown), 'missing', to_jsonb(missing));
end $$;

revoke execute on function public.publish_schedule(jsonb) from public, anon;
grant execute on function public.publish_schedule(jsonb) to authenticated, service_role;

-- 발표된 날짜에서 휴가자가 채혈에 남아 있으면 새 대기 순번의 다음 사람으로 대체
create or replace function public.fix_blood_leaves(s date, e date)
returns int language plpgsql security definer set search_path = public as $$
declare
  x record; sub uuid; n int := 0; btype text := (select name from shift_types where is_blood order by sort limit 1);
begin
  for x in
    select sh.id, sh.work_date, sh.staff_id from shifts sh
     where sh.shift_type = btype and sh.work_date between s and e
       and exists (select 1 from blood_base b where b.work_date = sh.work_date)
       and exists (select 1 from leaves l where l.staff_id = sh.staff_id and l.leave_date = sh.work_date)
     order by sh.work_date
  loop
    select q.staff_id into sub from blood_queue q join staff st on st.id = q.staff_id
     where q.work_date = x.work_date and st.active
       and not exists (select 1 from leaves l where l.staff_id = q.staff_id and l.leave_date = x.work_date)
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

create or replace function public.publish_schedule_v2(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  x record;
begin
  r := publish_schedule(p);
  if blood_on() then
    perform fix_blood_leaves((p->'period'->>'start')::date, (p->'period'->>'end')::date);
  end if;
  if coalesce((p->>'notify')::boolean, true) and blood_on() then
    for x in
      with nw as (select sh.work_date, sh.staff_id from shifts sh join shift_types t on t.name = sh.shift_type
                   where t.is_blood and sh.work_date between (p->'period'->>'start')::date and (p->'period'->>'end')::date),
           od as (select o.work_date, o.staff_id from _old o join shift_types t on t.name = o.shift_type where t.is_blood),
           diff as ((select staff_id, work_date, '+'::text k from nw except select staff_id, work_date, '+' from od)
                    union all
                    (select staff_id, work_date, '-'::text from od except select staff_id, work_date, '-' from nw))
      select staff_id, string_agg(case when k = '+' then '병동채혈 추가 ' else '병동채혈 빠짐 ' end || kdate(work_date), ', ' order by work_date) msg
        from diff where work_date >= today_k group by staff_id
    loop
      perform notify(x.staff_id, '병동채혈 변경', left(x.msg, 300), './');
    end loop;
  end if;
  perform update_blood_base(p);
  return r;
end $$;
