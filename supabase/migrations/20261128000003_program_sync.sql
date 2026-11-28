-- 근무표 작성 프로그램(관리자용, /admin) ↔ 앱 연동

-- 프로그램 전체 상태(어디서 열어도 같은 작업 이어서)
create table if not exists public.program_state (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff(id) on delete set null
);
alter table public.program_state enable row level security;
create policy ps_admin on public.program_state for all to authenticated using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.program_state to authenticated;
grant all on public.program_state to service_role;

-- 프로그램에서 입력한 휴가 구분용
alter table public.leaves add column if not exists prog_id text;

-- 앱 → 프로그램: 앱에서 승인된 근무변경, 앱 휴가(취소 포함)
create or replace function public.pull_for_program()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ch jsonb; lv jsonb; del jsonb;
begin
  if not is_admin() then raise exception '관리자만 사용할 수 있습니다'; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into ch from (
    select jsonb_build_object('id', 'S' || r.id || 'g', 'status', '등록', 'date', r.give_date, 'duty', r.give_type,
             'exclude', staff_name(r.requester_id), 'include', staff_name(r.target_id),
             'reason', coalesce(r.reason, '근무변경'), 'by', '앱 승인', 'at', r.decided_at) as x
      from swap_requests r where r.status = 'approved' and r.source is null
    union all
    select jsonb_build_object('id', 'S' || r.id || 't', 'status', '등록', 'date', r.take_date, 'duty', r.take_type,
             'exclude', staff_name(r.target_id), 'include', staff_name(r.requester_id),
             'reason', coalesce(r.reason, '근무변경(맞교환)'), 'by', '앱 승인', 'at', r.decided_at)
      from swap_requests r where r.status = 'approved' and r.source is null and r.take_date is not null
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || l.id, 'status', '등록', 'name', staff_name(l.staff_id),
           'start', l.leave_date, 'end', l.leave_date, 'type', l.kind, 'reason', coalesce(l.note, ''), 'at', l.created_at)), '[]'::jsonb)
    into lv from leaves l where l.prog_id is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || (c.detail->>'id'), 'status', '취소')), '[]'::jsonb)
    into del from change_log c where c.action = 'leave_delete' and c.at > now() - interval '400 days';
  return jsonb_build_object('ok', true, 'changes', ch, 'leaves', lv || del);
end $$;

-- 프로그램 → 앱: 근무표 게시 (기간 내 근무·병동채혈 순번·근무변경·휴가를 프로그램 기준으로 맞춤)
-- p: { period:{start,end}, duties:{이름:{날짜:코드}}, wardList:{날짜:[이름…]}, ward:{need:{날짜:n}},
--      changes:[{id,date,duty,exclude,include,reason,srvId,preChange,createdAt}],
--      leaves:[{id,name,start,end,type,reason,srvId}], dismissed:{leaves:[srvId…]}, notify:bool }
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

  -- 2) 병동채혈: 순번 목록 앞에서부터 정원만큼 실제 채혈, 나머지는 대기 순번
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
      if pos <= need then
        insert into _new select d, name, sid from shift_types where is_blood order by sort limit 1;
      end if;
    end loop;
  end loop;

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
revoke execute on function public.pull_for_program() from public, anon;
grant execute on function public.publish_schedule(jsonb), public.pull_for_program() to authenticated, service_role;
