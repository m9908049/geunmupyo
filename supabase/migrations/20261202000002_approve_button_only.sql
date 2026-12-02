-- 1·2차 승인은 버튼만 (서명 저장 안 함, 결재란 자필). 기사장 알림(푸시)이 꺼져 있으면 1차 승인이 최종 승인
create or replace function public.approver2_alert_on()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from staff s join push_subs p on p.staff_id = s.id where s.role = 'approver2' and s.active);
$$;
grant execute on function public.approver2_alert_on() to authenticated;

update public.swap_requests set approve1_sign = null, approve2_sign = null where approve1_sign is not null or approve2_sign is not null;

create or replace function public.decide_swap(p_id bigint, p_approve boolean, p_note text, p_sign text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  role_ text := my_role();
  r swap_requests;
  msg text;
  has1 boolean := exists(select 1 from staff where role = 'approver1' and active);
  has2 boolean := approver2_alert_on();
  stage int;
begin
  select * into r from swap_requests where id = p_id for update;
  if not found then raise exception '요청을 찾을 수 없습니다'; end if;

  if r.status = 'pending_admin' then
    stage := 1;
    if not (role_ = 'approver1' or (not has1 and role_ in ('writer','approver2'))) then
      raise exception '1차 승인은 관리자(부팀장)만 할 수 있습니다';
    end if;
  elsif r.status = 'pending_admin2' then
    stage := 2;
    -- 기사장 알림이 꺼져 있으면 1차 승인자가 최종 승인할 수 있음
    if not (role_ = 'approver2' or (not has2 and (role_ = 'approver1' or (not has1 and role_ = 'writer')))) then
      raise exception '2차 승인은 관리자(기사장)만 할 수 있습니다';
    end if;
  else
    raise exception '승인 대기 상태가 아닙니다';
  end if;

  msg := kdate(r.give_date) || ' ' || r.give_type || coalesce(' / ' || kdate(r.take_date) || ' ' || r.take_type, '');

  if not p_approve then
    update swap_requests set status = 'rejected_admin', decided_at = now(), decided_by = me, admin_note = nullif(trim(p_note),'') where id = p_id;
    perform notify(r.requester_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.' || coalesce(' 사유: ' || nullif(trim(p_note),''), ''), './#swap');
    perform notify(r.target_id, '근무변경 반려', msg || ' 근무변경이 반려되었습니다.', './#swap');
    perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', false, 'stage', stage));
    return 'rejected';
  end if;

  p_sign := null; -- 승인은 버튼만, 결재란은 자필 서명

  if stage = 1 then
    update swap_requests set approve1_by = me, approve1_at = now(), approve1_sign = p_sign, admin_note = coalesce(nullif(trim(p_note),''), admin_note) where id = p_id;
    if has2 then
      update swap_requests set status = 'pending_admin2' where id = p_id;
      perform notify_role('approver2', '근무변경 2차 승인 요청', staff_name(r.requester_id) || ' → ' || staff_name(r.target_id) || ' : ' || msg || ' (1차 승인 ' || staff_name(me) || ')', './#admin');
      perform notify(r.requester_id, '근무변경 1차 승인', msg || ' 1차 승인되었습니다. 2차 승인 대기 중입니다.', './#swap');
      perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', true, 'stage', 1));
      return 'pending_admin2';
    end if;
  else
    update swap_requests set approve2_by = case when role_ = 'approver2' then me end, approve2_at = case when role_ = 'approver2' then now() end, approve2_sign = null, admin_note = coalesce(nullif(trim(p_note),''), admin_note) where id = p_id;
  end if;

  -- 최종 승인 → 근무표 반영
  if not exists(select 1 from shifts where id = r.give_shift_id and staff_id = r.requester_id) then
    raise exception '신청자 근무가 이미 바뀌었습니다. 근무표를 확인하세요';
  end if;
  if r.take_shift_id is not null and not exists(select 1 from shifts where id = r.take_shift_id and staff_id = r.target_id) then
    raise exception '상대방 근무가 이미 바뀌었습니다. 근무표를 확인하세요';
  end if;
  update shifts set staff_id = r.target_id, original_staff_id = coalesce(original_staff_id, r.requester_id), updated_at = now() where id = r.give_shift_id;
  if r.take_shift_id is not null then
    update shifts set staff_id = r.requester_id, original_staff_id = coalesce(original_staff_id, r.target_id), updated_at = now() where id = r.take_shift_id;
  end if;
  update swap_requests set status = 'approved', decided_at = now(), decided_by = me where id = p_id;
  perform notify(r.requester_id, '근무변경 최종 승인', msg || ' 근무변경이 승인되어 근무표에 반영되었습니다.', './');
  perform notify(r.target_id, '근무변경 최종 승인', msg || ' 근무변경이 승인되어 근무표에 반영되었습니다.', './');
  perform notify_role('writer', '근무변경 반영', staff_name(r.requester_id) || ' → ' || staff_name(r.target_id) || ' : ' || msg || ' 최종 승인·반영', './#swap');
  perform write_log('swap_decide', jsonb_build_object('id', p_id, 'approve', true, 'stage', stage, 'final', true));
  return 'approved';
end $$;
grant execute on function public.decide_swap(bigint, boolean, text, text) to authenticated;
