-- 관리자가 특수한 경우 병동채혈자를 직접 바꿈 (프로그램 연동 후에도 유지)
create table if not exists public.blood_override (
  work_date date not null,
  out_id uuid not null references public.staff(id) on delete cascade,
  in_id uuid not null references public.staff(id) on delete cascade,
  note text,
  by_id uuid,
  at timestamptz not null default now(),
  primary key (work_date, out_id)
);
alter table public.blood_override enable row level security;
drop policy if exists blood_override_read on public.blood_override;
create policy blood_override_read on public.blood_override for select to authenticated using (true);
grant select on public.blood_override to authenticated;
grant all on public.blood_override to service_role;

-- 저장된 관리자 변경을 근무표에 다시 적용 (게시 뒤 호출)
create or replace function public.apply_blood_overrides(s date, e date)
returns int language plpgsql security definer set search_path = public as $$
declare
  o record; n int := 0; btype text := (select name from shift_types where is_blood order by sort limit 1);
begin
  for o in select * from blood_override where work_date between s and e order by work_date loop
    continue when exists (select 1 from shifts where work_date = o.work_date and shift_type = btype and staff_id = o.in_id);
    update shifts set staff_id = o.in_id, original_staff_id = o.out_id, updated_at = now()
     where work_date = o.work_date and shift_type = btype and staff_id = o.out_id;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke execute on function public.apply_blood_overrides(date, date) from public, anon, authenticated;

-- 관리자 병동채혈자 변경: p_out(지금 채혈자) → p_in(바꿀 사람)
create or replace function public.set_blood_sub(p_date date, p_out uuid, p_in uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  btype text := (select name from shift_types where is_blood order by sort limit 1);
  orig uuid;
begin
  if not is_admin() then raise exception '관리자만 바꿀 수 있습니다'; end if;
  if p_out = p_in then raise exception '같은 사람입니다'; end if;
  if not exists (select 1 from shifts where work_date = p_date and shift_type = btype and staff_id = p_out) then
    raise exception '% 병동채혈자가 아닙니다', staff_name(p_out);
  end if;
  if exists (select 1 from shifts where work_date = p_date and shift_type = btype and staff_id = p_in) then
    raise exception '%님은 이미 그날 병동채혈입니다', staff_name(p_in);
  end if;
  if not exists (select 1 from staff where id = p_in and active) then raise exception '바꿀 직원이 올바르지 않습니다'; end if;

  update shifts set staff_id = p_in, original_staff_id = coalesce(original_staff_id, p_out), updated_at = now()
   where work_date = p_date and shift_type = btype and staff_id = p_out;

  -- 기록: 이미 관리자 변경된 자리를 다시 바꾸면 원래 사람 기준으로 이어서 저장
  select out_id into orig from blood_override where work_date = p_date and in_id = p_out;
  if orig is not null then
    if orig = p_in then
      delete from blood_override where work_date = p_date and out_id = orig;   -- 원래대로 되돌림
    else
      update blood_override set in_id = p_in, note = coalesce(nullif(trim(p_note), ''), note), by_id = auth.uid(), at = now()
       where work_date = p_date and out_id = orig;
    end if;
  else
    insert into blood_override(work_date, out_id, in_id, note, by_id) values (p_date, p_out, p_in, nullif(trim(p_note), ''), auth.uid())
    on conflict (work_date, out_id) do update set in_id = excluded.in_id, note = excluded.note, by_id = excluded.by_id, at = now();
  end if;

  if blood_on() then
    perform notify(p_out, '병동채혈 변경', kdate(p_date) || ' 병동채혈이 ' || staff_name(p_in) || '님으로 바뀌었습니다 (관리자 변경).', './');
    perform notify(p_in, '병동채혈 변경', kdate(p_date) || ' ' || staff_name(p_out) || '님 대신 병동채혈 근무입니다 (관리자 변경).', './');
  end if;
  perform write_log('blood_sub', jsonb_build_object('date', p_date, 'out', p_out, 'in', p_in, 'note', p_note));
end $$;
revoke all on function public.set_blood_sub(date, uuid, uuid, text) from public, anon;
grant execute on function public.set_blood_sub(date, uuid, uuid, text) to authenticated;

-- 게시할 때 관리자 변경 유지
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
  perform apply_blood_overrides(greatest(today_k, (p->'period'->>'start')::date), (p->'period'->>'end')::date);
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
revoke execute on function public.publish_schedule_v2(jsonb) from public, anon;
grant execute on function public.publish_schedule_v2(jsonb) to authenticated, service_role;

do $$ begin
  begin alter publication supabase_realtime add table public.blood_override; exception when others then null; end;
end $$;
