-- J 코드, 병동채혈 날짜별 순번(대기자), 첫 로그인 PIN 변경

insert into public.shift_types(name, description, start_time, hours, color, sort, is_blood)
values ('J', '월요일 휴일 추가 1명 (파트타임 일요일근무자)', '08:30', 11, '#854F0B', 43, false)
on conflict (name) do nothing;

alter table public.staff add column if not exists must_change_pin boolean not null default false;

-- 날짜별 병동채혈 순번: 앞에서부터 정원(월·목 10, 화·수·금 8)이 실제 채혈, 나머지는 대기 순번
create table if not exists public.blood_queue (
  work_date date not null,
  pos int not null,
  staff_id uuid not null references public.staff(id) on delete cascade,
  primary key (work_date, pos),
  unique (work_date, staff_id)
);
alter table public.blood_queue enable row level security;
create policy bq_read on public.blood_queue for select to authenticated using (true);
create policy bq_admin on public.blood_queue for all to authenticated using (is_admin()) with check (is_admin());

insert into public.app_settings(key, value) values ('blood_cap', '{"1":10,"2":8,"3":8,"4":10,"5":8}')
on conflict (key) do nothing;

create or replace function public.pin_changed()
returns void language sql security definer set search_path = public as $$
  update staff set must_change_pin = false where id = auth.uid();
$$;

-- 휴가 등록: 병동채혈 근무일이면 그날 순번 목록에서 다음 대기자가 대신 (순번 목록이 없으면 직원 채혈 순번 사용)
create or replace function public.add_leave(p_date date, p_kind text, p_note text, p_staff uuid default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  who uuid := coalesce(p_staff, auth.uid());
  leaver staff;
  b shifts;
  sub uuid;
  lid bigint;
  other text;
  mypos int;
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

  select s.* into b from shifts s join shift_types t on t.name = s.shift_type
   where s.staff_id = who and s.work_date = p_date and t.is_blood limit 1;

  if found then
    if exists(select 1 from blood_queue where work_date = p_date) then
      select pos into mypos from blood_queue where work_date = p_date and staff_id = who;
      select q.staff_id into sub from blood_queue q join staff st on st.id = q.staff_id
       where q.work_date = p_date and st.active and q.staff_id <> who
         and not exists(select 1 from leaves l where l.staff_id = q.staff_id and l.leave_date = p_date)
         and not exists(select 1 from shifts s2 where s2.staff_id = q.staff_id and s2.work_date = p_date and s2.shift_type = b.shift_type)
       order by q.pos
       limit 1;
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

  perform write_log('leave_add', jsonb_build_object('id', lid, 'staff', who, 'date', p_date));
  return lid;
end $$;

alter publication supabase_realtime add table public.blood_queue;
