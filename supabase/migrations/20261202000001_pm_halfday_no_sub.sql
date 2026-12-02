-- 오후반차는 병동채혈 대체 없음 (오전 채혈은 본인이 함). 앱 휴가 종류 이름을 프로그램과 같게 맞춤
update public.leaves set kind = '오후반차' where kind = '반차(오후)';
update public.leaves set kind = '오전반차' where kind = '반차(오전)';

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
    if found then
      -- 화·수·금처럼 '휴가자 있으면 인원 줄임' 날: 아직 휴가 전 인원(8명)이면 대체 없이 빼서 7명
      select coalesce(n.need_full, n.need), n.need_leave into nd, ndl from blood_need n where n.work_date = p_date;
      select count(*) into cnt from shifts s join shift_types t on t.name = s.shift_type where s.work_date = p_date and t.is_blood;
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

create or replace function public.fix_blood_leaves(s date, e date)
returns int language plpgsql security definer set search_path = public as $$
declare
  x record; sub uuid; n int := 0; btype text := (select name from shift_types where is_blood order by sort limit 1); nd int; ndl int; cnt int;
begin
  for x in
    select sh.id, sh.work_date, sh.staff_id from shifts sh
     where sh.shift_type = btype and sh.work_date between s and e
       and exists (select 1 from blood_base b where b.work_date = sh.work_date)
       and exists (select 1 from leaves l where l.staff_id = sh.staff_id and l.leave_date = sh.work_date and l.kind not in ('오후반차', '반차(오후)'))
     order by sh.work_date
  loop
    select coalesce(need_full, need), need_leave into nd, ndl from blood_need where work_date = x.work_date;
    select count(*) into cnt from shifts where work_date = x.work_date and shift_type = btype;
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

-- 이미 등록된 (오늘 이후) 오후반차: 채혈 대체를 되돌리고 정정 알림
do $$
declare
  lv record; btype text := (select name from shift_types where is_blood order by sort limit 1);
  today_k date := (now() at time zone 'Asia/Seoul')::date;
begin
  for lv in select * from leaves where kind in ('오후반차', '반차(오후)') and leave_date >= today_k order by leave_date loop
    if lv.sub_shift_id is not null then
      update shifts set staff_id = lv.staff_id, original_staff_id = null, updated_at = now()
       where id = lv.sub_shift_id and staff_id = lv.sub_staff_id;
      if found then
        update leaves set sub_shift_id = null, sub_staff_id = null where id = lv.id;
        perform notify(lv.sub_staff_id, '병동채혈 대체 취소 (정정)',
          kdate(lv.leave_date) || ' ' || staff_name(lv.staff_id) || '님은 오후반차라 오전 병동채혈을 직접 합니다. 대체 근무가 취소되었습니다.', './');
        perform notify(lv.staff_id, '병동채혈 (정정)',
          kdate(lv.leave_date) || ' 오후반차는 병동채혈 대체가 없습니다. 오전 병동채혈은 본인 근무입니다.', './');
      end if;
    elsif lv.blood_dropped and btype is not null then
      if not exists (select 1 from shifts where work_date = lv.leave_date and shift_type = btype and staff_id = lv.staff_id) then
        insert into shifts(work_date, shift_type, staff_id) values (lv.leave_date, btype, lv.staff_id);
        update leaves set blood_dropped = false where id = lv.id;
        perform notify(lv.staff_id, '병동채혈 (정정)',
          kdate(lv.leave_date) || ' 오후반차는 병동채혈 대체가 없습니다. 오전 병동채혈은 본인 근무입니다.', './');
      end if;
    end if;
  end loop;
end $$;
