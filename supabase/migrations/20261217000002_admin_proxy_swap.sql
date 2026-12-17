-- 관리자 정정 근무변경: 관리자(부팀장)·근무표작성자가 직원 대신 근무변경을 신청
-- 직원 사인 없이(서명란에는 신청한 관리자의 등록 서명) 1차 승인까지 된 상태로 만들고, 관리자(기사장) 2차 승인 후 반영
alter table public.swap_requests add column if not exists proxy_by uuid references public.staff(id);

create or replace function public.admin_request_swap(p_give_shift bigint, p_target uuid, p_take_shift bigint, p_reason text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  role_ text := my_role();
  g shifts;
  t shifts;
  sg text;
  rid bigint;
  msg text;
begin
  if me is null then raise exception '로그인이 필요합니다'; end if;
  if role_ not in ('approver1', 'writer') then raise exception '관리자(부팀장)·근무표작성자만 할 수 있습니다'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception '정정 사유를 입력하세요'; end if;
  select sign into sg from approval_signs where staff_id = me;
  if coalesce(length(sg), 0) < 200 then raise exception '관리 탭에서 내 서명을 먼저 등록하세요'; end if;
  select * into g from shifts where id = p_give_shift;
  if not found then raise exception '근무 정보가 올바르지 않습니다'; end if;
  if p_target is null or p_target = g.staff_id then raise exception '바꿀 직원을 선택하세요'; end if;
  if not exists (select 1 from staff where id = p_target and active) then raise exception '직원 정보가 올바르지 않습니다'; end if;
  if p_take_shift is not null then
    select * into t from shifts where id = p_take_shift;
    if not found or t.staff_id <> p_target then raise exception '맞교환할 근무 정보가 올바르지 않습니다'; end if;
  end if;
  if exists (select 1 from swap_requests where status in ('pending_target','pending_admin','pending_admin2')
              and (give_shift_id in (g.id, t.id) or take_shift_id in (g.id, t.id))) then
    raise exception '이 근무는 이미 변경 신청이 진행 중입니다';
  end if;
  insert into swap_requests(requester_id, target_id, give_shift_id, give_date, give_type, take_shift_id, take_date, take_type,
                            reason, requester_sign, target_sign, target_signed_at, status, approve1_by, approve1_at, proxy_by)
  values (g.staff_id, p_target, g.id, g.work_date, g.shift_type, t.id, t.work_date, t.shift_type,
          '관리자 정정 · ' || trim(p_reason), sg, sg, now(), 'pending_admin2', me, now(), me)
  returning id into rid;
  msg := kdate(g.work_date) || ' ' || g.shift_type || coalesce(' / ' || kdate(t.work_date) || ' ' || t.shift_type, '');
  perform notify_role('approver2', '근무변경 2차 승인 요청',
    staff_name(g.staff_id) || ' → ' || staff_name(p_target) || ' : ' || msg || ' (관리자 정정 · ' || staff_name(me) || ')', './#admin');
  perform notify(g.staff_id, '근무변경 (관리자 정정)', msg || ' 근무를 관리자가 정정 신청했습니다. 2차 승인 후 반영됩니다.', './#swap');
  perform notify(p_target, '근무변경 (관리자 정정)', msg || ' 근무를 관리자가 정정 신청했습니다. 2차 승인 후 반영됩니다.', './#swap');
  perform write_log('swap_request', jsonb_build_object('id', rid, 'proxy', me));
  return rid;
end $$;
revoke execute on function public.admin_request_swap(bigint, uuid, bigint, text) from public, anon;
grant execute on function public.admin_request_swap(bigint, uuid, bigint, text) to authenticated;
