-- 병동채혈 배정 기준(처음 게시된 채혈자). 현재 채혈자와 비교해 휴가·근무변경으로 바뀐 기록을 보여줌
create table if not exists public.blood_base (
  work_date date not null,
  staff_id uuid not null references public.staff(id) on delete cascade,
  primary key (work_date, staff_id)
);
alter table public.blood_base enable row level security;
create policy bb_read on public.blood_base for select to authenticated using (true);
create policy bb_admin on public.blood_base for all to authenticated using (is_admin()) with check (is_admin());
grant select, insert, update, delete on public.blood_base to authenticated;
grant all on public.blood_base to service_role;

-- 지금 들어 있는 병동채혈을 기준으로 저장
insert into public.blood_base(work_date, staff_id)
select s.work_date, s.staff_id from public.shifts s join public.shift_types t on t.name = s.shift_type where t.is_blood
on conflict do nothing;

-- 게시할 때: 새 근무버전이면 기준을 새로 잡고, 기준이 없는 날짜는 지금 채혈자를 기준으로 저장
create or replace function public.update_blood_base(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  s date := (p->'period'->>'start')::date;
  e date := (p->'period'->>'end')::date;
  ver text := coalesce(p->>'versionId', '');
  old_ver text;
begin
  select value into old_ver from app_settings where key = 'blood_base_version';
  if ver <> '' and old_ver is distinct from ver then
    if old_ver is not null then
      delete from blood_base where work_date between s and e;
    end if;
    insert into app_settings(key, value) values ('blood_base_version', ver)
      on conflict (key) do update set value = excluded.value;
  end if;
  insert into blood_base(work_date, staff_id)
  select sh.work_date, sh.staff_id from shifts sh join shift_types t on t.name = sh.shift_type
   where t.is_blood and sh.work_date between s and e
     and not exists (select 1 from blood_base b where b.work_date = sh.work_date)
  on conflict do nothing;
end $$;
revoke execute on function public.update_blood_base(jsonb) from public, anon, authenticated;

-- publish_schedule 끝에서 기준 갱신
create or replace function public.publish_schedule_v2(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  today_k date := (now() at time zone 'Asia/Seoul')::date;
  x record;
begin
  r := publish_schedule(p);
  -- 병동채혈이 바뀐 사람에게 알림 (오늘 이후)
  if coalesce((p->>'notify')::boolean, true) then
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
revoke execute on function public.publish_schedule_v2(jsonb) from public, anon;
grant execute on function public.publish_schedule_v2(jsonb) to authenticated, service_role;

alter publication supabase_realtime add table public.blood_base;
