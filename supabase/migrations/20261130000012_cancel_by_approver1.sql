-- 근무변경 취소 승인은 부팀장(1차 승인자)만. 부팀장이 없을 때만 근무표작성자
create or replace function public.can_decide_cancel() returns boolean
language sql stable security definer set search_path = public as $$
  select my_role() = 'approver1'
      or (my_role() = 'writer' and not exists (select 1 from staff where role = 'approver1' and active));
$$;
grant execute on function public.can_decide_cancel() to authenticated;

create or replace function public.decide_cancel_swap(p_id bigint, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r swap_requests; msg text;
begin
  if not can_decide_cancel() then raise exception '근무변경 취소 승인은 관리자(부팀장)만 할 수 있습니다'; end if;
  select * into r from swap_requests where id = p_id for update;
  if not found or r.cancel_req_at is null or r.status <> 'approved' then raise exception '처리할 취소 요청이 없습니다'; end if;
  msg := kdate(r.give_date) || ' ' || r.give_type || coalesce(' / ' || kdate(r.take_date) || ' ' || r.take_type, '');
  if p_ok then
    perform cancel_swap(p_id);
  else
    update swap_requests set cancel_req_by = null, cancel_req_at = null, cancel_req_reason = null where id = p_id;
    perform notify(r.cancel_req_by, '근무변경 취소 반려', msg || ' 취소 요청이 반려되었습니다. 근무변경은 그대로 유지됩니다.'
      || coalesce(' 사유: ' || nullif(trim(p_note), ''), ''), './#swap');
    perform write_log('swap_cancel_reject', jsonb_build_object('id', p_id, 'note', p_note));
  end if;
end $$;

-- 관리자 직접 취소(승인된 건)도 부팀장만
create or replace function public.cancel_swap(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  r swap_requests;
  msg text;
begin
  select * into r from swap_requests where id = p_id for update;
  if not found or (r.requester_id <> auth.uid() and not is_admin()) then raise exception '취소할 수 없는 요청입니다'; end if;

  if r.status in ('pending_target','pending_admin','pending_admin2') then
    update swap_requests set status = 'canceled', decided_at = now() where id = p_id;
    perform notify(r.target_id, '근무변경 신청 취소',
      staff_name(r.requester_id) || '님의 ' || kdate(r.give_date) || ' ' || r.give_type || ' 근무변경 신청이 취소되었습니다.', './#swap');
    perform write_log('swap_cancel', jsonb_build_object('id', p_id));
    return;
  end if;

  if r.status <> 'approved' then raise exception '이미 처리된 요청입니다'; end if;
  if not can_decide_cancel() then raise exception '승인된 근무변경 취소는 관리자(부팀장)만 할 수 있습니다'; end if;
  if r.source is not null then
    raise exception '근무표 작성 프로그램에서 넣은 근무변경입니다. 프로그램 [06 근무 변경]에서 삭제하세요';
  end if;

  if r.give_shift_id is not null and not exists(select 1 from shifts where id = r.give_shift_id and staff_id = r.target_id) then
    raise exception '%의 근무가 그 뒤 다시 바뀌었습니다. 근무표를 확인하세요', kdate(r.give_date);
  end if;
  if r.take_shift_id is not null and not exists(select 1 from shifts where id = r.take_shift_id and staff_id = r.requester_id) then
    raise exception '%의 근무가 그 뒤 다시 바뀌었습니다. 근무표를 확인하세요', kdate(r.take_date);
  end if;
  if r.give_shift_id is not null then
    update shifts set staff_id = r.requester_id,
      original_staff_id = case when original_staff_id = r.requester_id then null else original_staff_id end, updated_at = now()
     where id = r.give_shift_id;
  end if;
  if r.take_shift_id is not null then
    update shifts set staff_id = r.target_id,
      original_staff_id = case when original_staff_id = r.target_id then null else original_staff_id end, updated_at = now()
     where id = r.take_shift_id;
  end if;

  update swap_requests set status = 'canceled', decided_at = now(), decided_by = auth.uid() where id = p_id;
  msg := kdate(r.give_date) || ' ' || r.give_type || coalesce(' / ' || kdate(r.take_date) || ' ' || r.take_type, '');
  perform notify(r.requester_id, '근무변경 취소', msg || ' 근무변경이 취소되어 원래 근무로 되돌렸습니다.', './');
  perform notify(r.target_id, '근무변경 취소', msg || ' 근무변경이 취소되어 원래 근무로 되돌렸습니다.', './');
  perform notify_role('writer', '근무변경 취소', staff_name(r.requester_id) || ' ↔ ' || staff_name(r.target_id) || ' : ' || msg || ' 승인 취소 (' || staff_name(auth.uid()) || ')', './#swap');
  perform write_log('swap_cancel_approved', jsonb_build_object('id', p_id));
end $$;
grant execute on function public.cancel_swap(bigint) to authenticated;
