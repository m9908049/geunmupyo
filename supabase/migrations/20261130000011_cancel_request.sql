-- 직원 본인의 승인된 근무변경 취소 요청 → 관리자 승인 후 취소
alter table public.swap_requests add column if not exists cancel_req_by uuid;
alter table public.swap_requests add column if not exists cancel_req_at timestamptz;
alter table public.swap_requests add column if not exists cancel_req_reason text;

create or replace function public.can_decide_cancel() returns boolean
language sql stable security definer set search_path = public as $$
  select my_role() = 'approver1'
      or my_role() = 'approver2'
      or (my_role() = 'writer' and not exists (select 1 from staff where role = 'approver1' and active));
$$;
grant execute on function public.can_decide_cancel() to authenticated;

create or replace function public.request_cancel_swap(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare r swap_requests; msg text;
begin
  select * into r from swap_requests where id = p_id for update;
  if not found or auth.uid() not in (r.requester_id, r.target_id) then raise exception '본인 근무변경만 취소 요청할 수 있습니다'; end if;
  if r.status <> 'approved' then raise exception '승인된 근무변경만 취소 요청할 수 있습니다'; end if;
  if r.source is not null then raise exception '근무표 작성 프로그램에서 넣은 근무변경입니다. 관리자에게 말씀하세요'; end if;
  if r.cancel_req_at is not null then raise exception '이미 취소 요청 중입니다'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception '취소 사유를 입력하세요'; end if;
  update swap_requests set cancel_req_by = auth.uid(), cancel_req_at = now(), cancel_req_reason = trim(p_reason) where id = p_id;
  msg := kdate(r.give_date) || ' ' || r.give_type || coalesce(' / ' || kdate(r.take_date) || ' ' || r.take_type, '');
  perform notify_role('approver1', '근무변경 취소 요청',
    staff_name(auth.uid()) || ' : ' || staff_name(r.requester_id) || ' ↔ ' || staff_name(r.target_id) || ' ' || msg || ' 취소 요청 (사유: ' || trim(p_reason) || ')', './#admin');
  perform notify(case when auth.uid() = r.requester_id then r.target_id else r.requester_id end, '근무변경 취소 요청',
    staff_name(auth.uid()) || '님이 ' || msg || ' 근무변경 취소를 요청했습니다. 관리자 승인 후 취소됩니다.', './#swap');
  perform write_log('swap_cancel_request', jsonb_build_object('id', p_id, 'reason', p_reason));
end $$;
revoke all on function public.request_cancel_swap(bigint, text) from public, anon;
grant execute on function public.request_cancel_swap(bigint, text) to authenticated;

create or replace function public.withdraw_cancel_swap(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update swap_requests set cancel_req_by = null, cancel_req_at = null, cancel_req_reason = null
   where id = p_id and cancel_req_by = auth.uid() and status = 'approved';
  if not found then raise exception '철회할 취소 요청이 없습니다'; end if;
end $$;
grant execute on function public.withdraw_cancel_swap(bigint) to authenticated;

create or replace function public.decide_cancel_swap(p_id bigint, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r swap_requests; msg text;
begin
  if not can_decide_cancel() then raise exception '취소 승인은 관리자(부팀장·기사장)만 할 수 있습니다'; end if;
  select * into r from swap_requests where id = p_id for update;
  if not found or r.cancel_req_at is null or r.status <> 'approved' then raise exception '처리할 취소 요청이 없습니다'; end if;
  msg := kdate(r.give_date) || ' ' || r.give_type || coalesce(' / ' || kdate(r.take_date) || ' ' || r.take_type, '');
  if p_ok then
    perform cancel_swap(p_id);   -- 근무표 되돌림 + 두 사람·작성자 알림
  else
    update swap_requests set cancel_req_by = null, cancel_req_at = null, cancel_req_reason = null where id = p_id;
    perform notify(r.cancel_req_by, '근무변경 취소 반려', msg || ' 취소 요청이 반려되었습니다. 근무변경은 그대로 유지됩니다.'
      || coalesce(' 사유: ' || nullif(trim(p_note), ''), ''), './#swap');
    perform write_log('swap_cancel_reject', jsonb_build_object('id', p_id, 'note', p_note));
  end if;
end $$;
revoke all on function public.decide_cancel_swap(bigint, boolean, text) from public, anon;
grant execute on function public.decide_cancel_swap(bigint, boolean, text) to authenticated;
