-- 게시할 때 공휴일도 함께 저장 (프로그램 버전과 상관없이)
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
  end if;
  -- 변동 기준(원래 채혈자)은 '휴가자 없을 때' 인원으로 → 휴가로 빠진 사람이 변동에 보임
  if p->'ward' ? 'needNoLeave' then
    perform update_blood_base(jsonb_set(p, '{ward,need}', p->'ward'->'needNoLeave'));
  else
    perform update_blood_base(p);
  end if;
  return r;
end $$;
revoke execute on function public.publish_schedule_v2(jsonb) from public, anon;
revoke execute on function public.publish_schedule_v2(jsonb) from public, anon;
grant execute on function public.publish_schedule_v2(jsonb) to authenticated, service_role;
