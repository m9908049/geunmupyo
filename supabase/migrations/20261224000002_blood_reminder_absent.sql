-- 오후 5시 '내일 병동채혈' 알림: 화·수·금처럼 1명 빠지면 7명으로 하는 날에는 누가 왜 빠졌는지 함께 알림
create or replace function public.blood_absent_note(d date)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  nfull int; nleave int; cnt int; who text;
begin
  select coalesce(n.need_full, n.need), n.need_leave into nfull, nleave from blood_need n where n.work_date = d;
  if nfull is null or nleave is null or nleave >= nfull then return null; end if;
  select count(*) into cnt from shifts s join shift_types t on t.name = s.shift_type
   where s.work_date = d and t.is_blood and not is_trainee(s.staff_id, s.work_date);
  if cnt >= nfull then return null; end if;
  -- 원래 채혈 명단(기준)에 있었는데 내일 병동채혈이 없는 사람 + 사유
  select string_agg(st.name || '님(' ||
           coalesce((select case when l.kind in ('오전반차','반차(오전)') then '오전반차' else '휴가' end from leaves l where l.staff_id = b.staff_id and l.leave_date = d limit 1),
                    (select string_agg(s2.shift_type, ',') from shifts s2 join shift_types t2 on t2.name = s2.shift_type
                      where s2.staff_id = b.staff_id and s2.work_date in (d, d - 1) and not t2.is_blood and s2.shift_type in ('N1','N2')),
                    '빠짐') || ')', ', ' order by st.blood_order nulls last, st.name)
    into who
    from blood_base b join staff st on st.id = b.staff_id
   where b.work_date = d
     and not exists (select 1 from shifts s join shift_types t on t.name = s.shift_type
                      where s.work_date = d and s.staff_id = b.staff_id and t.is_blood);
  return '※ ' || coalesce(who || ' 빠져서 ', '1명 빠져서 ') || '대체 없이 ' || cnt || '명이 진행합니다.';
end $$;
revoke execute on function public.blood_absent_note(date) from public, anon, authenticated;

create or replace function public.queue_reminders(p_kind text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'Asia/Seoul')::date + 1;
  n int;
  note text;
begin
  if p_kind = 'blood' and not blood_on() then return 0; end if;
  if p_kind = 'blood' then note := blood_absent_note(d); end if;
  insert into outbox(staff_id, title, body, url)
  select s.staff_id,
         case when p_kind = 'blood' then '내일 병동채혈' else '내일 근무 알림' end,
         kdate(d) || ' ' || string_agg(s.shift_type || coalesce(' ' || to_char(shift_start(s.shift_type, d),'HH24:MI'), ''), ', ' order by t.sort) || ' 근무가 있습니다.'
           || case when p_kind = 'blood' and note is not null then ' ' || note else '' end,
         './'
    from shifts s join shift_types t on t.name = s.shift_type
   where s.work_date = d and (case when p_kind = 'blood' then t.is_blood else not t.is_blood end)
   group by s.staff_id;
  get diagnostics n = row_count;
  return n;
end $$;
