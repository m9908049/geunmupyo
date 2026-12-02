-- 근무변경(야간 등)으로 병동채혈자가 그날·다음날(야간 오프) 채혈을 못 하게 되면
-- 순번상 다음 대기자로 자동 대체 + 대체자·빠지는 사람·관리자 알림
create or replace function public.blood_busy(p_staff uuid, p_date date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from shifts s join shift_types t on t.name = s.shift_type
                  where s.staff_id = p_staff and s.work_date = p_date and not t.is_blood)
      or exists (select 1 from shifts s join shift_types t on t.name = s.shift_type
                  where s.staff_id = p_staff and s.work_date = p_date - 1 and not t.is_blood
                    and t.start_time >= time '15:00');
$$;

create or replace function public.fix_blood_conflicts(s date, e date, p_notify boolean default true)
returns int language plpgsql security definer set search_path = public as $$
declare
  x record; sub uuid; n int := 0; btype text := (select name from shift_types where is_blood order by sort limit 1);
  today_k date := (now() at time zone 'Asia/Seoul')::date;
begin
  if btype is null or not blood_on() then return 0; end if;
  for x in
    select sh.id, sh.work_date, sh.staff_id from shifts sh
     where sh.shift_type = btype and sh.work_date between greatest(s, today_k) and e
       and blood_busy(sh.staff_id, sh.work_date)
     order by sh.work_date
  loop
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
revoke execute on function public.blood_busy(uuid, date) from public, anon;

-- 근무변경 승인·취소로 야간 등 근무자가 바뀌면 그날·다음날 병동채혈 자동 정리
create or replace function public.trg_shift_blood_conflict()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.staff_id is distinct from old.staff_id
     and exists (select 1 from shift_types t where t.name = new.shift_type and not t.is_blood) then
    perform fix_blood_conflicts(new.work_date, new.work_date + 1, true);
  end if;
  return null;
end $$;
drop trigger if exists shift_blood_conflict on public.shifts;
create trigger shift_blood_conflict after update of staff_id on public.shifts
  for each row execute function public.trg_shift_blood_conflict();

-- 지금 이미 겹쳐 있는 것(예: 근무변경으로 야간이 된 사람의 다음날 채혈)도 바로 정리
select public.fix_blood_conflicts((now() at time zone 'Asia/Seoul')::date, (now() at time zone 'Asia/Seoul')::date + 120, true);
