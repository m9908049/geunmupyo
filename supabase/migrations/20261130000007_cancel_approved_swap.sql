-- 승인·반영된 근무변경도 관리자가 취소 (근무표를 원래대로 되돌림)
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
  if not is_admin() then raise exception '승인된 근무변경은 관리자만 취소할 수 있습니다'; end if;
  if r.source is not null then
    raise exception '근무표 작성 프로그램에서 넣은 근무변경입니다. 프로그램 [06 근무 변경]에서 삭제하세요';
  end if;

  -- 근무표 되돌리기 (그 뒤 다른 변경이 있었으면 막음)
  if r.give_shift_id is not null then
    if not exists(select 1 from shifts where id = r.give_shift_id and staff_id = r.target_id) then
      raise exception '%의 근무가 그 뒤 다시 바뀌었습니다. 근무표를 확인하세요', kdate(r.give_date);
    end if;
  end if;
  if r.take_shift_id is not null then
    if not exists(select 1 from shifts where id = r.take_shift_id and staff_id = r.requester_id) then
      raise exception '%의 근무가 그 뒤 다시 바뀌었습니다. 근무표를 확인하세요', kdate(r.take_date);
    end if;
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

-- 프로그램 가져오기: 취소된 앱 근무변경은 '취소'로 보내 프로그램 [06 근무 변경]에서도 빠지게
create or replace function public.pull_for_program()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  ch jsonb; lv jsonb; del jsonb; cx jsonb;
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
             'reason', coalesce(r.reason, '근무변경'), 'by', '앱 승인', 'at', r.decided_at)
      from swap_requests r where r.status = 'approved' and r.source is null and r.take_date is not null
  ) t;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into cx from (
    select jsonb_build_object('id', 'S' || r.id || 'g', 'status', '취소') as x
      from swap_requests r where r.status = 'canceled' and r.source is null and r.approve1_by is not null
    union all
    select jsonb_build_object('id', 'S' || r.id || 't', 'status', '취소')
      from swap_requests r where r.status = 'canceled' and r.source is null and r.approve1_by is not null and r.take_date is not null
  ) t;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || l.id, 'status', '등록', 'name', staff_name(l.staff_id),
           'start', l.leave_date, 'end', l.leave_date, 'type', l.kind, 'reason', coalesce(l.note, ''), 'at', l.created_at)), '[]'::jsonb)
    into lv from leaves l where l.prog_id is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', 'L' || (c.detail->>'id'), 'status', '취소')), '[]'::jsonb)
    into del from change_log c where c.action = 'leave_delete' and c.at > now() - interval '400 days';
  return jsonb_build_object('ok', true, 'changes', ch || cx, 'leaves', lv || del);
end $$;
